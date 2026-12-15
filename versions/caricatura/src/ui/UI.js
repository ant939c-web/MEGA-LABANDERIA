// Interfaz HTML superpuesta: HUD, alertas de regalos, cinemáticas y menús.
import { LEVELS } from '../sim/levels.js';
import { UPGRADES, TRANSPORT } from '../sim/upgrades.js';
import { ACTION_LABELS, ACTION_TYPES } from '../live/EventRouter.js';
import { ACHIEVEMENTS } from '../core/Profile.js';
import { getTheme } from '../world/themes.js';

const $ = (sel, root = document) => root.querySelector(sel);
const fmt = (n) => Math.floor(n).toLocaleString('es-ES');
/** Duración legible: «45 s», «12 min», «1 h 05 min». */
const dur = (sec) => {
  sec = Math.max(0, Math.floor(sec || 0));
  if (sec < 60) return `${sec} s`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
};
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initials = (s) => esc(String(s || '?').trim().slice(0, 1).toUpperCase());
const avatar = (u) => (u?.avatar && /^https:\/\//.test(u.avatar) ? `<img src="${esc(u.avatar)}" referrerpolicy="no-referrer" alt="">` : `<span class="av">${initials(u?.nickname)}</span>`);

const ACTION_ICONS = { wash: '🧽', add_clothes: '🏔️', conveyor_drop: '🛤️', truck_underwear: '🚛', foam_explosion: '🫧', activate_washers: '🌀', boost_washers: '⚡', spawn_robot: '🤖', coins: '💰', celebrate: '🎉' };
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
          <div class="jintBrand"><i aria-hidden="true"></i><b>JINT<span>.live</span></b><em>www.jint.live</em></div>
        </div>
        <div id="left">
          <div id="levelBox" class="glass"><div class="n" id="lvN">NIVEL 1</div><div class="t" id="lvT"></div>
            <div class="row"><span class="chip" id="coins">💰 0</span><span class="chip" id="doses">🛒 Carrito pequeño</span><span class="chip" id="robotsChip">🤖 0</span></div></div>
          <div id="objectives" class="glass"><h4>Objetivos del nivel</h4><div id="objList"></div></div>
        </div>
        <div id="right">
          <div id="live" class="glass"><span class="dot"></span><span id="liveTxt">TikTok LIVE: desconectado</span></div>
          <div id="pipeline" class="glass"><h4>Estado de la lavandería</h4><div id="plList"></div></div>
          <div id="boosts"></div>
          <div id="rkSent" class="glass rank sent"><h4>🧺 Más ropa enviada</h4><div class="rl"></div></div>
          <div id="rkHelped" class="glass rank helped"><h4>🫧 Más ayuda lavando</h4><div class="rl"></div></div>
        </div>
        <div id="feed" class="glass"></div>
        <div id="crosshair"></div>
        <div id="prompt" class="glass hidden"></div>
        <div id="hint">WASD moverse · Shift correr · Espacio saltar · la ropa se recoge sola al pasar · mantén E meter en lavadora · F aparcar transporte · Q soltar · B tienda · Tab estadísticas · F2 simulador · Esc pausa</div>
        <div id="carry" class="glass hidden"></div>
        <div id="floats"></div>
        <div id="toasts"></div>
        <div id="alert"></div>
        <div id="banner"></div>
        <div id="leader"></div>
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
      obj: $('#objList'), pl: $('#plList'), boosts: $('#boosts'), live: $('#live'), liveTxt: $('#liveTxt'),
      rkSent: $('#rkSent .rl'), rkHelped: $('#rkHelped .rl'), banner: $('#banner'), leader: $('#leader'),
      feed: $('#feed'), cross: $('#crosshair'), prompt: $('#prompt'), carry: $('#carry'), floats: $('#floats'), toasts: $('#toasts'),
      alert: $('#alert'), cine: $('#cine'), perf: $('#perf'), sim: $('#sim'), title: $('#title'), modalRoot: $('#modalRoot'),
      hint: $('#hint'), click: $('#clickToPlay'),
    };
    this.el.click.onclick = () => this.game.resume();
    this.rankFx = new Map(); // `${board}:${id}` → { until, lead }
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
    const pct = sim.introduced ? sim.washed / sim.introduced : 0;
    this.el.cBar.style.width = (pct * 100).toFixed(2) + '%';
    this.el.cDone.textContent = fmt(sim.washed);
    this.el.cTot.textContent = fmt(sim.introduced);
    this.el.cPct.textContent = (pct * 100).toFixed(pct < 0.1 ? 2 : 1) + '%';
    this.el.coins.textContent = '💰 ' + fmt(sim.coins);
    const T = TRANSPORT[sim.carrier.tier];
    this.el.doses.textContent = `${T.icon} ${T.name}`;
    this.el.robots.textContent = '🤖 ' + sim.robots.length;
    // objetivos
    const oh = sim.objectives.map((o) => {
      const prog = Math.min(1, sim.objectiveProgress(o) / o.target);
      return `<div class="obj ${o.done ? 'done' : ''}">${o.done ? '✅' : '◻️'} ${esc(o.text.replace('{t}', fmt(o.target)))}<span class="rw">+${fmt(o.reward)}💰</span><div class="p"><i style="width:${(o.done ? 1 : prog) * 100}%"></i></div></div>`;
    }).join('');
    if (oh !== this._oh) { this.el.obj.innerHTML = oh; this._oh = oh; }
    // estado: dónde está toda la ropa (siempre cuadra con el contador)
    const b = sim.breakdown();
    let running = 0, filling = 0, active = 0;
    for (const w of sim.washers) { if (!w.active) continue; active++; if (w.state === 'running') running++; else if (w.state === 'filling') filling++; }
    const rows = [
      ['#a0784a', `Montones (${b.pileCount})`, fmt(b.piles - b.floor)],
      ['#7d6a55', 'Regada por el suelo', fmt(b.floor)],
      ['#ffb347', 'En la cinta', fmt(b.belt) + (sim.beltCount / sim.beltCap > 0.9 ? ' ⚠' : '')],
      ['#ffd23f', 'Transportando', fmt(b.carried)],
      ['#4fc3ff', 'Lavadoras', `${running} lavando · ${filling} cargando · ${active - running - filling} libres`],
    ];
    const ph = rows.map(([c, n, v]) => `<div class="pl"><span class="d" style="background:${c}"></span>${n}<span class="v">${v}</span></div>`).join('')
      + `<div class="pl"><span class="d" style="background:#5cff8a"></span><b>Lavada</b><span class="v" style="color:#5cff8a">${fmt(sim.washed)}</span></div>`;
    if (ph !== this._ph) { this.el.pl.innerHTML = ph; this._ph = ph; }
    // efectos temporales
    const bs = [];
    const now = sim.now;
    if (now < sim.boosts.washUntil) bs.push(`⚡ Lavadoras x${sim.boosts.washMul} · ${Math.ceil(sim.boosts.washUntil - now)} s`);
    const fz = sim.foamZones.filter((f) => f.t0 <= now);
    if (fz.length) bs.push(`🫧 Espuma en el suelo · ${Math.ceil(Math.max(...fz.map((f) => f.until)) - now)} s`);
    const temps = sim.robots.filter((r) => r.temp).length;
    if (temps) bs.push(`🤖 ${temps} robot${temps > 1 ? 's' : ''} de seguidores`);
    const pt = game.director?.pendingTrucks || 0;
    if (pt) bs.push(`🚛 Camiones en camino: ${pt}`);
    if (sim.beltCount / sim.beltCap > 0.92) bs.push('🛤️ ¡La cinta se desborda!');
    const bh = bs.map((t) => `<div class="boost glass">${t}</div>`).join('');
    if (bh !== this._bh) { this.el.boosts.innerHTML = bh; this._bh = bh; }
    // clasificaciones de seguidores
    this._renderRank('sent', this.el.rkSent, game.rankings, '#ff5c8a');
    this._renderRank('helped', this.el.rkHelped, game.rankings, '#25f4ee');
    // perf
    if (game.settings.showPerf) {
      this.el.perf.classList.remove('hidden');
      const i = game.renderer.info;
      const R = game.renderer;
      this.el.perf.textContent = `FPS ${game.fps.toFixed(0)} · resolución ${Math.round(R.scale * 100)}%${R.ao && !R.ao.enabled ? ' · AO auto-off' : ''} · draw ${i.render.calls} · tris ${(i.render.triangles / 1e3).toFixed(0)}k · física ${game.world.physics.activeCount}/${game.world.physics.loose.length} · partículas ${game.fx.count} · robots ${sim.robots.length} · eventos ${game.router.stats.events} (dup ${game.router.stats.duplicates}) · ${game.memInfo()}`;
    } else this.el.perf.classList.add('hidden');
  }

  _renderRank(board, el, rankings, color) {
    const top = rankings.top(board, 5);
    const now = performance.now();
    const html = top.length ? top.map((e, i) => {
      const fx = this.rankFx.get(`${board}:${e.uniqueId}`);
      const cls = [i === 0 ? 'lead' : '', fx && fx.until > now ? 'up' : '', fx && fx.lead && fx.until > now ? 'crown' : ''].join(' ');
      return `<div class="tg ${cls}"><span class="m">${['🥇', '🥈', '🥉', '4', '5'][i]}</span>${avatar(e)}<span class="nm">${esc(e.nickname)}</span><span class="v" style="color:${color}">${fmt(e.total)}</span></div>`;
    }).join('') : `<div class="tg" style="color:var(--dim)">${board === 'sent' ? '¡Envía ropa con tus regalos!' : '¡Ayuda a lavar con tus regalos!'}</div>`;
    if (html !== el._h) { el.innerHTML = html; el._h = html; }
  }

  /** Animación de cambio de posición en una clasificación. */
  rankingChanged(res) {
    if (!res.climbed && !res.newLeader) return;
    this.rankFx.set(`${res.board}:${res.entry.uniqueId}`, { until: performance.now() + (res.newLeader ? 5000 : 2200), lead: res.newLeader });
    if (this.rankFx.size > 50) this.rankFx.delete(this.rankFx.keys().next().value);
  }

  /** Celebración: alguien llega al primer puesto. */
  leaderCelebration(res) {
    clearTimeout(this._leadT);
    const what = res.board === 'sent' ? 'MÁS ROPA ENVIADA' : 'MÁS AYUDA LAVANDO';
    this.el.leader.innerHTML = `<div class="box ${res.board}"><div class="crown">👑</div><div class="t">¡NUEVO NÚMERO 1!</div>
      <div class="u">${avatar(res.entry)}<b>${esc(res.entry.nickname)}</b></div><div class="s">${what} · ${fmt(res.entry.total)} prendas</div></div>`;
    this._leadT = setTimeout(() => { this.el.leader.innerHTML = ''; }, 4800);
  }

  /** Aviso de explosión de espuma (no bloquea al jugador). */
  foamWarning({ user, washer }) {
    clearTimeout(this._banT);
    this.el.banner.innerHTML = `<div class="box foam warn"><div class="t">⚠ ¡ALERTA DE ESPUMA! ⚠</div><div class="s">La lavadora ${washer} está a punto de reventar… regalo de <b>${esc(user?.nickname || 'alguien')}</b></div></div>`;
    this._banT = setTimeout(() => { this.el.banner.innerHTML = ''; }, 5000);
  }

  foamBurst({ user, amount }) {
    clearTimeout(this._banT);
    this.el.banner.innerHTML = `<div class="box foam burst"><div class="t">🫧 ¡EXPLOSIÓN GIGANTE DE ESPUMA! 🫧</div>
      <div class="u">${avatar(user)}<b>${esc(user?.nickname || 'Alguien')}</b></div><div class="s">ha reventado una lavadora · +${fmt(amount)} prendas empapadas</div></div>`;
    this._banT = setTimeout(() => { this.el.banner.innerHTML = ''; }, 5200);
  }

  setLevel(level) {
    this.el.lvN.textContent = `NIVEL ${level.id} / 10`;
    this.el.lvT.textContent = level.name;
    this._oh = this._ph = null;
  }

  setLive(st) {
    const on = st.tiktok;
    this.el.live.classList.toggle('on', on);
    this.el.liveTxt.textContent = on ? `TikTok LIVE: @${st.username || 'conectado'}` : st.socket === 'jint' ? (st.error || 'JINT.live · esperando el directo') : st.socket === 'open' ? 'Puente conectado · esperando TikTok' : st.socket === 'connecting' ? 'Conectando con el puente…' : 'TikTok LIVE: desconectado (F2 simulador)';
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
    const parts = [];
    const h = sim.hands, c = sim.carrier;
    if (h.count) parts.push(`<span class="c">🧺 Brazos: ${fmt(h.count)} / ${fmt(sim.armCap)}</span>`);
    if (c.tier) {
      const T = TRANSPORT[c.tier];
      const ch = c.holder;
      const full = ch.count >= ch.cap;
      parts.push(`<span class="c ${full ? 'full' : ''}">${T.icon} ${esc(T.name)}${c.attached ? '' : ' (aparcado)'}: ${fmt(ch.count)} / ${fmt(ch.cap)}${full ? ' · ¡LLENO!' : ''}<i class="cb"><i style="width:${Math.min(100, ch.count / ch.cap * 100)}%"></i></i></span>`);
    }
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
    const big = action && (action.type === 'truck_underwear' || (action.amount || 0) >= 25000 || action.type === 'foam_explosion');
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
    // barras deslizantes: parte rellena hasta el valor (los valores se ponen tras crear la ventana)
    const fill = (r) => { const lo = +r.min || 0, hi = +r.max || 100; r.style.setProperty('--p', `${((+r.value - lo) / (hi - lo || 1)) * 100}%`); };
    m.addEventListener('input', (e) => { if (e.target.type === 'range') fill(e.target); });
    queueMicrotask(() => m.querySelectorAll('input[type=range]').forEach(fill));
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
      <div class="jintBrand big"><i aria-hidden="true"></i><b>JINT<span>.live</span></b><em>Juega en www.jint.live</em></div>
      <div class="menu">
        <button class="btn" id="tPlay">▶ JUGAR</button>
        <button class="btn sec" id="tLevels">🗺️ Niveles</button>
        <button class="btn sec" id="tRef">🎨 Escena de referencia</button>
        <button class="btn sec" id="tHelp">❓ Cómo jugar</button>
        <button class="btn sec" id="tLive">📡 TikTok LIVE</button>
        <button class="btn sec" id="tSettings">⚙️ Ajustes</button>
        <button class="btn sec" id="tStats">📊 Récords</button>
      </div>
      <div class="foot">Consejo para el directo: captura esta ventana en TikTok LIVE Studio / OBS. Pulsa F2 para probar regalos.</div>`;
    $('#tPlay').onclick = () => { this.game.audio.init(); this.game.startLevel(this.game.profile.data.lastLevel || 0); };
    $('#tLevels').onclick = () => { this.game.audio.init(); this.showLevels(); };
    $('#tHelp').onclick = () => this.showHelp();
    $('#tRef').onclick = () => { this.game.audio.init(); this.game.openReference(); };
    $('#tLive').onclick = () => this.showLive();
    $('#tSettings').onclick = () => this.showSettings();
    $('#tStats').onclick = () => this.showStats();
  }

  hideTitle() { this.el.title.classList.add('hidden'); this.el.hud.classList.remove('hidden'); }

  /** Oculta todo el interfaz (escena de referencia). */
  hideAll() { this.el.title.classList.add('hidden'); this.el.hud.classList.add('hidden'); }

  showLevels() {
    const p = this.game.profile;
    const cards = LEVELS.map((l, i) => {
      const d = p.levelData(i);
      const unlocked = p.isUnlocked(i);
      const th = getTheme(l.theme);
      const st = d.state;
      const pend = st && st.v === 2 ? st.introduced - st.washed : l.startClothes;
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
        <div class="card"><h3>Tu único trabajo</h3><p><b>Recoge ropa sucia y llévala a las lavadoras.</b> Hay <b>1.000.000 de prendas</b> repartidas por toda la lavandería: montañas gigantes en las esquinas, montones junto a las paredes, ropa por los pasillos y bajo las máquinas.<br>• <b>La ropa se recoge sola</b>: pasa con el carrito por encima de la ropa del suelo o pégate a una montaña y se va metiendo en el carrito (la montaña baja de verdad).<br>• Mantén <b>E</b> en una <b>lavadora</b> para meter la ropa: cuenta al instante como lavada y la lavadora <b>arranca sola</b>.</p></div>
        <div class="card"><h3>Transporte</h3><p>Empiezas con un <b>🛒 carrito de mano</b>: la ropa que recoges va directa al carrito. En la tienda (<b>B</b>) desbloqueas: 🧺 carrito industrial → 🗑️ contenedor gigante → 🚜 vehículo de carga.<br><b>F</b> aparca / coge el transporte · <b>Q</b> suelta la carga en el suelo.</p></div>
        <div class="card"><h3>Cinta infinita y espuma</h3><p>Algunos regalos echan ropa en la <b>cinta transportadora</b>: avanza, se acumula al final y, si se llena, ¡se desborda! Puedes coger ropa directamente de la cinta.<br>La <b>explosión de espuma</b> revienta una lavadora (queda fuera de servicio un rato), escupe ropa empapada y el suelo resbala unos segundos.</p></div>
        <div class="card"><h3>Seguidores y clasificaciones</h3><p>Los regalos pueden <b>añadir trabajo</b> (montañas nuevas, cinta, 🚛 camión de calzoncillos, espuma) o <b>ayudar</b> (lavado mágico, robots, lavadoras turbo). Dos rankings en pantalla: <b>quién ha enviado más ropa</b> y <b>quién ha ayudado más a lavar</b>.</p></div>
        <div class="card"><h3>Controles</h3><p><b>WASD</b> moverse · <b>Shift</b> correr · <b>C</b> agacharse · <b>Espacio</b> saltar (¡puedes escalar las montañas!)<br><b>B</b> tienda · <b>Tab</b> estadísticas · <b>Esc</b> pausa · <b>F2</b> simulador · <b>F3</b> rendimiento · <b>F4</b> saltar cinemática</p></div>
        <div class="card"><h3>Progreso</h3><p>Cada nivel tiene objetivos con recompensas. Con las monedas (ganas al lavar) compras transporte, <b>lavadoras gigantes nuevas</b>, motores turbo, tambores más grandes y robots permanentes.</p></div>
      </div><div class="row" style="margin-top:14px"><button class="btn" data-close>¡Entendido!</button></div>`, { wide: true });
  }

  showSettings() {
    const s = this.game.settings;
    const m = this._modal(`<h2>⚙️ Ajustes</h2>
      <div class="grid g2">
        <label class="f">Calidad gráfica (se aplica al cargar nivel)
          <select id="sQ"><option value="low">Baja</option><option value="medium">Media</option><option value="high">Alta</option></select></label>
        <label class="f">Cinemáticas (camión)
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
      <h3>Directo</h3>
      <div class="row"><button class="btn sec" id="sGifts">🛠️ Panel de administración (regalos y eventos)</button><button class="btn red" id="sReset">Borrar todo el progreso</button></div>
      <div class="row" style="margin-top:14px"><button class="btn" data-close>Guardar</button></div>`, { onClose: () => this.game.applySettings() });
    const bind = (id, key, conv = (v) => v, prop = 'value') => {
      const e = $('#' + id, m); e[prop] = s[key];
      e.oninput = e.onchange = () => { s[key] = conv(e[prop]); this.game.applySettings(true); };
    };
    bind('sQ', 'quality'); bind('sC', 'cinematics'); bind('sS', 'sensitivity', Number);
    bind('vM', 'volMaster', Number); bind('vS', 'volSfx', Number); bind('vA', 'volAmbient', Number); bind('vMu', 'volMusic', Number);
    bind('sI', 'invertY', Boolean, 'checked'); bind('sP', 'showPerf', Boolean, 'checked'); bind('sSM', 'streamerMode', Boolean, 'checked'); bind('sU', 'unlockAll', Boolean, 'checked');
    $('#sGifts', m).onclick = () => this.showAdmin();
    $('#sReset', m).onclick = () => { if (confirm('¿Seguro? Se borrará el progreso de los 10 niveles, récords y logros.')) { this.game.resetProfile(); } };
  }

  /**
   * Panel de administración del directo: activar/desactivar cada evento,
   * regalos → acción y cantidad, likes/follow/share/suscripción, límites y
   * reinicio de clasificaciones. Se guarda en este navegador.
   */
  showAdmin(tab = 'events') {
    const g = this.game;
    const cfg = this._adminCfg || (this._adminCfg = structuredClone(g.giftConfig));
    cfg.events ||= {};
    cfg.limits ||= {};
    const opts = (sel) => ACTION_TYPES.map((a) => `<option value="${a}" ${a === sel ? 'selected' : ''}>${ACTION_ICONS[a] || '·'} ${esc(ACTION_LABELS[a])}</option>`).join('');
    const tabs = [['events', '⚡ Eventos'], ['gifts', '🎁 Regalos'], ['other', '❤️ Likes, follows…'], ['rank', '🏆 Clasificaciones']];
    let body = '';
    if (tab === 'events') {
      const rows = ACTION_TYPES.filter((a) => a !== 'none').map((a) => {
        const on = cfg.events[a] !== false;
        const uses = cfg.gifts.filter((x) => x.action === a).length;
        return `<label class="evt ${on ? 'on' : ''}"><input type="checkbox" data-ev="${a}" ${on ? 'checked' : ''}><span class="i">${ACTION_ICONS[a] || '·'}</span><span class="n">${esc(ACTION_LABELS[a])}</span><small>${uses} regalo${uses === 1 ? '' : 's'}</small></label>`;
      }).join('');
      body = `<p>Desactiva un evento y ningún regalo lo disparará (se ignora sin errores). Útil para moderar el directo en tiempo real.</p>
        <div class="grid g2 evts">${rows}</div>
        <h3>Límites</h3><div class="grid g3">
          <label class="f">Acciones por segundo (máx.) <input type="number" id="aRate" min="10" max="2000" value="${cfg.limits.maxActionsPerSecond ?? 400}"></label>
          <label class="f">Camiones en cola (máx.) <input type="number" id="aTrucks" min="1" max="50" value="${cfg.limits.maxTruckQueue ?? 12}"></label>
          <label class="f">Regalo desconocido: prendas por 💎 <input type="number" id="aPer" min="0" value="${cfg.default_gift?.amountPerDiamond ?? 100}"></label>
        </div>`;
    } else if (tab === 'gifts') {
      const rows = cfg.gifts.map((x, i) => `<tr data-i="${i}"><td><input data-k="match" value="${esc((Array.isArray(x.match) ? x.match : [x.match]).join(', '))}"></td>
        <td><select data-k="action">${opts(x.action)}</select></td><td><input data-k="amount" type="number" value="${x.amount ?? ''}"></td>
        <td><input data-k="seconds" type="number" value="${x.seconds ?? ''}"></td><td><input data-k="count" type="number" value="${x.count ?? ''}"></td><td><input data-k="multiplier" type="number" step="0.5" value="${x.multiplier ?? ''}"></td>
        <td><input data-k="label" value="${esc(x.label || '')}"></td><td><button class="btn sec" data-del="${i}">✕</button></td></tr>`).join('');
      body = `<p>Nombres o IDs de regalo separados por comas (sin distinguir mayúsculas). <b>Cantidad</b> = prendas (se multiplica por el número de regalos). <b>Segundos</b> = duración (robots, turbo, espuma). Un mismo regalo no puede estar en dos filas.</p>
        <table class="map"><tr><th>Regalo(s)</th><th>Acción</th><th>Cantidad</th><th>Segundos</th><th>Robots</th><th>×</th><th>Texto</th><th></th></tr>${rows}</table>
        <div class="row" style="margin-top:10px"><button class="btn sec" id="gAdd">+ Añadir regalo</button><button class="btn sec" id="gJson">Editar JSON completo</button><button class="btn sec" id="gDef">Restaurar predeterminado</button></div>`;
    } else if (tab === 'other') {
      const rule = (key, title, extra = '') => {
        const r = cfg[key] || { action: 'none' };
        return `<div class="card" data-rule="${key}"><h3>${title}</h3>${extra}<label class="f">Acción <select data-k="action">${opts(r.action || 'none')}</select></label>
          <div class="grid g3"><label class="f">Cantidad <input type="number" data-k="amount" value="${r.amount ?? ''}"></label><label class="f">Segundos <input type="number" data-k="seconds" value="${r.seconds ?? ''}"></label><label class="f">Robots <input type="number" data-k="count" value="${r.count ?? ''}"></label></div>
          <label class="f">Texto <input data-k="label" value="${esc(r.label || '')}"></label></div>`;
      };
      body = `<div class="grid g2">${rule('likes', '❤️ Likes', `<label class="f">Cada cuántos likes <input type="number" data-k="every" value="${cfg.likes?.every ?? 300}"></label>`)}${rule('follow', '➕ Nuevo seguidor')}${rule('share', '↗ Compartir')}${rule('subscribe', '⭐ Suscripción')}</div>`;
    } else {
      const r = g.rankings;
      const list = (b) => r.top(b, 10).map((e, i) => `<div class="tg"><span class="m">${i + 1}</span>${avatar(e)}<span>${esc(e.nickname)}</span><span class="v">${fmt(e.total)}</span></div>`).join('') || '<p>Vacía</p>';
      body = `<p>Se actualizan solas con los eventos reales de TikTok (y con el simulador F2). Se guardan entre sesiones.</p>
        <div class="grid g2"><div class="card"><h3>🧺 Más ropa enviada</h3>${list('sent')}</div><div class="card"><h3>🫧 Más ayuda lavando</h3>${list('helped')}</div></div>
        <div class="row" style="margin-top:10px"><button class="btn red" id="rReset">Reiniciar clasificaciones</button></div>`;
    }
    const m = this._modal(`<h2>🛠️ Panel de administración del directo</h2>
      <div class="tabs">${tabs.map(([k, t]) => `<button class="btn ${k === tab ? '' : 'sec'}" data-tab="${k}">${t}</button>`).join('')}</div>
      <div class="adm">${body}</div>
      <div class="row" style="margin-top:14px"><button class="btn" id="aSave">💾 Guardar y aplicar</button><button class="btn sec" id="aCancel">Cancelar</button></div>`, { wide: true });
    const collect = () => {
      m.querySelectorAll('[data-ev]').forEach((c) => { cfg.events[c.dataset.ev] = c.checked; });
      const num = (id) => { const e = $('#' + id, m); return e && e.value !== '' ? Number(e.value) : null; };
      if (tab === 'events') {
        const r = num('aRate'), t = num('aTrucks'), pd = num('aPer');
        if (r != null) cfg.limits.maxActionsPerSecond = Math.max(10, r);
        if (t != null) cfg.limits.maxTruckQueue = Math.max(1, t);
        if (pd != null) { cfg.default_gift ||= { action: 'wash', label: 'Lava {n} prendas' }; cfg.default_gift.amountPerDiamond = Math.max(0, pd); }
      }
      m.querySelectorAll('tr[data-i]').forEach((tr) => {
        const x = cfg.gifts[+tr.dataset.i];
        tr.querySelectorAll('[data-k]').forEach((inp) => {
          const k = inp.dataset.k;
          if (k === 'match') x.match = inp.value.split(',').map((v) => v.trim()).filter(Boolean);
          else if (['amount', 'seconds', 'count', 'multiplier'].includes(k)) { if (inp.value === '') delete x[k]; else x[k] = Number(inp.value); }
          else x[k] = inp.value;
        });
      });
      m.querySelectorAll('[data-rule]').forEach((card) => {
        const r = (cfg[card.dataset.rule] ||= {});
        card.querySelectorAll('[data-k]').forEach((inp) => {
          const k = inp.dataset.k;
          if (k === 'action' || k === 'label') r[k] = inp.value;
          else if (inp.value === '') delete r[k]; else r[k] = Number(inp.value);
        });
      });
    };
    m.querySelectorAll('[data-ev]').forEach((c) => (c.onchange = () => c.closest('.evt').classList.toggle('on', c.checked)));
    m.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { collect(); this.showAdmin(b.dataset.tab); }));
    m.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => { collect(); cfg.gifts.splice(+b.dataset.del, 1); this.showAdmin('gifts'); }));
    const add = $('#gAdd', m); if (add) add.onclick = () => { collect(); cfg.gifts.push({ match: ['Nuevo regalo'], action: 'wash', amount: 1000, label: 'Lava 1.000 prendas' }); this.showAdmin('gifts'); };
    const def = $('#gDef', m); if (def) def.onclick = async () => { await g.resetGiftConfig(); this._adminCfg = structuredClone(g.giftConfig); this.showAdmin('gifts'); };
    const rr = $('#rReset', m); if (rr) rr.onclick = () => { if (confirm('¿Reiniciar las dos clasificaciones de seguidores?')) { g.rankings.reset(); g.save(); g.world?.ranking.notify({ board: 'sent', entry: {}, climbed: false }); this.showAdmin('rank'); } };
    const js = $('#gJson', m);
    if (js) js.onclick = () => {
      collect();
      const mm = this._modal(`<h2>JSON de regalos</h2><textarea id="gTxt">${esc(JSON.stringify(cfg, null, 2))}</textarea><div class="row" style="margin-top:10px"><button class="btn" id="gOk">Aplicar</button><button class="btn sec" id="gBack">Volver</button></div>`, { wide: true });
      $('#gBack', mm).onclick = () => this.showAdmin('gifts');
      $('#gOk', mm).onclick = () => {
        try { const j = JSON.parse($('#gTxt', mm).value); if (!Array.isArray(j.gifts)) throw new Error('Falta "gifts"'); this._adminCfg = j; this.showAdmin('gifts'); }
        catch (e) { this.toast('JSON no válido: ' + e.message, 'warn', 4000); }
      };
    };
    $('#aSave', m).onclick = () => {
      collect();
      // sin duplicados: un regalo sólo puede activar una fila
      const seen = new Map(); const dups = [];
      cfg.gifts.forEach((x, i) => (Array.isArray(x.match) ? x.match : [x.match]).forEach((k) => { const key = String(k).toLowerCase(); if (seen.has(key)) dups.push(k); else seen.set(key, i); }));
      if (dups.length) { this.toast(`Regalos repetidos: ${dups.join(', ')}. Cada regalo sólo puede aparecer una vez.`, 'warn', 5000); return; }
      g.saveGiftConfig(structuredClone(cfg));
      this._adminCfg = null;
      this.toast('Configuración del directo guardada y aplicada', 'ok');
      this.closeModal();
    };
    $('#aCancel', m).onclick = () => { this._adminCfg = null; this.closeModal(); };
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
        let name = u.name, desc = u.desc, icon = u.icon;
        if (u.id === 'transport') {
          const nx = TRANSPORT[Math.min(TRANSPORT.length - 1, sim.carrier.tier + 1)];
          if (!maxed) { name = `Transporte: ${nx.name}`; desc = `${nx.desc} Capacidad: ${fmt(Math.floor(nx.cap * sim.S.transportMul * sim.mods.carryMul))} prendas.`; icon = nx.icon; }
          else { name = 'Transporte al máximo'; desc = `Ya tienes el ${TRANSPORT[sim.carrier.tier].name.toLowerCase()}.`; }
        }
        return `<div class="card shop-item"><div class="ic">${icon}</div><div><div class="nm">${esc(name)}</div><div class="ds">${esc(desc)}</div><div class="lv">${owned} / ${max}</div></div>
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
    const allTop = g.profile.topGiftersAllTime(8).map((x, i) => `<div class="tg"><span class="m">${i + 1}</span>${avatar(x)}<span>${esc(x.nickname)}</span><span class="v">💎${fmt(x.diamonds)} · 🎁${fmt(x.gifts)}</span></div>`).join('') || '<p>Aún no hay donadores.</p>';
    const ach = ACHIEVEMENTS.map((a) => `<div class="ach ${p.achievements[a.id] ? 'on' : ''}"><span class="i">${a.icon}</span><div><b>${esc(a.name)}</b><br><small>${esc(a.desc)}</small></div></div>`).join('');
    this._modal(`<h2>📊 Estadísticas y récords</h2>
      <div class="grid g3">
        <div class="card"><h3>Este nivel</h3>
          ${row('Prendas totales', fmt(sim.introduced))}${row('Pendientes', fmt(sim.pending))}${row('Lavadas', fmt(sim.washed))}
          ${row('Recogidas', fmt(st.picked))}${row('Cogidas de la cinta', fmt(st.beltPicked))}${row('Montones despejados', fmt(st.pilesCleared))}${row('Ciclos de lavado', fmt(st.washCycles))}
          ${row('Añadidas por seguidores', fmt(st.added))}${row('Camiones recibidos', fmt(st.trucks))}${row('Por la cinta', fmt(st.beltAdded))}${row('Desbordadas de la cinta', fmt(st.beltOverflow))}${row('Explosiones de espuma', fmt(st.foams))}
          ${row('Lavadas por regalos', fmt(st.giftWashed))}${row('Lavadas por robots', fmt(st.robotWashed))}${row('Monedas ganadas', fmt(st.coinsEarned))}${row('Tiempo jugado', dur(st.playTime))}</div>
        <div class="card"><h3>Totales y récords</h3>
          ${row('Prendas lavadas (total)', fmt(p.totals.washed))}${row('Regalos recibidos', fmt(p.totals.gifts))}${row('Diamantes', fmt(p.totals.diamonds))}
          ${row('Camiones de calzoncillos', fmt(p.totals.trucks))}${row('Calzoncillos recibidos', fmt(p.totals.truckClothes))}
          ${row('Mayor camión', p.records.biggestTruck ? `${fmt(p.records.biggestTruck)} (${esc(p.records.biggestTruckBy)})` : '—')}
          ${row('Más regalos en una sesión', fmt(p.records.mostGiftsSession))}${row('Niveles completados', Object.values(p.levels).filter((l) => l.cleared).length + ' / 10')}
          ${row('Tiempo total', dur(p.totals.playTime))}
          ${row('Eventos en vivo (sesión)', fmt(g.router.stats.events))}${row('Duplicados descartados', fmt(g.router.stats.duplicates))}</div>
        <div class="card"><h3>Mejores donadores (histórico)</h3>${allTop}</div>
      </div>
      <h3>Logros (${Object.keys(p.achievements).length}/${ACHIEVEMENTS.length})</h3><div class="grid g3">${ach}</div>
      <div class="row" style="margin-top:14px"><button class="btn" data-close>Cerrar</button></div>`, { wide: true, onClose: () => g.resume() });
  }

  showLevelComplete(level, sim, nextUnlocked) {
    const rk = this.game.rankings;
    const sent = rk?.top('sent', 1)[0], helped = rk?.top('helped', 1)[0];
    const hero = (u, label, color) => (u ? `<div class="lc-hero" style="--c:${color}">${avatar(u)}<div><small>${label}</small><b>${esc(u.nickname)}</b><span>${fmt(u.total)}</span></div></div>` : '');
    const m = this._modal(`<div class="lc"><div class="lc-crown">👑</div><div class="lc-kicker">NIVEL ${level.index + 1} SUPERADO</div><h2>¡${esc(level.name)} COMPLETADA!</h2>
      <div class="lc-stats">
        <div><b>${fmt(sim.introduced)}</b><small>prendas lavadas</small></div>
        <div><b>${fmt(sim.stats.added)}</b><small>enviadas por seguidores</small></div>
        <div><b>${dur(sim.stats.playTime)}</b><small>tiempo</small></div>
        <div><b>💰 ${fmt(sim.stats.coinsEarned)}</b><small>monedas</small></div>
      </div>
      ${sent || helped ? `<div class="lc-heroes">${hero(sent, 'Más ropa enviada', '#ff5c8a')}${hero(helped, 'Más ayuda lavando', '#25f4ee')}</div>` : ''}
      <div class="row" style="justify-content:center;margin-top:16px">${level.index < 9 ? '<button class="btn" id="cNext">Siguiente nivel ▶</button>' : '<button class="btn" data-close>¡Eres leyenda!</button>'}<button class="btn sec" data-close>Seguir aquí</button></div></div>`, { onClose: () => this.game.resume() });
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
