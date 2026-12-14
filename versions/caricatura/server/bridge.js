#!/usr/bin/env node
// Puente TikTok LIVE → juego.
//
// Se conecta al directo con tiktok-live-connector, normaliza cada evento
// (regalos, likes, follows, shares, suscripciones, chat), descarta duplicados
// y los reenvía por WebSocket al juego (http://localhost:5173 o dist/).
//
// Uso:
//   npm run bridge                      → espera a que el juego pida un usuario
//   npm run bridge -- --user mi_usuario → se conecta directamente
//   npm start                           → puente + servidor del juego compilado (dist/) en http://localhost:8080
//
// Opciones: --user <u>  --port <8787>  --serve  --http-port <8080>  --host <127.0.0.1>  --sign-key <clave Euler opcional>
// Variables de entorno equivalentes: TIKTOK_USERNAME, BRIDGE_PORT, HTTP_PORT, BRIDGE_HOST, SIGN_API_KEY.
//
// Por seguridad, el puente y el servidor sólo escuchan en este ordenador (127.0.0.1) y el
// WebSocket sólo acepta conexiones del propio juego. Para abrirlo a la red local (otro PC
// con OBS, por ejemplo) usa --host 0.0.0.0: entonces cualquiera en tu red puede conectarse.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { TikTokLiveConnection, WebcastEvent, ControlEvent } from 'tiktok-live-connector';
import { StreakTracker, fromConnector } from '../src/live/normalize.js';
import { DedupCache } from '../src/live/EventRouter.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name, env, def) => {
  const i = args.indexOf('--' + name);
  if (i >= 0 && args[i + 1] && !args[i + 1].startsWith('--')) return args[i + 1];
  return process.env[env] ?? def;
};
const PORT = Number(opt('port', 'BRIDGE_PORT', 8787));
const HTTP_PORT = Number(opt('http-port', 'HTTP_PORT', 8080));
const SERVE = args.includes('--serve');
const HOST = opt('host', 'BRIDGE_HOST', '127.0.0.1');
const SIGN_KEY = opt('sign-key', 'SIGN_API_KEY', undefined);
let wantedUser = clean(opt('user', 'TIKTOK_USERNAME', ''));

function clean(u) { return String(u || '').trim().replace(/^@/, '').replace(/[^\w.]/g, '').slice(0, 40); }
const log = (...a) => console.log(new Date().toLocaleTimeString('es-ES'), ...a);

// ---------------------------------------------------------------- WebSocket
// Sólo el juego puede hablar con el puente: sin esta comprobación, cualquier página abierta
// en el navegador podría conectarse a ws://localhost y cambiar o cortar el directo.
const LOCAL_NAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
function originAllowed(origin, hostHeader) {
  if (!origin || origin === 'null') return true; // programas locales y archivos abiertos sin servidor
  let u;
  try { u = new URL(origin); } catch { return false; }
  if (LOCAL_NAMES.has(u.hostname)) return true;
  // abierto a la red con --host: se acepta el juego servido desde la misma dirección del puente
  const reqHost = String(hostHeader || '').replace(/:\d+$/, '');
  return HOST !== '127.0.0.1' && u.hostname === reqHost;
}
const wss = new WebSocketServer({
  host: HOST,
  port: PORT,
  verifyClient: ({ origin, req }) => {
    const ok = originAllowed(origin, req.headers.host);
    if (!ok) log(`⛔ Conexión rechazada desde ${origin}`);
    return ok;
  },
});
const status = { type: 'status', connected: false, room: '', username: '', error: '' };
const stats = { events: 0, duplicates: 0, gifts: 0, diamonds: 0 };

function broadcast(obj) {
  const msg = JSON.stringify(obj);
  for (const c of wss.clients) if (c.readyState === 1) c.send(msg);
}
function setStatus(patch) { Object.assign(status, patch); broadcast(status); }

wss.on('connection', (ws, req) => {
  log(`🎮 Juego conectado (${req.socket.remoteAddress}). Clientes: ${wss.clients.size}`);
  ws.send(JSON.stringify(status));
  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.type === 'connect') {
      const u = clean(m.username);
      if (!u) return;
      if (u === wantedUser && (status.connected || connecting)) { ws.send(JSON.stringify(status)); return; }
      wantedUser = u;
      startTikTok(true);
    } else if (m.type === 'disconnect') {
      wantedUser = '';
      stopTikTok();
    } else if (m.type === 'ping') ws.send('{"type":"pong"}');
  });
});
wss.on('listening', () => log(`🔌 Puente WebSocket escuchando en ws://${HOST === '127.0.0.1' ? 'localhost' : HOST}:${PORT}`));
wss.on('error', (e) => { console.error('Error del servidor WebSocket:', e.message); process.exit(1); });

// ------------------------------------------------------------------ TikTok
const streaks = new StreakTracker();
const dedup = new DedupCache(50000);
let conn = null;
let connecting = false;
let retry = 0;
let retryTimer = null;

function emit(type, data) {
  let evs;
  try { evs = fromConnector(type, data, streaks); } catch (e) { log('⚠️ Evento no válido', type, e.message); return; }
  for (const ev of evs) {
    if (!dedup.add(ev.id)) { stats.duplicates++; continue; }
    stats.events++;
    if (ev.type === 'gift') {
      stats.gifts += ev.count; stats.diamonds += ev.gift.diamonds * ev.count;
      log(`🎁 ${ev.user.nickname} → ${ev.count}× ${ev.gift.name} (${ev.gift.diamonds}💎)`);
    } else if (ev.type !== 'like' && ev.type !== 'chat') log(`✨ ${ev.type}: ${ev.user.nickname}`);
    broadcast({ type: 'event', event: ev });
  }
}

function stopTikTok() {
  clearTimeout(retryTimer);
  if (conn) { try { conn.removeAllListeners?.(); conn.disconnect(); } catch { /* ya cerrado */ } }
  conn = null; connecting = false;
  setStatus({ connected: false, room: '', username: '' });
}

async function startTikTok(fresh = false) {
  if (!wantedUser) return;
  if (fresh) { stopTikTok(); retry = 0; }
  if (connecting) return;
  connecting = true;
  const user = wantedUser;
  log(`📡 Conectando al LIVE de @${user}…`);
  const options = { processInitialData: false, enableExtendedGiftInfo: true, fetchRoomInfoOnConnect: true };
  if (SIGN_KEY) options.signApiKey = SIGN_KEY;
  const c = new TikTokLiveConnection(user, options);
  conn = c;
  c.on(WebcastEvent.GIFT, (d) => emit('gift', d));
  c.on(WebcastEvent.LIKE, (d) => emit('like', d));
  c.on(WebcastEvent.FOLLOW, (d) => emit('follow', d));
  c.on(WebcastEvent.SHARE, (d) => emit('share', d));
  c.on(WebcastEvent.CHAT, (d) => emit('chat', d));
  if (WebcastEvent.SUB_NOTIFY) c.on(WebcastEvent.SUB_NOTIFY, (d) => emit('subscribe', d));
  c.on(WebcastEvent.STREAM_END, () => { log('⏹️ El directo ha terminado'); setStatus({ connected: false, error: 'El directo ha terminado' }); });
  c.on(ControlEvent.DISCONNECTED, () => {
    if (conn !== c) return;
    log('🔌 Desconectado de TikTok');
    setStatus({ connected: false });
    scheduleRetry();
  });
  c.on(ControlEvent.ERROR, (e) => log('⚠️ Error de TikTok:', e?.info || e?.message || e));
  try {
    const state = await c.connect();
    if (conn !== c) return;
    connecting = false; retry = 0;
    log(`🔴 Conectado al LIVE de @${user} (sala ${state.roomId})`);
    setStatus({ connected: true, room: String(state.roomId || ''), username: user, error: '' });
  } catch (e) {
    if (conn !== c) return;
    connecting = false;
    const msg = e?.message || String(e);
    const offline = /offline|not live|isn't online|UserOffline/i.test(msg + (e?.constructor?.name || ''));
    log(`❌ No se pudo conectar: ${msg}`);
    setStatus({ connected: false, error: offline ? `@${user} no está en directo ahora mismo` : msg.slice(0, 160) });
    scheduleRetry(offline ? 20000 : 0);
  }
}

function scheduleRetry(min = 0) {
  if (!wantedUser) return;
  clearTimeout(retryTimer);
  const delay = Math.max(min, Math.min(60000, 2000 * Math.pow(1.6, retry++)));
  log(`↻ Reintentando en ${Math.round(delay / 1000)} s…`);
  retryTimer = setTimeout(() => { connecting = false; startTikTok(); }, delay);
}

// ------------------------------------------------------------ servidor HTTP
if (SERVE) {
  const root = path.resolve(__dirname, '..', 'dist');
  if (!fs.existsSync(path.join(root, 'index.html'))) {
    console.error('No existe dist/. Ejecuta primero: npm run build');
    process.exit(1);
  }
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
  http.createServer((req, res) => {
    // Una dirección mal formada (p. ej. /%E0) no debe tumbar el puente en pleno directo.
    let p;
    try { p = decodeURIComponent((req.url || '/').split('?')[0]); } catch { res.writeHead(400); res.end('Dirección no válida'); return; }
    if (p === '/') p = '/index.html';
    const file = path.normalize(path.join(root, p));
    if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403); res.end(); return; }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); res.end('No encontrado'); return; }
      res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      res.end(buf);
    });
  }).listen(HTTP_PORT, HOST, () => log(`🌐 Juego disponible en http://localhost:${HTTP_PORT}`));
}

setInterval(() => {
  if (stats.events) log(`📊 Eventos: ${stats.events} · regalos: ${stats.gifts} (${stats.diamonds}💎) · duplicados descartados: ${stats.duplicates} · juegos conectados: ${wss.clients.size}`);
}, 5 * 60 * 1000).unref();

process.on('SIGINT', () => { log('Cerrando puente…'); stopTikTok(); wss.close(); process.exit(0); });

if (wantedUser) startTikTok(true);
else log('Esperando a que el juego indique el usuario de TikTok (Menú → TikTok LIVE)…');
