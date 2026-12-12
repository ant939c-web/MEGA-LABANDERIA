// Interfaz HTML superpuesta: HUD, alertas de regalos, cinemáticas y menús.
import { LEVELS } from '../sim/levels.js';
import { UPGRADES } from '../sim/upgrades.js';
import { KINDS } from '../sim/garments.js';
import { ACTION_LABELS, ACTION_TYPES } from '../live/EventRouter.js';
import { ACHIEVEMENTS } from '../core/Profile.js';
import { getTheme } from '../world/themes.js';

const $ = (sel, root = document) => root.querySelector(sel);
const fmt = (n) => Math.floor(n).toLocaleString('es-ES');
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initials = (s) => esc(String(s || '?').trim().slice(0, 1).toUpperCase());
const avatar = (u) => (u?.avatar && /^https:\/\//.test(u.avatar) ? `<img src="${esc(u.avatar)}" referrerpolicy="no-referrer" alt="">` : `<span class="av">${initials(u?.nickname)}</span>`);

const ACTION_ICONS = { wash: '🫧', add_clothes: '🧦', truck_underwear: '🚛', activate_washers: '🌀', boost_dryers: '🔥', boost_washers: '⚡', auto_fold: '👕', spawn_robot: '🤖', complete_tasks: '✅', coins: '💰', celebrate: '🎉' };
const GIFT_PRESETS = [
  ['Rose', 1], ['TikTok', 1], ['GG', 1], ['Ice Cream Cone', 1], ['Finger Heart', 5], ['Perfume', 20], ['Doughnut', 30], ['Hand Hearts', 100],
  ['Confetti', 100], ['Sunglasses', 199], ['Corgi', 299], ['Money Gun', 500], ['Galaxy', 1000], ['Lion', 29999], ['Universe', 34999],
];

export class UI {
  constructor(root, game) {
    this.root = root; this.game = game;
    this.lastHud = 0;
    this.lastPending = null;
    this.modal = null;
    root.innerHTML = `
      <div id="hud" class="hidden">
        <div id="counter" class="glass">
          <div class="lbl">Ropa pendiente de lavar</div>
          <div class="num" id="cNum">1.000.000</div>
          <div class="bar"><i id="cBar"></i></div>
          <div class="sub"><span>Lavada: <b id="cDone">0</b></span><span id="cPct">0%</span><span>Total: <b id="cTot">0</b></span></div>
        </div>
        <div id="left">
          <div id="levelBox" class="glass"><div class="n" id="lvN">NIVEL 1</div><div class="t" id="lvT"></div>
            <div class="row"><span class="chip" id="coins">💰 0</span><span class="chip" id="doses">🧴 0/10</span><span class="chip" id="robotsChip">🤖 0</span></div></div>
          <div id="objectives" class="glass"><h4>Objetivos del nivel</h4><div id="objList"></div></div>
        </div>
        <div id="right">
          <div id="live" class="glass"><span class="dot"></span><span id="liveTxt">TikTok LIVE: desconectado</span></div>
          <div id="pipeline" class="glass"><h4>Proceso de lavado</h4><div id="plList"></div></div>
          <div id="boosts"></div>
          <div id="top" class="glass"><h4>🏆 Top donadores</h4><div id="topList"><div class="tg" style="color:var(--dim)">¡Sé el primero!</div></div></div>
        </div>
        <div id="feed" class="glass"></div>
        <div id="crosshair"></div>
        <div id="prompt" class="glass hidden"></div>
        <div id="hint">WASD moverse · Shift correr · C agacharse · Espacio saltar · E interactuar · F carrito · Q soltar · B tienda · Tab estadísticas · F2 simulador · Esc pausa</div>
        <div id="carry" class="glass hidden"></div>
        <div id="floats"></div>
        <div id="toasts"></div>
        <div id="alert"></div>
        <div id="cine" class="hidden"></div>
        <div id="perf" class="hidden"></div>
        <div id="sim" class="glass panel hidden"></div>
        <div id="clickToPlay" class="glass hidden">🖱️ Haz clic para jugar</div>
      </div>
      <div id="title"></div>
      <div id="modalRoot"></div>`;
    this.el = {
      hud: $('#hud'), cNum: $('#cNum'), cBar: $('#cBar'), cDone: $('#cDone'), cPct: $('#cPct'), cTot: $('#cTot'),
      lvN: $('#lvN'), lvT: $('#lvT'), coins: $('#coins'), doses: $('#doses'), robots: $('#robotsChip'),
      obj: $('#objList'), pl: $('#plList'), boosts: $('#boosts'), live: $('#live'), liveTxt: $('#liveTxt'), top: $('#topList'),
      feed: $('#feed'), cross: $('#crosshair'), prompt: $('#prompt'), carry: $('#carry'), floats: $('#floats'), toasts: $('#toasts'),
      alert: $('#alert'), cine: $('#cine'), perf: $('#perf'), sim: $('#sim'), title: $('#title'), modalRoot: $('#modalRoot'),
      hint: $('#hint'), click: $('#clickToPlay'),
    };
    this.el.click.onclick = () => this.game.resume();
    this.showTitle();
  }

  // ------------------------------------------------------------------ HUD
  setStreamerMode(on) { this.el.hint.classList.toggle('hidden', !!on); }

  update(dt, sim, game) {
    this.lastHud += dt;
    if (this.lastHud < 0.1) return;
    this.lastHud = 0;
    const pending = sim.pending;
    if (this.lastPending !== null && pending !== this.lastPending) {
      const cls = pending > this.lastPending ? 'bump' : 'down';
      if (pending > this.lastPending + 200 || pending < this.lastPending - 2000) {
        this.el.cNum.classList.remove('bump', 'down'); void this.el.cNum.offsetWidth; this.el.cNum.classList.add(cls);
      }
    }
    this.lastPending = pending;
    this.el.cNum.textContent = fmt(pending);
    const pct = sim.introduced ? sim.stored / sim.introduced : 0;
    this.el.cBar.style.width = (pct * 100).toFixed(2) + '%';
    this.el.cDone.textContent = fmt(sim.stored);
    this.el.cTot.textContent = fmt(sim.introduced);
    this.el.cPct.textContent = (pct * 100).toFixed(pct < 0.1 ? 2 : 1) + '%';
    this.el.coins.textContent = '💰 ' + fmt(sim.coins);
    this.el.doses.textContent = (sim.mods.autoDetergent ? '🧴 auto' : `🧴 ${sim.detergentDoses}/10`);
    this.el.robots.textContent = '🤖 ' + sim.robots.length;
    // objetivos
    const oh = sim.objectives.map((o) => {
      const prog = Math.min(1, sim.objectiveProgress(o) / o.target);
      return `<div class="obj ${o.done ? 'done' : ''}">${o.done ? '✅' : '◻️'} ${esc(o.text.replace('{t}', fmt(o.target)))}<span class="rw">+${fmt(o.reward)}💰</span><div class="p"><i style="width:${(o.done ? 1 : prog) * 100}%"></i></div></div>`;
    }).join('');
    if (oh !== this._oh) { this.el.obj.innerHTML = oh; this._oh = oh; }
    // proceso
    const b = sim.breakdown();
    const rows = [
      ['dirty', 'Sucia', b.dirty], ['sorted', 'Clasificada', b.sorted], ['wet', 'Lavada (mojada)', b.wet],
      ['dry', 'Seca', b.dry], ['folded', 'Doblada', b.folded],
    ];
    const ph = rows.map(([k, n, v]) => `<div class="pl"><span class="d" style="background:${KINDS[k].color}"></span>${n}<span class="v">${fmt(v)}</span></div>`).join('')
      + `<div class="pl"><span class="d" style="background:#5cff8a"></span><b>Almacenada</b><span class="v" style="color:#5cff8a">${fmt(sim.stored)}</span></div>`;
    if (ph !== this._ph) { this.el.pl.innerHTML = ph; this._ph = ph; }
    // mejoras temporales
    const bs = [];
    const now = sim.now;
    if (now < sim.boosts.dryUntil) bs.push(`🔥 Secadoras x${sim.boosts.dryMul} · ${Math.ceil(sim.boosts.dryUntil - now)} s`);
    if (now < sim.boosts.washUntil) bs.push(`⚡ Lavadoras x${sim.boosts.washMul} · ${Math.ceil(sim.boosts.washUntil - now)} s`);
    if (now < sim.boosts.foldUntil) bs.push(`👕 Doblado automático · ${Math.ceil(sim.boosts.foldUntil - now)} s`);
    const temps = sim.robots.filter((r) => r.temp).length;
    if (temps) bs.push(`🤖 ${temps} robot${temps > 1 ? 's' : ''} de seguidores`);
    const pt = game.director?.pendingTrucks || 0;
    if (pt) bs.push(`🚛 Camiones en camino: ${pt}`);
    const bh = bs.map((t) => `<div class="boost glass">${t}</div>`).join('');
    if (bh !== this._bh) { this.el.boosts.innerHTML = bh; this._bh = bh; }
    // top donadores de la sesión
    const top = game.router.top(5);
    const th = top.length ? top.map((g, i) => `<div class="tg"><span class="m">${['🥇', '🥈', '🥉', '4', '5'][i]}</span>${avatar(g)}<span>${esc(g.nickname)}</span><span class="v">💎${fmt(g.diamonds)}</span></div>`).join('') : '<div class="tg" style="color:var(--dim)">¡Sé el primero en enviar un regalo!</div>';
    if (th !== this._th) { this.el.top.innerHTML = th; this._th = th; }
    // perf
    if (game.settings.showPerf) {
      this.el.perf.classList.remove('hidden');
      const i = game.renderer.info;
      this.el.perf.textContent = `FPS ${game.fps.toFixed(0)} · draw ${i.render.calls} · tris ${(i.render.triangles / 1e3).toFixed(0)}k · física ${game.world.physics.activeCount}/${game.world.physics.loose.length} · partículas ${game.fx.count} · robots ${sim.robots.length} · eventos ${game.router.stats.events} (dup ${game.router.stats.duplicates}) · ${game.memInfo()}`;
    } else this.el.perf.classList.add('hidden');
  }

  setLevel(level) {
    this.el.lvN.textContent = `NIVEL ${level.id} / 10`;
    this.el.lvT.textContent = level.name;
    this._oh = this._ph = null;
  }

  setLive(st) {
    const on = st.tiktok;
    this.el.live.classList.toggle('on', on);
    this.el.liveTxt.textContent = on ? `TikTok LIVE: @${st.username || 'conectado'}` : st.socket === 'open' ? 'Puente conectado · esperando TikTok' : st.socket === 'connecting' ? 'Conectando con el puente…' : 'TikTok LIVE: desconectado (F2 simulador)';
  }

  prompt(state, sim, player) {
    const p = this.el.prompt;
    const a = state.action;
    this.el.cross.classList.toggle('act', !!(a && a.label));
    if (!a || (!a.label && !a.info)) { p.classList.add('hidden'); }
    else {
      p.classList.remove('hidden');
      if (a.label) {
        const prog = state.progress > 0 ? state.progress : 0;
        const ring = `<svg viewBox="0 0 42 42"><circle cx="21" cy="21" r="18" fill="none" stroke="rgba(255,210,63,.25)" stroke-width="3"/><circle cx="21" cy="21" r="18" fill="none" stroke="#fff" stroke-width="3" stroke-dasharray="113" stroke-dashoffset="${113 * (1 - prog)}"/></svg>`;
        const html = `<span class="k">${a.hold > 0.2 || a.continuous ? ring : ''}E</span>${esc(a.label)}${a.alt ? `<span class="alt">· ${esc(a.alt)}</span>` : ''}`;
        if (html !== this._pr) { p.innerHTML = html; this._pr = html; }
      } else {
        const html = `<span class="info">${esc(a.info)}</span>${a.alt ? `<span class="alt">· ${esc(a.alt)}</span>` : ''}`;
        if (html !== this._pr) { p.innerHTML = html; this._pr = html; }
      }
    }
    const h = sim.hands;
    const parts = [];
    if (h.count) parts.push(`<span class="c">🧺 ${fmt(h.count)} / ${fmt(sim.armCap)} · ${KINDS[h.kind].name}</span>`);
    if (player.cartIndex >= 0) { const c = sim.carts[player.cartIndex].holder; parts.push(`<span class="c">🛒 Carrito: ${fmt(c.count)} / ${fmt(c.cap)}${c.kind ? ' · ' + KINDS[c.kind].name : ''}</span>`); }
    const ch = parts.join('');
    if (ch !== this._ch) { this.el.carry.innerHTML = ch; this.el.carry.classList.toggle('hidden', !ch); this._ch = ch; }
  }

  floatText(text, color = '#ffd23f', merge = false) {
    if (merge && this._lastFloat && performance.now() - this._lastFloatT < 250) return;
    this._lastFloatT = performance.now();
    const d = document.createElement('div');
    d.className = 'ft'; d.textContent = text; d.style.color = color;
    d.style.left = (Math.random() - 0.5) * 60 + 'px';
    this.el.floats.appendChild(d);
    this._lastFloat = d;
    setTimeout(() => d.remove(), 1400);
    while (this.el.floats.children.length > 12) this.el.floats.firstChild.remove();
  }

  toast(text, type = '', ms = 2600) {
    const d = document.createElement('div');
    d.className = `toast glass ${type}`; d.textContent = text;
    this.el.toasts.appendChild(d);
    setTimeout(() => d.remove(), ms);
    while (this.el.toasts.children.length > 4) this.el.toasts.firstChild.remove();
  }

  /** Entrada en el feed de regalos/eventos. */
  feed(ev, action) {
    const u = ev.user;
    let what = '';
    if (ev.type === 'gift') what = `envió <b>${ev.count > 1 ? ev.count + '× ' : ''}${esc(ev.gift.name)}</b>`;
    else if (ev.type === 'like') what = `dio <b>${fmt(ev.count)} ❤️</b>`;
    else if (ev.type === 'follow') what = '<b>empezó a seguirte</b>';
    else if (ev.type === 'share') what = '<b>compartió el directo</b>';
    else if (ev.type === 'subscribe') what = '<b>¡se suscribió!</b>';
    else if (ev.type === 'chat') what = esc(ev.comment);
    if (ev.type === 'like' && !action) return;
    const big = action && (action.type === 'truck_underwear' || (action.amount || 0) >= 25000 || action.type === 'complete_tasks');
    const d = document.createElement('div');
    d.className = `fi glass ${ev.type === 'gift' ? 'gift' : ''} ${big ? 'big' : ''}`;
    d.innerHTML = `${avatar(u)}<div class="w"><b>${esc(u.nickname)}</b> ${what}${action ? `<small>${ACTION_ICONS[action.type] || '✨'} ${esc(action.label)}</small>` : ''}</div>`;
    this.el.feed.prepend(d);
    while (this.el.feed.children.length > 7) this.el.feed.lastChild.remove();
  }

  /** Alerta grande en el centro para regalos importantes. */
  giftAlert(action) {
    clearTimeout(this._alertT);
    this.el.alert.innerHTML = `<div class="box"><div class="u">${ACTION_ICONS[action.type] || '🎁'} ${esc(action.user.nickname)}</div><div class="a">${esc(action.label)}${action.times > 1 && action.type !== 'truck_underwear' ? ` ×${action.times}` : ''}</div></div>`;
    this._alertT = setTimeout(() => { this.el.alert.innerHTML = ''; }, 2600);
  }

  showCinematic({ stage, user, amount, combo = 1, big }) {
    const c = this.el.cine;
    c.classList.remove('hidden');
    this.el.hud.classList.add('cinematic');
    if (stage === 'incoming') {
      c.innerHTML = `<div class="bars"></div><div class="warn"><span>⚠ ¡CAMIÓN ENTRANDO! ⚠</span></div>
        <div class="who"><div class="gifter">${big ? '🌟 MEGA CAMIÓN 🌟 de' : '🚛 Cargamento enviado por'}<b>${esc(user)}</b></div></div>`;
    } else {
      c.innerHTML = `<div class="bars"></div>
        <div class="msg"><div class="big">¡HA LLEGADO UN NUEVO CARGAMENTO!</div>
        <div class="amt">+${fmt(amount)} CALZONCILLOS SUCIOS 🩲</div>${combo > 1 ? `<div class="combo">COMBO ×${combo}</div>` : ''}</div>
        <div class="who"><div class="gifter">Gracias a<b>${esc(user)}</b></div></div>`;
    }
  }

  hideCinematic() { this.el.cine.classList.add('hidden'); this.el.cine.innerHTML = ''; this.el.hud.classList.remove('cinematic'); }

  // ------------------------------------------------------------------ menús
  _modal(html, { onClose, wide } = {}) {
    this.closeModal();
    const m = document.createElement('div');
    m.className = 'modal';
    m.innerHTML = `<div class="panel" ${wide ? 'style="width:min(1200px,96vw)"' : ''}>${html}</div>`;
    m.addEventListener('mousedown', (e) => { if (e.target === m) this.closeModal(); });
    this.el.modalRoot.appendChild(m);
    this.modal = { el: m, onClose };
    m.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => this.closeModal()));
    return m;
  }

  closeModal() {
    if (!this.modal) return;
    const cb = this.modal.onClose;
    this.modal.el.remove();
    this.modal = null;
    cb?.();
  }

  get modalOpen() { return !!this.modal; }

  showTitle() {
    const t = this.el.title;
    t.classList.remove('hidden');
    this.el.hud.classList.add('hidden');
    t.innerHTML = `
      <div class="logo">MEGA<br>LAVANDERÍA<small>3D · TIKTOK LIVE</small></div>
      <div class="tag">1.000.000 de prendas sucias por nivel · 10 lavanderías · tus seguidores deciden qué pasa</div>
      <div class="menu">
        <button class="btn" id="tPlay">▶ JUGAR</button>
        <button class="btn sec" id="tLevels">🗺️ Niveles</button>
        <button class="btn sec" id="tHelp">❓ Cómo jugar</button>
        <button class="btn sec" id="tLive">📡 TikTok LIVE</button>
        <button class="btn sec" id="tSettings">⚙️ Ajustes</button>
        <button class="btn sec" id="tStats">📊 Récords</button>
      </div>
      <div class="foot">Consejo para el directo: captura esta ventana en TikTok LIVE Studio / OBS. Pulsa F2 para probar regalos.</div>`;
    $('#tPlay').onclick = () => { this.game.audio.init(); this.game.startLevel(this.game.profile.data.lastLevel || 0); };
    $('#tLevels').onclick = () => { this.game.audio.init(); this.showLevels(); };
    $('#tHelp').onclick = () => this.showHelp();
    $('#tLive').onclick = () => this.showLive();
    $('#tSettings').onclick = () => this.showSettings();
    $('#tStats').onclick = () => this.showStats();
  }

  hideTitle() { this.el.title.classList.add('hidden'); this.el.hud.classList.remove('hidden'); }

  showLevels() {
    const p = this.game.profile;
    const cards = LEVELS.map((l, i) => {
      const d = p.levelData(i);
      const unlocked = p.isUnlocked(i);
      const th = getTheme(l.theme);
      const st = d.state;
      const pend = st ? st.introduced - st.stored : l.startClothes;
      const stars = '⭐'.repeat(Math.min(3, Math.floor((d.objectives || 0) / 2))) || '';
      return `<div class="lvl ${unlocked ? '' : 'locked'}" data-l="${i}">
        <div class="stars">${d.cleared ? '👑' : stars}</div>
        <div class="num">${l.id}</div><div class="nm">${esc(l.name)}</div>
        <div class="sw" style="background:linear-gradient(90deg, ${th.bg}, ${th.trim}, ${th.fog[0]})"></div>
        <div class="st">${unlocked ? (st ? `Pendiente: ${fmt(pend)}` : 'Nuevo · 1.000.000 prendas') : '🔒 Completa 3 objetivos del nivel anterior'}</div>
      </div>`;
    }).join('');
    const m = this._modal(`<h2>🗺️ Elige lavandería</h2><p>Cada nivel empieza con <b>1.000.000 de prendas sucias</b>. Completa 3 objetivos para desbloquear el siguiente.</p>
      <div class="grid g5">${cards}</div><div class="row" style="margin-top:16px"><button class="btn sec" data-close>Cerrar</button></div>`, { wide: true });
    m.querySelectorAll('.lvl').forEach((c) => (c.onclick = () => {
      const i = +c.dataset.l;
      if (!p.isUnlocked(i)) { this.game.audio.play('error'); return; }
      this.closeModal();
      this.game.startLevel(i);
    }));
  }

  showHelp() {
    this._modal(`<h2>❓ Cómo jugar</h2>
      <div class="grid g2">
        <div class="card"><h3>El trabajo</h3><p>1. Coge ropa del <b>montón</b> (E) o llena un <b>carrito</b> (F para empujarlo).<br>2. Opcional: échala a la <b>clasificadora</b> y mantén E para separar blancos/colores/oscuros (¡bonus de monedas!).<br>3. Mete la ropa en una <b>lavadora</b>, añade <b>detergente</b> (estante 🧴) e <b>inicia el ciclo</b>.<br>4. Pasa la ropa mojada a una <b>secadora</b>.<br>5. Llévala a una <b>mesa de doblado</b> y mantén E.<br>6. Deja la ropa doblada en el <b>almacén</b>.</p></div>
        <div class="card"><h3>Controles</h3><p><b>WASD</b> moverse · <b>Shift</b> correr · <b>C/Ctrl</b> agacharse · <b>Espacio</b> saltar<br><b>E / clic</b> interactuar (mantén para acciones largas)<br><b>F</b> empujar/soltar carrito · <b>Q</b> soltar lo que llevas<br><b>B</b> tienda de mejoras · <b>Tab</b> estadísticas · <b>Esc</b> pausa<br><b>F2</b> simulador de regalos · <b>F3</b> rendimiento · <b>F4</b> saltar cinemática</p></div>
        <div class="card"><h3>Los seguidores</h3><p>Con sus regalos pueden <b>ayudar</b> (lavar ropa al instante, activar lavadoras, acelerar secadoras, doblar, enviar robots, completar tareas) o <b>añadir más trabajo</b>, como el legendario <b>🚛 camión de calzoncillos sucios</b>.</p></div>
        <div class="card"><h3>Progreso</h3><p>Cada nivel tiene objetivos con recompensas. Con las monedas compras <b>lavadoras y secadoras nuevas</b>, <b>robots permanentes</b>, motores turbo y más. ¡Escala la montaña de ropa si te atreves!</p></div>
      </div><div class="row" style="margin-top:14px"><button class="btn" data-close>¡Entendido!</button></div>`);
  }

  showSettings() {
    const s = this.game.settings;
    const m = this._modal(`<h2>⚙️ Ajustes</h2>
      <div class="grid g2">
        <label class="f">Calidad gráfica (se aplica al cargar nivel)
          <select id="sQ"><option value="low">Baja</option><option value="medium">Media</option><option value="high">Alta</option></select></label>
        <label class="f">Cinemáticas de camión
          <select id="sC"><option value="full">Completas</option><option value="short">Cortas</option><option value="off">Sólo en el mundo (sin cámara)</option></select></label>
        <label class="f">Sensibilidad del ratón <input type="range" id="sS" min="0.3" max="2.5" step="0.05"></label>
        <label class="f">Volumen general <input type="range" id="vM" min="0" max="1" step="0.05"></label>
        <label class="f">Efectos <input type="range" id="vS" min="0" max="1" step="0.05"></label>
        <label class="f">Ambiente y máquinas <input type="range" id="vA" min="0" max="1" step="0.05"></label>
        <label class="f">Música <input type="range" id="vMu" min="0" max="1" step="0.05"></label>
        <div class="card">
          <label class="row"><input type="checkbox" id="sI"> Invertir eje Y</label>
          <label class="row"><input type="checkbox" id="sP"> Mostrar rendimiento (F3)</label>
          <label class="row"><input type="checkbox" id="sSM"> Modo streamer (ocultar ayuda de teclas)</label>
          <label class="row"><input type="checkbox" id="sU"> Desbloquear todos los niveles</label>
        </div>
      </div>
      <h3>Mapa de regalos → acciones</h3>
      <div class="row"><button class="btn sec" id="sGifts">🎁 Configurar regalos</button><button class="btn red" id="sReset">Borrar todo el progreso</button></div>
      <div class="row" style="margin-top:14px"><button class="btn" data-close>Guardar</button></div>`, { onClose: () => this.game.applySettings() });
    const bind = (id, key, conv = (v) => v, prop = 'value') => {
      const e = $('#' + id, m); e[prop] = s[key];
      e.oninput = e.onchange = () => { s[key] = conv(e[prop]); this.game.applySettings(true); };
    };
    bind('sQ', 'quality'); bind('sC', 'cinematics'); bind('sS', 'sensitivity', Number);
    bind('vM', 'volMaster', Number); bind('vS', 'volSfx', Number); bind('vA', 'volAmbient', Number); bind('vMu', 'volMusic', Number);
    bind('sI', 'invertY', Boolean, 'checked'); bind('sP', 'showPerf', Boolean, 'checked'); bind('sSM', 'streamerMode', Boolean, 'checked'); bind('sU', 'unlockAll', Boolean, 'checked');
    $('#sGifts', m).onclick = () => this.showGiftMap();
    $('#sReset', m).onclick = () => { if (confirm('¿Seguro? Se borrará el progreso de los 10 niveles, récords y logros.')) { this.game.resetProfile(); } };
  }

  showGiftMap() {
    const cfg = this.game.giftConfig;
    const opts = (sel) => ACTION_TYPES.map((a) => `<option value="${a}" ${a === sel ? 'selected' : ''}>${esc(ACTION_LABELS[a])}</option>`).join('');
    const rows = cfg.gifts.map((g, i) => `<tr data-i="${i}"><td><input data-k="match" value="${esc((Array.isArray(g.match) ? g.match : [g.match]).join(', '))}"></td>
      <td><select data-k="action">${opts(g.action)}</select></td><td><input data-k="amount" type="number" value="${g.amount ?? ''}"></td>
      <td><input data-k="seconds" type="number" value="${g.seconds ?? ''}"></td><td><input data-k="count" type="number" value="${g.count ?? ''}"></td>
      <td><input data-k="label" value="${esc(g.label || '')}"></td><td><button class="btn sec" data-del="${i}">✕</button></td></tr>`).join('');
    const m = this._modal(`<h2>🎁 Regalos → acciones</h2>
      <p>Nombres o IDs de regalo separados por comas. La cantidad se multiplica por el número de regalos enviados. Los cambios se guardan en este navegador.</p>
      <table class="map"><tr><th>Regalo(s)</th><th>Acción</th><th>Cantidad</th><th>Segundos</th><th>Robots</th><th>Texto</th><th></th></tr>${rows}</table>
      <div class="row" style="margin-top:10px"><button class="btn sec" id="gAdd">+ Añadir regalo</button><button class="btn sec" id="gJson">Editar JSON completo</button><button class="btn sec" id="gDef">Restaurar predeterminado</button></div>
      <div class="row" style="margin-top:14px"><button class="btn" id="gSave">Guardar</button><button class="btn sec" data-close>Cancelar</button></div>`, { wide: true });
    const collect = () => {
      m.querySelectorAll('tr[data-i]').forEach((tr) => {
        const g = cfg.gifts[+tr.dataset.i];
        tr.querySelectorAll('[data-k]').forEach((inp) => {
          const k = inp.dataset.k;
          if (k === 'match') g.match = inp.value.split(',').map((x) => x.trim()).filter(Boolean);
          else if (['amount', 'seconds', 'count'].includes(k)) { if (inp.value === '') delete g[k]; else g[k] = Number(inp.value); }
          else g[k] = inp.value;
        });
      });
    };
    m.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => { collect(); cfg.gifts.splice(+b.dataset.del, 1); this.showGiftMap(); }));
    $('#gAdd', m).onclick = () => { collect(); cfg.gifts.push({ match: ['Nuevo regalo'], action: 'wash', amount: 1000, label: 'Lava 1.000 prendas' }); this.showGiftMap(); };
    $('#gSave', m).onclick = () => { collect(); this.game.saveGiftConfig(cfg); this.toast('Mapa de regalos guardado', 'ok'); this.closeModal(); };
    $('#gDef', m).onclick = async () => { await this.game.resetGiftConfig(); this.showGiftMap(); };
    $('#gJson', m).onclick = () => {
      collect();
      const mm = this._modal(`<h2>JSON de regalos</h2><textarea id="gTxt">${esc(JSON.stringify(cfg, null, 2))}</textarea><div class="row" style="margin-top:10px"><button class="btn" id="gOk">Aplicar</button><button class="btn sec" data-close>Cancelar</button></div>`, { wide: true });
      $('#gOk', mm).onclick = () => {
        try { const j = JSON.parse($('#gTxt', mm).value); if (!Array.isArray(j.gifts)) throw new Error('Falta "gifts"'); this.game.saveGiftConfig(j); this.toast('Configuración aplicada', 'ok'); this.closeModal(); }
        catch (e) { this.toast('JSON no válido: ' + e.message, 'warn', 4000); }
      };
    };
  }

  showLive() {
    const s = this.game.settings;
    const st = this.game.live?.state || {};
    const m = this._modal(`<h2>📡 Conexión con TikTok LIVE</h2>
      <p>1) En una terminal ejecuta <code>npm run bridge</code> (puente local con <i>tiktok-live-connector</i>).<br>2) Escribe tu usuario de TikTok y pulsa Conectar. Debes estar <b>en directo</b>.<br>Los regalos, likes, follows y shares llegarán al juego en tiempo real, sin duplicados.</p>
      <div class="grid g2">
        <label class="f">URL del puente <input type="text" id="lUrl" value="${esc(s.wsUrl)}"></label>
        <label class="f">Usuario de TikTok (sin @) <input type="text" id="lUser" value="${esc(s.tiktokUser || '')}" placeholder="tu_usuario"></label>
      </div>
      <p>Estado: <b id="lSt">${st.tiktok ? '🔴 EN DIRECTO @' + esc(st.username) : esc(st.socket || 'desconectado')}</b> ${st.error ? `<span style="color:#ff9a3c">${esc(st.error)}</span>` : ''}</p>
      <div class="row"><button class="btn red" id="lGo">Conectar</button><button class="btn sec" id="lOff">Desconectar</button><button class="btn sec" data-close>Cerrar</button></div>`);
    $('#lGo', m).onclick = () => {
      s.wsUrl = $('#lUrl', m).value.trim(); s.tiktokUser = $('#lUser', m).value.trim().replace(/^@/, '');
      this.game.applySettings(true);
      this.game.connectLive(true);
      this.toast('Conectando…');
    };
    $('#lOff', m).onclick = () => { this.game.live.disconnect(); this.toast('Desconectado'); };
  }

  showPause() {
    const m = this._modal(`<h2>⏸️ Pausa</h2><p>${esc(this.game.level.name)} · la lavandería sigue funcionando para tus seguidores mientras estás en pausa.</p>
      <div class="grid g3">
        <button class="btn" data-close>▶ Continuar</button>
        <button class="btn sec" id="pShop">🛒 Tienda (B)</button>
        <button class="btn sec" id="pStats">📊 Estadísticas (Tab)</button>
        <button class="btn sec" id="pLevels">🗺️ Cambiar de nivel</button>
        <button class="btn sec" id="pSettings">⚙️ Ajustes</button>
        <button class="btn sec" id="pLive">📡 TikTok LIVE</button>
        <button class="btn sec" id="pHelp">❓ Cómo jugar</button>
        <button class="btn sec" id="pRestart">🔄 Reiniciar nivel</button>
        <button class="btn sec" id="pTitle">🏠 Menú principal</button>
      </div>`, { onClose: () => this.game.resume() });
    $('#pShop', m).onclick = () => this.showShop();
    $('#pStats', m).onclick = () => this.showStats();
    $('#pLevels', m).onclick = () => this.showLevels();
    $('#pSettings', m).onclick = () => this.showSettings();
    $('#pLive', m).onclick = () => this.showLive();
    $('#pHelp', m).onclick = () => this.showHelp();
    $('#pRestart', m).onclick = () => { if (confirm('¿Reiniciar el nivel? Volverá a tener 1.000.000 de prendas y perderás las mejoras de este nivel.')) { this.closeModal(); this.game.restartLevel(); } };
    $('#pTitle', m).onclick = () => { this.closeModal(); this.game.toTitle(); };
  }

  showShop() {
    const sim = this.game.sim;
    const render = () => {
      const items = UPGRADES.map((u) => {
        const owned = sim.owned[u.id] || 0, max = sim.upgradeMax(u.id);
        const cost = sim.upgradeCost(u.id);
        const maxed = owned >= max;
        return `<div class="card shop-item"><div class="ic">${u.icon}</div><div><div class="nm">${esc(u.name)}</div><div class="ds">${esc(u.desc)}</div><div class="lv">${owned} / ${max}</div></div>
          <button class="btn ${maxed ? 'sec' : ''}" data-buy="${u.id}" ${maxed || sim.coins < cost ? 'disabled' : ''}>${maxed ? 'MÁX' : `💰 ${fmt(cost)}`}</button></div>`;
      }).join('');
      m.querySelector('.panel').innerHTML = `<h2>🛒 Tienda · ${esc(this.game.level.name)}</h2><p>Monedas: <b style="color:var(--acc)">💰 ${fmt(sim.coins)}</b> · las mejoras son de este nivel.</p>
        <div class="grid g2">${items}</div><div class="row" style="margin-top:14px"><button class="btn" data-close>Cerrar</button></div>`;
      m.querySelector('[data-close]').onclick = () => this.closeModal();
      m.querySelectorAll('[data-buy]').forEach((b) => (b.onclick = () => { if (this.game.buy(b.dataset.buy)) render(); }));
    };
    const m = this._modal('', { onClose: () => this.game.resume() });
    render();
  }

  showStats() {
    const g = this.game, sim = g.sim, p = g.profile.data;
    const st = sim.stats;
    const row = (k, v) => `<div class="stat"><span>${k}</span><b>${v}</b></div>`;
    const h = Math.floor(st.playTime / 3600), mi = Math.floor(st.playTime / 60) % 60;
    const allTop = g.profile.topGiftersAllTime(8).map((x, i) => `<div class="tg"><span class="m">${i + 1}</span>${avatar(x)}<span>${esc(x.nickname)}</span><span class="v">💎${fmt(x.diamonds)} · 🎁${fmt(x.gifts)}</span></div>`).join('') || '<p>Aún no hay donadores.</p>';
    const ach = ACHIEVEMENTS.map((a) => `<div class="ach ${p.achievements[a.id] ? 'on' : ''}"><span class="i">${a.icon}</span><div><b>${esc(a.name)}</b><br><small>${esc(a.desc)}</small></div></div>`).join('');
    this._modal(`<h2>📊 Estadísticas y récords</h2>
      <div class="grid g3">
        <div class="card"><h3>Este nivel</h3>
          ${row('Prendas totales', fmt(sim.introduced))}${row('Pendientes', fmt(sim.pending))}${row('Almacenadas', fmt(sim.stored))}
          ${row('Clasificadas', fmt(st.sorted))}${row('Ciclos de lavado', fmt(st.washCycles))}${row('Ciclos de secado', fmt(st.dryCycles))}
          ${row('Dobladas', fmt(st.folded))}${row('Añadidas por seguidores', fmt(st.added))}${row('Camiones recibidos', fmt(st.trucks))}
          ${row('Lavadas por regalos', fmt(st.giftWashed))}${row('Robots enviados', fmt(st.robotsSpawned))}${row('Monedas ganadas', fmt(st.coinsEarned))}${row('Tiempo jugado', `${h} h ${mi} min`)}</div>
        <div class="card"><h3>Totales y récords</h3>
          ${row('Prendas almacenadas (total)', fmt(p.totals.stored))}${row('Regalos recibidos', fmt(p.totals.gifts))}${row('Diamantes', fmt(p.totals.diamonds))}
          ${row('Camiones de calzoncillos', fmt(p.totals.trucks))}${row('Calzoncillos recibidos', fmt(p.totals.truckClothes))}
          ${row('Mayor camión', p.records.biggestTruck ? `${fmt(p.records.biggestTruck)} (${esc(p.records.biggestTruckBy)})` : '—')}
          ${row('Más regalos en una sesión', fmt(p.records.mostGiftsSession))}${row('Niveles completados', Object.values(p.levels).filter((l) => l.cleared).length + ' / 10')}
          ${row('Tiempo total', `${Math.floor(p.totals.playTime / 3600)} h ${Math.floor(p.totals.playTime / 60) % 60} min`)}
          ${row('Eventos en vivo (sesión)', fmt(g.router.stats.events))}${row('Duplicados descartados', fmt(g.router.stats.duplicates))}</div>
        <div class="card"><h3>Mejores donadores (histórico)</h3>${allTop}</div>
      </div>
      <h3>Logros (${Object.keys(p.achievements).length}/${ACHIEVEMENTS.length})</h3><div class="grid g3">${ach}</div>
      <div class="row" style="margin-top:14px"><button class="btn" data-close>Cerrar</button></div>`, { wide: true, onClose: () => g.resume() });
  }

  showLevelComplete(level, sim, nextUnlocked) {
    const mins = Math.floor(sim.stats.playTime / 60);
    const m = this._modal(`<div style="text-align:center"><div style="font-size:70px">👑</div><h2>¡${esc(level.name)} COMPLETADA!</h2>
      <p>Has lavado <b>${fmt(sim.introduced)}</b> prendas (incluidas ${fmt(sim.stats.added)} enviadas por tus seguidores) en ${mins} minutos.</p>
      <div class="row" style="justify-content:center;margin-top:14px">${level.index < 9 ? '<button class="btn" id="cNext">Siguiente nivel ▶</button>' : '<button class="btn" data-close>¡Eres leyenda!</button>'}<button class="btn sec" data-close>Seguir aquí</button></div></div>`, { onClose: () => this.game.resume() });
    const n = $('#cNext', m);
    if (n) n.onclick = () => { this.closeModal(); this.game.startLevel(level.index + 1); };
  }

  // ------------------------------------------------------------ simulador
  toggleSim() {
    const el = this.el.sim;
    if (!el.classList.contains('hidden')) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    const btns = GIFT_PRESETS.map(([n, d]) => `<button class="btn sec" data-g="${esc(n)}" data-d="${d}">${esc(n)}<br><small>💎${d}</small></button>`).join('');
    el.innerHTML = `<h4>🧪 Simulador de TikTok LIVE</h4>
      <div class="row" style="margin-bottom:8px"><input type="text" id="smUser" value="seguidor_${Math.floor(Math.random() * 900 + 100)}" style="flex:1"><input type="number" id="smN" value="1" min="1" style="width:64px"></div>
      <div class="gifts">${btns}</div>
      <div class="row" style="margin-top:8px">
        <button class="btn cyan" id="smLike">❤️ 300 likes</button><button class="btn cyan" id="smFollow">➕ Follow</button><button class="btn cyan" id="smShare">↗ Share</button><button class="btn cyan" id="smSub">⭐ Sub</button>
      </div>
      <div class="row" style="margin-top:8px">
        <button class="btn red" id="smStress">💥 Estrés: 1.000 eventos</button><button class="btn red" id="smDup">♻️ Probar duplicados</button>
      </div>
      <p style="font-size:11px;color:var(--dim);margin:8px 0 0">Los eventos simulados pasan por el mismo sistema que los reales (validación, deduplicación y acciones). Pulsa Esc para liberar el ratón.</p>`;
    const user = () => ({ uniqueId: $('#smUser').value || 'fan', nickname: $('#smUser').value || 'Fan' });
    const n = () => Math.max(1, Math.min(999, +$('#smN').value || 1));
    el.querySelectorAll('[data-g]').forEach((b) => (b.onclick = () => this.game.simulate({ type: 'gift', user: user(), gift: { id: b.dataset.g, name: b.dataset.g, diamonds: +b.dataset.d }, count: n() })));
    $('#smLike').onclick = () => this.game.simulate({ type: 'like', user: user(), count: 300 });
    $('#smFollow').onclick = () => this.game.simulate({ type: 'follow', user: user() });
    $('#smShare').onclick = () => this.game.simulate({ type: 'share', user: user() });
    $('#smSub').onclick = () => this.game.simulate({ type: 'subscribe', user: user() });
    $('#smStress').onclick = () => this.game.stressTest(1000);
    $('#smDup').onclick = () => {
      const id = 'dup-' + Date.now();
      for (let i = 0; i < 5; i++) this.game.simulate({ id, type: 'gift', user: user(), gift: { id: 'Rose', name: 'Rose', diamonds: 1 }, count: 1 });
      this.toast('Enviado 5 veces el mismo evento: sólo debe contar 1', 'ok', 3500);
    };
  }
}
