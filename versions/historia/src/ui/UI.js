// MODO HISTORIA · Interfaz HTML superpuesta: HUD, diálogos con retrato,
// radio de Doña Rosa, encargos urgentes, tienda por pestañas y menús.
import { UPGRADES, TRANSPORT, SHOP_TABS } from '../sim/upgrades.js';
import { ACHIEVEMENTS } from '../core/Profile.js';
import { getTheme } from '../world/themes.js';
import { CHAPTERS, CAST, DIFFICULTY, STORY_GOAL, storyText, quotaBefore } from '../story/chapters.js';
import { LEVEL_INFO } from '../sim/levels.js';

const $ = (sel, root = document) => root.querySelector(sel);
const fmt = (n) => String(Math.floor(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); // 8.000 y 1.000.000
/** Duración legible: «45 s», «12 min», «1 h 05 min». */
const dur = (sec) => {
  sec = Math.max(0, Math.floor(sec || 0));
  if (sec < 60) return `${sec} s`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
};
/** Reloj «m:ss» o «h:mm:ss». */
const clock = (sec) => {
  sec = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
};
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class UI {
  constructor(root, game) {
    this.root = root; this.game = game;
    this.lastHud = 0;
    this.lastLeft = null;
    this.modal = null;
    this.dialog = null;
    root.innerHTML = `
      <div id="hud" class="hidden">
        <div id="counter" class="glass">
          <div class="lbl" id="cLbl">Faltan para la cuota del capítulo</div>
          <div class="num" id="cNum">0</div>
          <div class="bar"><i id="cBar"></i></div>
          <div class="sub"><span>Lavadas: <b id="cDone">0</b></span><span id="cPct">0%</span><span>Cuota: <b id="cTot">0</b></span></div>
          <div class="million"><span>🏆</span><div class="mbar"><i id="mBar"></i></div><b id="mNum">0 / 1.000.000</b></div>
        </div>
        <div id="left">
          <div id="levelBox" class="glass"><div class="n" id="lvN">CAPÍTULO 1 / 10</div><div class="t" id="lvT"></div><div class="where" id="lvW"></div>
            <div class="row"><span class="chip" id="coins">💰 0</span><span class="chip" id="doses">🧤 Manos</span><span class="chip" id="robotsChip">🤖 0</span></div></div>
          <div id="objectives" class="glass"><h4>Objetivos extra (dan monedas)</h4><div id="objList"></div></div>
        </div>
        <div id="right">
          <div id="clockBox" class="glass"><span>⏱️ <b id="clk">0:00</b></span><span id="diffTag"></span></div>
          <div id="pipeline" class="glass"><h4>Estado de la lavandería</h4><div id="plList"></div></div>
          <div id="boosts"></div>
        </div>
        <div id="rush" class="hidden"></div>
        <div id="radio" class="hidden"></div>
        <div id="crosshair"></div>
        <div id="prompt" class="glass hidden"></div>
        <div id="hint">WASD moverse · Shift correr · Espacio saltar · mantén E recoger / meter / reparar · F aparcar transporte · Q soltar · B tienda · Tab estadísticas · Esc pausa</div>
        <div id="carry" class="glass hidden"></div>
        <div id="floats"></div>
        <div id="toasts"></div>
        <div id="banner"></div>
        <div id="cine" class="hidden"></div>
        <div id="perf" class="hidden"></div>
        <div id="clickToPlay" class="glass hidden">🖱️ Haz clic para jugar</div>
      </div>
      <div id="title"></div>
      <div id="modalRoot"></div>`;
    this.el = {
      hud: $('#hud'), cLbl: $('#cLbl'), cNum: $('#cNum'), cBar: $('#cBar'), cDone: $('#cDone'), cPct: $('#cPct'), cTot: $('#cTot'),
      mBar: $('#mBar'), mNum: $('#mNum'),
      lvN: $('#lvN'), lvT: $('#lvT'), lvW: $('#lvW'), coins: $('#coins'), doses: $('#doses'), robots: $('#robotsChip'),
      obj: $('#objList'), pl: $('#plList'), boosts: $('#boosts'), clk: $('#clk'), diff: $('#diffTag'),
      rush: $('#rush'), radio: $('#radio'), banner: $('#banner'),
      cross: $('#crosshair'), prompt: $('#prompt'), carry: $('#carry'), floats: $('#floats'), toasts: $('#toasts'),
      cine: $('#cine'), perf: $('#perf'), title: $('#title'), modalRoot: $('#modalRoot'),
      hint: $('#hint'), click: $('#clickToPlay'),
    };
    this.el.click.onclick = () => this.game.resume();
    this.showTitle();
  }

  // ------------------------------------------------------------------ HUD
  setStreamerMode(on) { this.el.hint.classList.toggle('hidden', !!on); }

  setChapter(ch, level) {
    this.el.lvN.textContent = `CAPÍTULO ${ch + 1} / ${CHAPTERS.length}`;
    this.el.lvT.textContent = CHAPTERS[ch].title;
    this.el.lvW.textContent = `📍 ${level.name}`;
    this._oh = this._ph = null;
    this.lastLeft = null;
    this.rushBanner(null);
  }

  update(dt, sim, game) {
    if (this.dialog) this._tickDialog(dt);
    this.lastHud += dt;
    if (this.lastHud < 0.1) return;
    this.lastHud = 0;
    const st = sim.story, quota = st?.quota || sim.introduced;
    const left = sim.storyLeft;
    if (this.lastLeft !== null && left !== this.lastLeft) {
      const cls = left > this.lastLeft ? 'bump' : 'down';
      if (left > this.lastLeft + 200 || left < this.lastLeft - 1500) {
        this.el.cNum.classList.remove('bump', 'down'); void this.el.cNum.offsetWidth; this.el.cNum.classList.add(cls);
      }
    }
    this.lastLeft = left;
    this.el.cNum.textContent = fmt(left);
    const done = quota - left, pct = quota ? done / quota : 0;
    this.el.cBar.style.width = (pct * 100).toFixed(2) + '%';
    this.el.cDone.textContent = fmt(done);
    this.el.cTot.textContent = fmt(quota);
    this.el.cPct.textContent = (pct * 100).toFixed(1) + '%';
    const total = game.totalWashed;
    this.el.mBar.style.width = (total / STORY_GOAL * 100).toFixed(2) + '%';
    this.el.mNum.textContent = `${fmt(total)} / 1.000.000`;
    this.el.coins.textContent = '💰 ' + fmt(sim.coins);
    const T = TRANSPORT[sim.carrier.tier];
    this.el.doses.textContent = `${T.icon} ${T.name}`;
    this.el.robots.textContent = '🤖 ' + sim.robots.length;
    this.el.clk.textContent = clock(sim.stats.playTime);
    const D = game.difficulty;
    const dh = `${D.icon} ${D.name}`;
    if (this.el.diff.textContent !== dh) this.el.diff.textContent = dh;
    // objetivos extra
    const oh = sim.objectives.filter((o) => o.reward > 0).map((o) => {
      const prog = Math.min(1, sim.objectiveProgress(o) / o.target);
      return `<div class="obj ${o.done ? 'done' : ''}">${o.done ? '✅' : '◻️'} ${esc(o.text.replace('{t}', fmt(o.target)))}<span class="rw">+${fmt(o.reward)}💰</span><div class="p"><i style="width:${(o.done ? 1 : prog) * 100}%"></i></div></div>`;
    }).join('');
    if (oh !== this._oh) { this.el.obj.innerHTML = oh; this._oh = oh; }
    // estado: dónde está toda la ropa del capítulo (siempre cuadra con el contador)
    const b = sim.breakdown();
    let running = 0, filling = 0, active = 0, broken = 0;
    for (const w of sim.washers) { if (!w.active) continue; active++; if (w.broken) broken++; else if (w.state === 'running') running++; else if (w.state === 'filling') filling++; }
    const rows = [
      ['#a0784a', `Montones (${b.pileCount})`, fmt(b.piles - b.floor)],
      ['#7d6a55', 'Regada por el suelo', fmt(b.floor)],
      ['#ffb347', 'En la cinta', fmt(b.belt)],
      ['#ffd23f', 'Transportando', fmt(b.carried)],
      ['#c58cff', 'Por llegar (camiones)', fmt(st?.arriveLeft || 0)],
      ['#4fc3ff', 'Lavadoras', `${running} lavando · ${filling} cargando · ${active - running - filling - broken} libres`],
    ];
    if (broken) rows.push(['#ff4040', '<b style="color:#ff6b6b">Averiadas</b>', `<span style="color:#ff6b6b">${broken} 🔧</span>`]);
    const ph = rows.map(([c, n, v]) => `<div class="pl"><span class="d" style="background:${c}"></span>${n}<span class="v">${v}</span></div>`).join('')
      + `<div class="pl"><span class="d" style="background:#5cff8a"></span><b>Lavada</b><span class="v" style="color:#5cff8a">${fmt(sim.washed)}</span></div>`;
    if (ph !== this._ph) { this.el.pl.innerHTML = ph; this._ph = ph; }
    // avisos
    const bs = [];
    if (st && st.arriveLeft > 0) bs.push(`🚛 Próxima entrega en ${Math.max(0, Math.ceil(st.nextDelivery - sim.now))} s`);
    const pt = game.director?.pendingTrucks || 0;
    if (pt) bs.push(`🚛 Camión descargando en el muelle`);
    if (broken) bs.push(`<span style="color:#ff8080">🔧 ${broken} lavadora${broken > 1 ? 's' : ''} averiada${broken > 1 ? 's' : ''}</span>`);
    if (sim.beltCount / sim.beltCap > 0.92) bs.push('🛤️ ¡La cinta se desborda!');
    const bh = bs.map((t) => `<div class="boost glass">${t}</div>`).join('');
    if (bh !== this._bh) { this.el.boosts.innerHTML = bh; this._bh = bh; }
    // encargo urgente
    this._rushTick(sim);
    // perf
    if (game.settings.showPerf) {
      this.el.perf.classList.remove('hidden');
      const i = game.renderer.info;
      this.el.perf.textContent = `FPS ${game.fps.toFixed(0)} · draw ${i.render.calls} · tris ${(i.render.triangles / 1e3).toFixed(0)}k · física ${game.world.physics.activeCount}/${game.world.physics.loose.length} · partículas ${game.fx.count} · robots ${sim.robots.length} · ${game.memInfo()}`;
    } else this.el.perf.classList.add('hidden');
  }

  // ------------------------------------------------------------------ encargos urgentes
  rushBanner(rush) {
    this._rush = rush || null;
    if (!rush) { this.el.rush.classList.add('hidden'); this.el.rush.innerHTML = ''; this._rk = null; return; }
    this.el.rush.classList.remove('hidden');
    this.el.rush.classList.remove('pop'); void this.el.rush.offsetWidth; this.el.rush.classList.add('pop');
  }

  _rushTick(sim) {
    const r = sim.story?.rush;
    if (!r) { if (this._rush) this.rushBanner(null); return; }
    if (!this._rush) this.rushBanner(r);
    const left = Math.max(0, r.t0 + r.dur - sim.now), got = Math.min(r.target, sim.washed - r.start);
    const k = `${Math.ceil(left)}|${got}`;
    if (k === this._rk) return;
    this._rk = k;
    this.el.rush.classList.toggle('hurry', left < 15);
    this.el.rush.innerHTML = `<div class="t">⏱️ ENCARGO URGENTE <span class="s">${Math.ceil(left)} s</span></div>
      <div class="b"><i style="width:${(got / r.target * 100).toFixed(1)}%"></i></div>
      <div class="d">Lava <b>${fmt(r.target)}</b> prendas · llevas <b>${fmt(got)}</b> · paga <b>💰 ${fmt(Math.round(r.reward))}</b></div>`;
  }

  // ------------------------------------------------------------------ radio (mensajes que no paran el juego)
  radio(who, text, ms = 7500) {
    const c = CAST[who] || CAST.radio;
    clearTimeout(this._radioT);
    const r = this.el.radio;
    r.innerHTML = `<div class="face" style="--c:${c.color}">${c.face}</div><div class="tx"><b style="color:${c.color}">${esc(c.name)}</b><span>${esc(text)}</span></div>`;
    r.classList.remove('hidden', 'pop'); void r.offsetWidth; r.classList.add('pop');
    this._radioT = setTimeout(() => r.classList.add('hidden'), ms);
  }

  prompt(state, sim) {
    const p = this.el.prompt;
    const a = state.action;
    this.el.cross.classList.toggle('act', !!(a && a.label));
    if (!a || (!a.label && !a.info)) { p.classList.add('hidden'); }
    else {
      p.classList.remove('hidden');
      p.classList.toggle('repair', !!a.repair);
      if (a.label) {
        const prog = state.progress > 0 ? state.progress : a.prog ? a.prog() : 0;
        const ring = `<svg viewBox="0 0 42 42"><circle cx="21" cy="21" r="18" fill="none" stroke="rgba(255,210,63,.25)" stroke-width="3"/><circle cx="21" cy="21" r="18" fill="none" stroke="#fff" stroke-width="3" stroke-dasharray="113" stroke-dashoffset="${(113 * (1 - prog)).toFixed(1)}"/></svg>`;
        const html = `<span class="k">${a.hold > 0.2 || a.continuous ? ring : ''}E</span>${esc(a.label)}${a.repair && prog > 0 ? ` · ${Math.round(prog * 100)}%` : ''}${a.alt ? `<span class="alt">· ${esc(a.alt)}</span>` : ''}`;
        if (html !== this._pr) { p.innerHTML = html; this._pr = html; }
      } else {
        const html = `<span class="info">${esc(a.info)}</span>${a.alt ? `<span class="alt">· ${esc(a.alt)}</span>` : ''}`;
        if (html !== this._pr) { p.innerHTML = html; this._pr = html; }
      }
    }
    const parts = [];
    const h = sim.hands, c = sim.carrier;
    const slow = sim.carrySlow();
    const heavy = slow < 0.97 ? ` <span class="heavy">🐢 −${Math.round((1 - slow) * 100)}% velocidad</span>` : '';
    if (h.count) parts.push(`<span class="c">🧺 Brazos: ${fmt(h.count)} / ${fmt(sim.armCap)}${sim.usingCarrier ? '' : heavy}</span>`);
    if (c.tier) {
      const T = TRANSPORT[c.tier];
      const ch = c.holder;
      const full = ch.count >= ch.cap;
      parts.push(`<span class="c ${full ? 'full' : ''}">${T.icon} ${esc(T.name)}${c.attached ? '' : ' (aparcado)'}: ${fmt(ch.count)} / ${fmt(ch.cap)}${full ? ' · ¡LLENO!' : ''}<i class="cb"><i style="width:${Math.min(100, ch.count / ch.cap * 100)}%"></i></i>${sim.usingCarrier ? heavy : ''}</span>`);
    }
    const chh = parts.join('');
    if (chh !== this._ch) { this.el.carry.innerHTML = chh; this.el.carry.classList.toggle('hidden', !chh); this._ch = chh; }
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

  // las explosiones de espuma no existen en la historia; se dejan por compatibilidad
  foamWarning() {}
  foamBurst() {}

  showCinematic({ stage, user, amount }) {
    const c = this.el.cine;
    c.classList.remove('hidden');
    this.el.hud.classList.add('cinematic');
    if (stage === 'incoming') {
      c.innerHTML = `<div class="bars"></div><div class="warn"><span>🚛 ¡ENTREGA DE CLIENTES! 🚛</span></div>
        <div class="who"><div class="gifter">Ropa sucia de toda la ciudad para<b>${esc(user)}</b></div></div>`;
    } else {
      c.innerHTML = `<div class="bars"></div>
        <div class="msg"><div class="big">¡HA LLEGADO UN CARGAMENTO!</div>
        <div class="amt">+${fmt(amount)} PRENDAS SUCIAS 🧺</div></div>
        <div class="who"><div class="gifter">Llévalas a las lavadoras · F4 salta la escena</div></div>`;
    }
  }

  hideCinematic() { this.el.cine.classList.add('hidden'); this.el.cine.innerHTML = ''; this.el.hud.classList.remove('cinematic'); }

  // ------------------------------------------------------------------ diálogos
  get dialogOpen() { return !!this.dialog; }

  /** Conversación a pantalla completa (retrato + texto que se escribe solo). */
  _dialog(lines, ch, { kicker = '', title = '', onDone } = {}) {
    const m = this._modal(`<div class="dlg">
        ${kicker ? `<div class="dk">${esc(kicker)}</div>` : ''}${title ? `<h2 class="dt">${esc(title)}</h2>` : ''}
        <div class="dbox"><div class="face"></div><div class="dtx"><b class="who"></b><p class="line"></p></div></div>
        <div class="dnav"><span class="dots"></span><span class="dhelp">Clic / Enter / E para seguir · Esc para saltar</span><button class="btn" id="dNext">Seguir ▶</button></div>
      </div>`, { locked: true, cls: 'dialog' });
    this.dialog = { lines: lines.map((l) => ({ ...l, text: storyText(l.text, ch) })), i: -1, shown: 0, el: m, onDone };
    m.addEventListener('mousedown', (e) => { if (!e.target.closest('button')) this.advanceDialog(); });
    $('#dNext', m).onclick = (e) => { e.stopPropagation(); this.advanceDialog(); };
    this._nextLine();
  }

  _nextLine() {
    const d = this.dialog;
    d.i++;
    if (d.i >= d.lines.length) { this._endDialog(); return; }
    const l = d.lines[d.i], c = CAST[l.who] || CAST.radio, m = d.el;
    d.shown = 0;
    const face = $('.face', m);
    face.textContent = c.face; face.style.setProperty('--c', c.color);
    face.classList.remove('talk'); void face.offsetWidth; face.classList.add('talk');
    const who = $('.who', m); who.textContent = c.name; who.style.color = c.color;
    $('.line', m).textContent = '';
    $('.dots', m).innerHTML = d.lines.map((_, k) => `<i class="${k <= d.i ? 'on' : ''}"></i>`).join('');
    $('#dNext', m).textContent = d.i === d.lines.length - 1 ? 'Continuar ✔' : 'Seguir ▶';
    this.game.audio.play('click', { gain: 0.5 });
  }

  _tickDialog(dt) {
    const d = this.dialog;
    if (!d || d.i < 0 || d.i >= d.lines.length) return;
    const text = d.lines[d.i].text;
    if (d.shown >= text.length) return;
    d.shown = Math.min(text.length, d.shown + dt * 55 * (this.game.settings.dialogSpeed || 1));
    $('.line', d.el).textContent = text.slice(0, Math.floor(d.shown));
  }

  /** Clic/Enter: completa la frase o pasa a la siguiente. */
  advanceDialog() {
    const d = this.dialog;
    if (!d) return;
    const text = d.lines[d.i]?.text || '';
    if (d.shown < text.length) { d.shown = text.length; $('.line', d.el).textContent = text; return; }
    this._nextLine();
  }

  skipDialog() { if (this.dialog) this._endDialog(); }

  _endDialog() {
    const d = this.dialog;
    this.dialog = null;
    this.closeModal();
    d?.onDone?.();
  }

  showChapterIntro(ch, onDone) {
    const C = CHAPTERS[ch];
    this._dialog(C.intro, ch, { kicker: `CAPÍTULO ${ch + 1} DE ${CHAPTERS.length} · ${LEVEL_INFO[C.level]?.name || ''}`, title: C.title, onDone: () => this.showGoal(ch, onDone) });
  }

  /** Tarjeta con la meta del capítulo (después del diálogo inicial). */
  showGoal(ch, onDone) {
    const C = CHAPTERS[ch], g = this.game, D = g.difficulty;
    const st = g.sim.story;
    const bits = [
      `🧺 <b>${fmt(C.quota)}</b> prendas en total: <b>${fmt(g.level.startClothes)}</b> ya están aquí y <b>${fmt(st.arriveLeft)}</b> llegarán en camiones y por la cinta`,
      C.breakChance > 0 ? '🔧 Las lavadoras pueden <b>averiarse</b>: mantén E sobre ellas para repararlas' : null,
      C.rush ? '⏱️ Habrá <b>encargos urgentes</b>: lava rápido y cobra el doble y pico' : null,
      `🐢 La carga pesa: con los brazos o el transporte llenos vas <b>hasta un ${Math.round(Math.min(0.6, g.level.stats.slow) * 100)}% más lento</b>`,
      `💰 Recompensa por terminar: <b>${fmt(Math.round(C.reward * (g.sim.mods.chapterBonusMul || 1)))}</b> monedas`,
    ].filter(Boolean);
    const m = this._modal(`<div class="goal"><div class="dk">${D.icon} ${esc(D.name)} · CAPÍTULO ${ch + 1}</div><h2>${esc(storyText(C.goalText, ch))}</h2>
      <ul>${bits.map((b) => `<li>${b}</li>`).join('')}</ul>
      <div class="row" style="justify-content:center;margin-top:16px"><button class="btn" id="gGo">¡A trabajar! ▶</button></div></div>`, { locked: true });
    $('#gGo', m).onclick = () => { this.closeModal(); onDone?.(); };
  }

  showChapterOutro(ch, onDone) {
    const C = CHAPTERS[ch];
    this._dialog(C.outro, ch, { kicker: `CAPÍTULO ${ch + 1} COMPLETADO`, title: C.title, onDone });
  }

  showChapterComplete({ ch, reward, time, sim }) {
    const g = this.game, st = g.story;
    const total = st.before;
    const nx = CHAPTERS[ch + 1];
    const m = this._modal(`<div class="lc"><div class="lc-crown">🏆</div><div class="lc-kicker">CAPÍTULO ${ch + 1} SUPERADO</div><h2>${esc(CHAPTERS[ch].title)}</h2>
      <div class="lc-stats">
        <div><b>${fmt(CHAPTERS[ch].quota)}</b><small>prendas lavadas</small></div>
        <div><b>${dur(time)}</b><small>tiempo</small></div>
        <div><b>${fmt(sim.stats.repairs)} / ${fmt(sim.stats.rushDone)}</b><small>reparaciones / encargos</small></div>
        <div><b>💰 +${fmt(reward)}</b><small>recompensa</small></div>
      </div>
      <div class="million big"><span>🏆</span><div class="mbar"><i style="width:${(total / STORY_GOAL * 100).toFixed(2)}%"></i></div><b>${fmt(total)} / 1.000.000</b></div>
      <p style="text-align:center">Monedas para el siguiente capítulo: <b style="color:var(--acc)">💰 ${fmt(st.coins)}</b> · tus mejoras vienen contigo.</p>
      <div class="row" style="justify-content:center;margin-top:12px"><button class="btn" id="cNext">Capítulo ${ch + 2}: ${esc(nx.title)} ▶</button><button class="btn sec" id="cTitle">🏠 Menú principal</button></div></div>`, { locked: true });
    $('#cNext', m).onclick = () => { this.closeModal(); g.nextChapter(); };
    $('#cTitle', m).onclick = () => { this.closeModal(); g.toTitle(); };
  }

  /** Final de la historia. */
  showEnding(p) {
    const g = this.game, st = p.story;
    const total = st.times.reduce((a, b) => a + (b || 0), 0);
    const D = DIFFICULTY[st.difficulty] || DIFFICULTY.normal;
    const rows = CHAPTERS.map((c, i) => `<div class="stat"><span>${i + 1}. ${esc(c.title)}</span><b>${dur(st.times[i])}</b></div>`).join('');
    const m = this._modal(`<div class="lc ending"><div class="lc-crown">👑</div><div class="lc-kicker">FIN DE LA HISTORIA · ${D.icon} ${esc(D.name)}</div>
      <h2>¡UN MILLÓN DE PRENDAS LAVADAS!</h2>
      <p style="text-align:center">Doña Rosa conserva su lavandería, LavaCorp se retira y el Gran Contrato de la ciudad es vuestro.</p>
      <div class="lc-stats">
        <div><b>1.000.000</b><small>prendas</small></div>
        <div><b>${dur(total)}</b><small>tiempo total</small></div>
        <div><b>${fmt(p.totals.repairs)}</b><small>reparaciones</small></div>
        <div><b>${fmt(p.totals.rushDone)}</b><small>encargos urgentes</small></div>
      </div>
      <div class="card grid g2" style="margin-top:12px;gap:0 24px">${rows}</div>
      <div class="row" style="justify-content:center;margin-top:16px"><button class="btn" id="eNew">🔁 Nueva historia</button><button class="btn sec" id="eTitle">🏠 Menú principal</button></div></div>`, { locked: true, wide: true });
    g.fx.confetti.rain(0, 0, g.world.W * 0.8, g.world.D * 0.8, g.world.H - 1, 1500);
    $('#eNew', m).onclick = () => this.showDifficulty();
    $('#eTitle', m).onclick = () => { this.closeModal(); g.toTitle(); };
  }

  // ------------------------------------------------------------------ menús
  _modal(html, { onClose, wide, locked, cls = '' } = {}) {
    this.closeModal(true);
    const m = document.createElement('div');
    m.className = `modal ${cls}`;
    m.innerHTML = `<div class="panel" ${wide ? 'style="width:min(1200px,96vw)"' : ''}>${html}</div>`;
    if (!locked) m.addEventListener('mousedown', (e) => { if (e.target === m) this.closeModal(); });
    this.el.modalRoot.appendChild(m);
    this.modal = { el: m, onClose, locked: !!locked };
    m.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => this.closeModal()));
    const fill = (r) => { const lo = +r.min || 0, hi = +r.max || 100; r.style.setProperty('--p', `${((+r.value - lo) / (hi - lo || 1)) * 100}%`); };
    m.addEventListener('input', (e) => { if (e.target.type === 'range') fill(e.target); });
    queueMicrotask(() => m.querySelectorAll('input[type=range]').forEach(fill));
    return m;
  }

  /** Cierra la ventana abierta (`silent`: sin su callback, porque se abre otra encima). */
  closeModal(silent = false) {
    if (!this.modal) return;
    const cb = this.modal.onClose;
    this.modal.el.remove();
    this.modal = null;
    if (!silent) cb?.();
  }

  get modalOpen() { return !!this.modal; }
  get modalLocked() { return !!this.modal?.locked; }

  showTitle() {
    const t = this.el.title, g = this.game, st = g.profile.story;
    t.classList.remove('hidden');
    this.el.hud.classList.add('hidden');
    const can = st.started && !st.finished;
    const done = Math.min(STORY_GOAL, st.before);
    t.innerHTML = `
      <div class="logo">MEGA<br>LAVANDERÍA<small>3D · MODO HISTORIA</small></div>
      <div class="tag">«El Millón de Doña Rosa» · 10 capítulos · lava <b>1.000.000</b> de prendas y salva la lavandería del barrio</div>
      ${st.started ? `<div class="tprog glass"><div class="million"><span>🏆</span><div class="mbar"><i style="width:${(done / STORY_GOAL * 100).toFixed(2)}%"></i></div><b>${fmt(done)} / 1.000.000</b></div>
        <small>${st.finished ? '¡Historia completada!' : `Capítulo ${st.chapter + 1}: ${esc(CHAPTERS[st.chapter].title)}`} · ${esc((DIFFICULTY[st.difficulty] || DIFFICULTY.normal).name)}</small></div>` : ''}
      <div class="menu">
        ${can ? '<button class="btn" id="tCont">▶ CONTINUAR</button>' : ''}
        <button class="btn ${can ? 'sec' : ''}" id="tNew">${can || st.finished ? '✨ Nueva historia' : '▶ EMPEZAR LA HISTORIA'}</button>
        <button class="btn sec" id="tCh">📖 Capítulos</button>
        <button class="btn sec" id="tHelp">❓ Cómo jugar</button>
        <button class="btn sec" id="tSettings">⚙️ Ajustes</button>
        <button class="btn sec" id="tStats">📊 Récords</button>
      </div>
      <div class="foot">Modo Historia: los espectadores del directo sólo miran — no hay regalos ni eventos en vivo.</div>`;
    const c = $('#tCont'); if (c) c.onclick = () => g.continueStory();
    $('#tNew').onclick = () => { g.audio.init(); if (st.started && !st.finished && !confirm('¿Empezar una historia nueva? Se perderá la partida actual.')) return; this.showDifficulty(); };
    $('#tCh').onclick = () => this.showChapters();
    $('#tHelp').onclick = () => this.showHelp();
    $('#tSettings').onclick = () => this.showSettings();
    $('#tStats').onclick = () => this.showStats();
  }

  hideTitle() { this.el.title.classList.add('hidden'); this.el.hud.classList.remove('hidden'); }

  hideAll() { this.el.title.classList.add('hidden'); this.el.hud.classList.add('hidden'); }

  showDifficulty() {
    const cards = Object.values(DIFFICULTY).map((d) => `<div class="lvl diff" data-d="${d.id}"><div class="num">${d.icon}</div><div class="nm">${esc(d.name)}</div><div class="st">${esc(d.desc)}</div></div>`).join('');
    const m = this._modal(`<h2>✨ Nueva historia · elige la dificultad</h2><p>En todas hay que lavar <b>1.000.000 de prendas</b> en 10 capítulos. En Normal, una partida dura alrededor de hora y media o dos horas.</p>
      <div class="grid g3">${cards}</div><div class="row" style="margin-top:16px"><button class="btn sec" data-close>Cancelar</button></div>`);
    m.querySelectorAll('[data-d]').forEach((c) => (c.onclick = () => { this.closeModal(true); this.game.newStory(c.dataset.d); }));
  }

  showChapters() {
    const st = this.game.profile.story;
    const cards = CHAPTERS.map((c, i) => {
      const done = st.finished || i < st.chapter;
      const cur = st.started && !st.finished && i === st.chapter;
      const th = getTheme(LEVEL_INFO[c.level].theme);
      return `<div class="lvl chap ${done || cur ? '' : 'locked'} ${cur ? 'cur' : ''}">
        <div class="stars">${done ? '✅' : cur ? '▶' : '🔒'}</div>
        <div class="num">${i + 1}</div><div class="nm">${esc(c.title)}</div>
        <div class="sw" style="background:linear-gradient(90deg, ${th.bg}, ${th.trim}, ${th.fog[0]})"></div>
        <div class="st">${esc(LEVEL_INFO[c.level]?.name || '')}<br>Cuota: ${fmt(c.quota)} · acumulado ${fmt(quotaBefore(i) + c.quota)}${done && st.times[i] ? `<br>⏱️ ${dur(st.times[i])}` : ''}</div>
      </div>`;
    }).join('');
    this._modal(`<h2>📖 Capítulos</h2><p>Las diez cuotas suman exactamente <b>1.000.000</b>. Las mejoras que compras te acompañan de una lavandería a la siguiente.</p>
      <div class="grid g5">${cards}</div><div class="row" style="margin-top:16px"><button class="btn sec" data-close>Cerrar</button></div>`, { wide: true, onClose: () => this.game.resume() });
  }

  showHelp() {
    this._modal(`<h2>❓ Cómo jugar · Modo Historia</h2>
      <div class="grid g2">
        <div class="card"><h3>La meta</h3><p>Lavar <b>1.000.000 de prendas</b> en 10 capítulos (uno por lavandería). Cada capítulo tiene una <b>cuota</b>: parte de la ropa ya está allí y el resto llega en <b>camiones</b> y por la <b>cinta</b>. Cuando no queda nada por lavar, el capítulo termina.</p></div>
        <div class="card"><h3>Recoger y lavar</h3><p>Mantén <b>E</b> (o clic) sobre un montón, la ropa del suelo o la cinta para recoger. Mantén <b>E</b> sobre una <b>lavadora</b> para meter la ropa: cuenta como lavada y arranca sola.<br><b>F</b> aparca / coge el transporte · <b>Q</b> suelta la carga.</p></div>
        <div class="card"><h3>Dificultad</h3><p>🐢 <b>La carga pesa</b>: con los brazos o el carro llenos vas más lento.<br>🔧 <b>Averías</b>: una lavadora puede romperse al terminar un ciclo; mantén E sobre ella para repararla.<br>⏱️ <b>Encargos urgentes</b>: lava cierta cantidad antes de que acabe el tiempo y cobra mucho más.</p></div>
        <div class="card"><h3>Mejoras permanentes</h3><p>Lavar da monedas. En la tienda (<b>B</b>) hay 4 secciones: Trabajador, Lavadoras, Robots y Negocio. Lo que compras <b>se queda contigo</b> en los capítulos siguientes; algunas mejoras se desbloquean más adelante en la historia.</p></div>
        <div class="card"><h3>Controles</h3><p><b>WASD</b> moverse · <b>Shift</b> correr · <b>C</b> agacharse · <b>Espacio</b> saltar<br><b>B</b> tienda · <b>Tab</b> estadísticas · <b>V</b> tercera persona · <b>Esc</b> pausa · <b>F4</b> saltar escena · <b>F3</b> rendimiento</p></div>
        <div class="card"><h3>En directo</h3><p>Esta versión es sólo para jugar tú: tus espectadores <b>miran</b> la historia. No hay regalos, rankings ni eventos en vivo (para eso están las otras versiones del juego).</p></div>
      </div><div class="row" style="margin-top:14px"><button class="btn" data-close>¡Entendido!</button></div>`, { wide: true, onClose: () => this.game.resume() });
  }

  showSettings() {
    const s = this.game.settings;
    const m = this._modal(`<h2>⚙️ Ajustes</h2>
      <div class="grid g2">
        <label class="f">Calidad gráfica (se aplica al recargar)
          <select id="sQ"><option value="low">Baja</option><option value="medium">Media</option><option value="high">Alta</option></select></label>
        <label class="f">Escena de la primera entrega de cada capítulo
          <select id="sC"><option value="full">Completa</option><option value="short">Corta</option><option value="off">Sin cámara</option></select></label>
        <label class="f">Sensibilidad del ratón <input type="range" id="sS" min="0.3" max="2.5" step="0.05"></label>
        <label class="f">Velocidad del texto de los diálogos <input type="range" id="sD" min="0.5" max="3" step="0.25"></label>
        <label class="f">Volumen general <input type="range" id="vM" min="0" max="1" step="0.05"></label>
        <label class="f">Efectos <input type="range" id="vS" min="0" max="1" step="0.05"></label>
        <label class="f">Ambiente y máquinas <input type="range" id="vA" min="0" max="1" step="0.05"></label>
        <label class="f">Música <input type="range" id="vMu" min="0" max="1" step="0.05"></label>
        <div class="card">
          <label class="row"><input type="checkbox" id="sI"> Invertir eje Y</label>
          <label class="row"><input type="checkbox" id="sP"> Mostrar rendimiento (F3)</label>
          <label class="row"><input type="checkbox" id="sSM"> Modo streamer (ocultar ayuda de teclas)</label>
        </div>
      </div>
      <div class="row" style="margin-top:14px"><button class="btn" data-close>Guardar</button><button class="btn red" id="sReset">Borrar todo el progreso</button></div>`, { onClose: () => { this.game.applySettings(); this.game.resume(); } });
    const bind = (id, key, conv = (v) => v, prop = 'value') => {
      const e = $('#' + id, m); e[prop] = s[key];
      e.oninput = e.onchange = () => { s[key] = conv(e[prop]); this.game.applySettings(true); };
    };
    bind('sQ', 'quality'); bind('sC', 'cinematics'); bind('sS', 'sensitivity', Number); bind('sD', 'dialogSpeed', Number);
    bind('vM', 'volMaster', Number); bind('vS', 'volSfx', Number); bind('vA', 'volAmbient', Number); bind('vMu', 'volMusic', Number);
    bind('sI', 'invertY', Boolean, 'checked'); bind('sP', 'showPerf', Boolean, 'checked'); bind('sSM', 'streamerMode', Boolean, 'checked');
    $('#sReset', m).onclick = () => { if (confirm('¿Seguro? Se borrará la historia, los récords y los logros.')) this.game.resetProfile(); };
  }

  showPause() {
    const g = this.game;
    const m = this._modal(`<h2>⏸️ Pausa</h2><p>Capítulo ${g.ch + 1} · ${esc(g.chapter.title)} · el reloj está parado.</p>
      <div class="grid g3">
        <button class="btn" data-close>▶ Continuar</button>
        <button class="btn sec" id="pShop">🛒 Tienda (B)</button>
        <button class="btn sec" id="pStats">📊 Estadísticas (Tab)</button>
        <button class="btn sec" id="pCh">📖 Capítulos</button>
        <button class="btn sec" id="pSettings">⚙️ Ajustes</button>
        <button class="btn sec" id="pHelp">❓ Cómo jugar</button>
        <button class="btn sec" id="pRestart">🔄 Reiniciar capítulo</button>
        <button class="btn sec" id="pTitle">🏠 Menú principal</button>
      </div>`, { onClose: () => g.resume() });
    $('#pShop', m).onclick = () => this.showShop();
    $('#pStats', m).onclick = () => this.showStats();
    $('#pCh', m).onclick = () => this.showChapters();
    $('#pSettings', m).onclick = () => this.showSettings();
    $('#pHelp', m).onclick = () => this.showHelp();
    $('#pRestart', m).onclick = () => { if (confirm('¿Reiniciar el capítulo? Vuelves al principio de este capítulo con las monedas y mejoras que tenías al empezarlo.')) { this.closeModal(true); g.restartChapter(); } };
    $('#pTitle', m).onclick = () => { this.closeModal(true); g.toTitle(); };
  }

  showShop(tab = this._shopTab || 'worker') {
    const sim = this.game.sim;
    this._shopTab = tab;
    const render = () => {
      const items = UPGRADES.filter((u) => u.tab === this._shopTab).map((u) => {
        const owned = sim.owned[u.id] || 0, max = sim.upgradeMax(u.id);
        const cost = sim.upgradeCost(u.id);
        const locked = sim.upgradeLocked(u.id);
        const maxed = !locked && owned >= max;
        let name = u.name, desc = u.desc, icon = u.icon;
        if (u.id === 'transport') {
          const nx = TRANSPORT[Math.min(TRANSPORT.length - 1, sim.carrier.tier + 1)];
          if (sim.carrier.tier >= TRANSPORT.length - 1) { name = 'Transporte al máximo'; desc = `Ya tienes el ${TRANSPORT[sim.carrier.tier].name.toLowerCase()}.`; }
          else if (maxed) { name = `Transporte: ${nx.name}`; desc = `${nx.desc} Se desbloquea en el capítulo ${sim.carrier.tier * 2 + 1}.`; }
          else { name = `Transporte: ${nx.name}`; desc = `${nx.desc} Capacidad: ${fmt(Math.floor(nx.cap * sim.S.transportMul * sim.mods.carryMul))} prendas.`; icon = nx.icon; }
        }
        if (u.id === 'washer' && maxed) desc = 'Todos los huecos de esta lavandería están ocupados (en las más grandes hay más).';
        const btn = locked ? `<button class="btn sec" disabled>🔒 Cap. ${u.from + 1}</button>`
          : `<button class="btn ${maxed ? 'sec' : ''}" data-buy="${u.id}" ${maxed || sim.coins < cost ? 'disabled' : ''}>${maxed ? 'MÁX' : `💰 ${fmt(cost)}`}</button>`;
        return `<div class="card shop-item ${locked ? 'locked' : ''}"><div class="ic">${icon}</div><div><div class="nm">${esc(name)}</div><div class="ds">${esc(desc)}</div><div class="lv">${locked ? `Desde el capítulo ${u.from + 1}` : `${owned} / ${max}`}</div></div>${btn}</div>`;
      }).join('');
      const tabs = SHOP_TABS.map((t) => `<button class="btn ${t.id === this._shopTab ? '' : 'sec'}" data-tab="${t.id}">${t.icon} ${esc(t.name)}</button>`).join('');
      m.querySelector('.panel').innerHTML = `<h2>🛒 Tienda</h2><p>Monedas: <b style="color:var(--acc)">💰 ${fmt(sim.coins)}</b> · <b>las mejoras son permanentes</b>: te acompañan el resto de la historia.</p>
        <div class="tabs">${tabs}</div>
        <div class="grid g2">${items}</div><div class="row" style="margin-top:14px"><button class="btn" data-close>Cerrar</button></div>`;
      m.querySelector('[data-close]').onclick = () => this.closeModal();
      m.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { this._shopTab = b.dataset.tab; render(); }));
      m.querySelectorAll('[data-buy]').forEach((b) => (b.onclick = () => { if (this.game.buy(b.dataset.buy)) render(); }));
    };
    const m = this._modal('', { onClose: () => this.game.resume(), wide: true });
    render();
  }

  showStats() {
    const g = this.game, sim = g.sim, p = g.profile.data, st = p.story;
    const s = sim.stats;
    const row = (k, v) => `<div class="stat"><span>${k}</span><b>${v}</b></div>`;
    const ach = ACHIEVEMENTS.map((a) => `<div class="ach ${p.achievements[a.id] ? 'on' : ''}"><span class="i">${a.icon}</span><div><b>${esc(a.name)}</b><br><small>${esc(a.desc)}</small></div></div>`).join('');
    const times = st.times.reduce((a, b) => a + (b || 0), 0);
    const best = Object.entries(p.best || {}).map(([k, v]) => row(`Mejor tiempo · ${esc(DIFFICULTY[k]?.name || k)}`, dur(v))).join('');
    this._modal(`<h2>📊 Estadísticas y récords</h2>
      <div class="grid g3">
        <div class="card"><h3>Este capítulo</h3>
          ${row('Cuota', fmt(sim.story?.quota || 0))}${row('Faltan', fmt(sim.storyLeft))}${row('Lavadas', fmt(sim.washed))}
          ${row('Recogidas', fmt(s.picked))}${row('Cogidas de la cinta', fmt(s.beltPicked))}${row('Montones despejados', fmt(s.pilesCleared))}${row('Ciclos de lavado', fmt(s.washCycles))}
          ${row('Entregas recibidas', fmt(s.deliveries))}${row('Averías / reparadas', `${fmt(s.breakdowns)} / ${fmt(s.repairs)}`)}${row('Encargos urgentes', `${fmt(s.rushDone)} de ${fmt(s.rushDone + s.rushFailed)}`)}
          ${row('Lavadas por robots', fmt(s.robotWashed))}${row('Monedas ganadas', fmt(s.coinsEarned))}${row('Tiempo', dur(s.playTime))}</div>
        <div class="card"><h3>La historia</h3>
          ${row('Dificultad', esc((DIFFICULTY[st.difficulty] || DIFFICULTY.normal).name))}${row('Capítulo', st.finished ? 'Terminada 👑' : `${st.chapter + 1} / ${CHAPTERS.length}`)}
          ${row('Prendas hacia el millón', fmt(g.totalWashed))}${row('Tiempo en capítulos terminados', dur(times))}
          ${row('Reparaciones (total)', fmt(p.totals.repairs))}${row('Encargos cumplidos (total)', fmt(p.totals.rushDone))}${row('Entregas recibidas (total)', fmt(p.totals.deliveries))}
          ${row('Historias terminadas', fmt(p.totals.finishes))}${best}${row('Tiempo total jugado', dur(p.totals.playTime))}</div>
        <div class="card"><h3>Tiempo por capítulo</h3>${CHAPTERS.map((c, i) => row(`${i + 1}. ${esc(c.title)}`, st.times[i] ? dur(st.times[i]) : (i === st.chapter && !st.finished ? '▶ en curso' : '—'))).join('')}</div>
      </div>
      <h3>Logros (${Object.keys(p.achievements).length}/${ACHIEVEMENTS.length})</h3><div class="grid g3">${ach}</div>
      <div class="row" style="margin-top:14px"><button class="btn" data-close>Cerrar</button></div>`, { wide: true, onClose: () => g.resume() });
  }
}
