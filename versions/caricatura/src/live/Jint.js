// Modo JINT.live.
//
// Hay dos formas de abrir el juego desde JINT.live y las dos usan el SDK /sdk/jint.js:
//  · www.jint.live (servidor «jint-servidor»): el juego está en /juegos/mega-lavanderia/ y su index.html ya carga
//    el SDK. Las reglas (regalo → acción, con su Valor) las pone cada streamer en su panel; el link lleva ?codigo=.
//    Sin código queda en modo prueba: botón 🎁 con cada acción.
//  · repositorio JINT.live «main» (oficiales/<juego>/): el servidor inyecta window.__JINT_GAME y el juego carga el SDK.
// Cada acción de JINT se traduce a una regla del juego y entra por el mismo EventRouter que los regalos reales, así
// que valida, cuenta y alimenta las clasificaciones igual. Los ids de las acciones son las claves de JINT_RULES.

const sdkServidor = () => typeof window !== 'undefined' && !window.__JINT_GAME && !!window.JINT && typeof window.JINT.simular === 'function';
export const inJint = () => typeof window !== 'undefined' && (!!window.__JINT_GAME || sdkServidor());

/** id de la acción en JINT → regla del juego (mismo formato que public/config/gifts.json). */
export const JINT_RULES = {
  lavar_200: { action: 'wash', amount: 200, label: 'Lava 200 prendas' },
  lavar_500: { action: 'wash', amount: 500, label: 'Lava 500 prendas' },
  robot: { action: 'spawn_robot', count: 1, seconds: 60, label: 'Robot recogedor (60 s)' },
  turbo: { action: 'boost_washers', multiplier: 2, seconds: 30, label: 'Lavadoras turbo x2 (30 s)' },
  robots_3: { action: 'spawn_robot', count: 3, seconds: 120, label: '3 robots (2 min)' },
  terminar_lavados: { action: 'activate_washers', label: '¡Todas las lavadoras terminan ya!' },
  lavar_25000: { action: 'wash', amount: 25000, label: 'Lava 25.000 prendas' },
  lavar_500000: { action: 'wash', amount: 500000, label: '¡Lava MEDIO MILLÓN!' },
  cinta_1500: { action: 'conveyor_drop', amount: 1500, label: '+1.500 prendas en la cinta' },
  cinta_3000: { action: 'conveyor_drop', amount: 3000, label: '+3.000 prendas en la cinta' },
  montana_8000: { action: 'add_clothes', amount: 8000, label: '¡Nueva montaña de 8.000 prendas!' },
  espuma: { action: 'foam_explosion', amount: 5000, seconds: 30, label: '💥 EXPLOSIÓN DE ESPUMA' },
  camion_25000: { action: 'truck_underwear', amount: 25000, label: '🚛 CAMIÓN DE CALZONCILLOS (+25.000)' },
  camion_50000: { action: 'truck_underwear', amount: 50000, label: '🚛 CAMIÓN GIGANTE (+50.000)' },
  cinta_100000: { action: 'conveyor_drop', amount: 100000, label: '¡100.000 prendas en la cinta!' },
  camion_250000: { action: 'truck_underwear', amount: 250000, label: '🚛 MEGA CAMIÓN (+250.000)' },
};

const KEY = (id) => 'jint:' + id;

/** Configuración del router en JINT: las acciones de JINT primero; el resto se conserva para el simulador F2. */
export function jintGiftConfig(base) {
  const own = Object.entries(JINT_RULES).map(([id, r]) => ({ match: [KEY(id)], ...r }));
  return { ...base, gifts: [...own, ...(base.gifts || [])] };
}

const OTHER = { like: 'Likes', follow: 'Follow', share: 'Compartir', subscribe: 'Suscripción', chat: 'Chat' };
const TIPO = { regalo: 'gift', like: 'like', likes: 'like', seguir: 'follow', compartir: 'share', suscripcion: 'subscribe', comentario: 'chat', chat: 'chat' };

/** Qué cambia el Valor que el streamer pone en su regla: prendas o segundos (null = la acción no usa Valor). */
export function valueUnit(id) {
  const r = JINT_RULES[id];
  if (!r) return null;
  if (r.action === 'spawn_robot' || r.action === 'boost_washers') return 'segundos';
  return r.amount ? 'prendas' : null;
}

/** La regla con el Valor del streamer (si lo puso): las cantidades del texto cambian con él. */
export function ruleWithValue(id, value) {
  const r = JINT_RULES[id];
  const v = Math.floor(Number(value) || 0);
  const unit = valueUnit(id);
  if (!r || !unit || v <= 0) return null;
  const n = String(v).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  if (unit === 'segundos') {
    if (v === r.seconds) return null;
    return { ...r, seconds: Math.min(v, 3600), label: r.label.replace(/\((\d+ s|\d+ min)\)/, `(${n} s)`) };
  }
  if (v === r.amount) return null;
  return { ...r, amount: Math.min(v, 10000000), label: r.label.replace(/\d{1,3}(\.\d{3})+|\d+/, n).replace(/MEDIO MILLÓN/, n + ' prendas') };
}

function keyFor(game, id, value) {
  const r = ruleWithValue(id, value);
  if (!r) return KEY(id);
  const k = KEY(id) + ':' + r.amount + ':' + (r.seconds || 0);
  if (!game.router.giftIndex.has(k)) game.router.giftIndex.set(k, { match: [k], ...r });
  return k;
}

/** Carga el SDK de JINT (si no está ya) y conecta sus acciones con el juego. */
export function startJint(game) {
  let n = 0;
  const ingest = (id, { nick, uniqueId, avatar, name, diamonds, count, value }) => {
    if (!JINT_RULES[id]) return;
    game.audio.init();
    game.router.ingest({
      id: `jint-${Date.now()}-${n++}`,
      type: 'gift',
      source: 'jint',
      user: { uniqueId: uniqueId || nick, nickname: nick, avatar: avatar || '' },
      gift: { id: keyFor(game, id, value), name: name || id, diamonds: diamonds || 0 },
      count: Math.max(1, Math.floor(Number(count) || 1)),
    });
  };

  if (sdkServidor()) {
    // www.jint.live: onStatus manda un texto y onAction trae ev.user, ev.username, ev.avatar, ev.count, ev.value, ev.event
    const estado = { conectando: 'JINT.live · conectando…', conectado: 'JINT.live · conectado: esperando regalos', error: 'JINT.live · reconectando…', prueba: 'JINT.live · modo prueba (botón 🎁)' };
    window.JINT.init({
      onStatus: (s) => {
        game._onLiveStatus({ socket: 'jint', tiktok: false, username: '', error: estado[s] || 'JINT.live' });
        if (s === 'prueba') testPanel();
      },
      onReady: (acciones, info) => {
        if (info && info.streamer) game._onLiveStatus({ socket: 'jint', tiktok: false, username: '', error: `JINT.live · ${info.streamer}: esperando regalos` });
      },
      onAction: (id, ev = {}) => {
        const e = ev.event || {};
        const tipo = TIPO[String(e.tipo || '').toLowerCase()] || 'gift';
        const nick = ev.user || ev.username || 'Espectador';
        const name = tipo === 'gift' ? e.regalo || (e.tipo === 'manual' ? 'Prueba' : '') : OTHER[tipo];
        ingest(id, { nick, uniqueId: ev.username, avatar: ev.avatar, name: name || id, diamonds: tipo === 'gift' ? Number(e.diamantes) || 1 : 0, count: ev.count, value: ev.value });
      },
    });
    return;
  }

  const s = document.createElement('script');
  s.src = '/sdk/jint.js';
  s.onload = () => {
    if (!window.JINT) return;
    window.JINT.init({
      ocultarEstado: true, // el juego ya muestra el estado del directo en su HUD
      onStatus: ({ connected, info, user }) =>
        game._onLiveStatus({ socket: 'jint', tiktok: !!connected, username: user || '', error: connected ? '' : info || '' }),
      onAction: (id, ev = {}) => {
        const a = ev.accion || {};
        const name = ev.type === 'gift' ? ev.giftName : OTHER[ev.type] || a.regalo || a.texto || id;
        const nick = ev.user || ev.uniqueId || 'Espectador';
        ingest(id, { nick, uniqueId: ev.uniqueId, avatar: ev.avatar, name, diamonds: ev.type === 'gift' ? Number(ev.diamonds || ev.diamondCount) || 1 : 0, count: ev.count });
      },
    });
  };
  s.onerror = () => console.warn('[JINT] No se pudo cargar /sdk/jint.js');
  document.head.appendChild(s);
}

/** Modo prueba en www.jint.live (link sin ?codigo=): botón 🎁 que lanza cada acción con JINT.simular. */
function testPanel() {
  if (document.getElementById('jintTest')) return;
  const box = document.createElement('div');
  box.id = 'jintTest';
  box.innerHTML = `<button type="button" class="jt-open" title="Probar las acciones de JINT.live">🎁</button>
    <div class="jt-list hidden">${Object.entries(JINT_RULES).map(([id, r]) => `<button type="button" data-id="${id}">${r.label}</button>`).join('')}</div>`;
  const list = box.querySelector('.jt-list');
  box.querySelector('.jt-open').onclick = (e) => { e.stopPropagation(); list.classList.toggle('hidden'); };
  list.onclick = (e) => {
    const b = e.target.closest('[data-id]');
    if (b) { e.stopPropagation(); window.JINT.simular(b.dataset.id); }
  };
  box.addEventListener('pointerdown', (e) => e.stopPropagation());
  document.body.appendChild(box);
}
