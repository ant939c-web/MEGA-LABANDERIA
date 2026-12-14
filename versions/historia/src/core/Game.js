// MODO HISTORIA · Orquestador: une simulación, mundo 3D, jugador, cinemáticas,
// audio e interfaz, y lleva la historia (capítulos, diálogos, entregas de
// clientes, averías y encargos urgentes). Sin directo: los espectadores sólo miran.
import * as THREE from 'three';
import { Renderer } from '../render/Renderer.js';
import { FX } from '../render/Particles.js';
import { AudioEngine } from '../audio/AudioEngine.js';
import { Input } from '../player/Input.js';
import { Player } from '../player/Player.js';
import { Hands } from '../player/Hands.js';
import { Interaction } from '../player/Interaction.js';
import { World } from '../world/World.js';
import { Director } from '../cinematics/Director.js';
import { LaundrySim } from '../sim/LaundrySim.js';
import { makeStoryLevel, beltNearest } from '../sim/levels.js';
import { UPGRADE_INDEX, TRANSPORT } from '../sim/upgrades.js';
import { CHAPTERS, DIFFICULTY, STORY_GOAL } from '../story/chapters.js';
import { Profile } from './Profile.js';
import { UI } from '../ui/UI.js';

const fmt = (n) => String(Math.floor(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

export class Game {
  constructor(root) {
    this.root = root;
    this.profile = new Profile();
    this.settings = this.profile.data.settings;
    this.profile.data.totals.sessions++;
    this.mode = 'title';
    this.paused = false;
    this.fps = 60; this._fpsAcc = 0; this._fpsN = 0;

    const view = document.createElement('div'); view.id = 'view'; root.appendChild(view);
    const uiRoot = document.createElement('div'); uiRoot.id = 'ui'; root.appendChild(uiRoot);
    this.renderer = new Renderer(view, this.settings.quality);
    this.camera = this.renderer.camera;
    this.audio = new AudioEngine();
    this.input = new Input(this.renderer.renderer.domElement);
    this.fx = new FX(this.renderer.scene, this.settings.quality);
    this.fx.setScreenHeight(this.renderer.height);
    this.renderer.onResize.push((w, h, ph) => this.fx.setScreenHeight(ph));
    this.hands = new Hands(this.renderer.overlayScene);
    this.ui = new UI(uiRoot, this);
    this.director = new Director({ renderer: this.renderer, world: null, fx: this.fx, audio: this.audio, ui: this.ui, settings: this.settings });

    this.input.onLockChange = (locked) => {
      if (this.mode !== 'play') return;
      if (!locked && !this.ui.modalOpen && !this._suppressPause) this.pause();
      this._suppressPause = false;
      this.ui.el.click.classList.toggle('hidden', locked || this.ui.modalOpen);
    };
    this.renderer.renderer.domElement.addEventListener('click', () => { if (this.mode === 'play' && !this.ui.modalOpen) this.resume(); });
    window.addEventListener('beforeunload', () => this.save());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.save(); });

    this.applySettings();
    this.loadChapter(this.story.finished ? CHAPTERS.length - 1 : this.story.chapter);

    this.timer = new THREE.Timer();
    this.timer.connect?.(document);
    this.saveT = 0;
    this._tick = () => this.frame();
    this.renderer.renderer.setAnimationLoop(this._tick);
    window.__game = this; // útil para depurar desde la consola
  }

  get story() { return this.profile.data.story; }
  get difficulty() { return DIFFICULTY[this.story.difficulty] || DIFFICULTY.normal; }
  get chapter() { return CHAPTERS[this.ch]; }
  /** Prendas lavadas en toda la historia (capítulos terminados + el actual). */
  get totalWashed() { return Math.min(STORY_GOAL, this.story.before + (this.sim && !this._chapterClosed ? this.sim.washed : 0)); }

  // ------------------------------------------------------------ capítulos
  /** Construye la lavandería del capítulo `ch` (con la partida guardada si la hay). */
  loadChapter(ch) {
    ch = Math.max(0, Math.min(CHAPTERS.length - 1, ch));
    if (this.world) {
      this.director.clear();
      this.world.dispose();
      this.fx.clear();
      this.unsub?.();
      this.audio.machineLoops([]);
    }
    this.ch = ch;
    this._chapterClosed = false;
    const st = this.story;
    const level = makeStoryLevel(ch, CHAPTERS, this.difficulty);
    this.level = level;
    const saved = ch === st.chapter && !st.finished ? st.state : null;
    let sim;
    try { sim = new LaundrySim(level, saved); }
    catch (e) { console.warn('Partida guardada dañada, se reinicia el capítulo', e); sim = new LaundrySim(level, null); }
    if (!saved || !sim.owned || sim.now === 0) {
      // capítulo nuevo: las mejoras y monedas de la historia vienen contigo
      sim.owned = { ...(st.owned || {}) };
      sim.coins = st.coins || 0;
    }
    sim._applyMods();
    this.sim = sim;
    this.world = new World({
      renderer: this.renderer, level, sim, quality: this.renderer.q, fx: this.fx,
      storyInfo: () => ({ before: this.story.before, chapter: this.ch, title: this.chapter.title }),
    });
    this.world.onEvent = (t, d) => this._onWorldEvent(t, d);
    this.director.setWorld(this.world);
    if (!this.player) this.player = new Player(this.camera, this.input, this.world, sim, this.audio);
    else { this.player.world = this.world; this.player.sim = sim; }
    this.player.spawn(level);
    if (!this.interaction) this.interaction = new Interaction({ sim, world: this.world, player: this.player, hands: this.hands, audio: this.audio, ui: this.ui, fx: this.fx, input: this.input, camera: this.camera });
    else this.interaction.setWorld(this.world, sim);
    this.unsub = sim.on((t, d) => this._onSim(t, d));
    this.ui.setChapter(ch, level);
    this.titleOrbit = 0; this._titleY = null;
    this.applySettings();
  }

  /** Botón «Continuar»: vuelve al capítulo en curso (con su diálogo si no se vio). */
  continueStory() {
    this.audio.init();
    const st = this.story;
    if (!st.started || st.finished) return;
    if (this.ch !== st.chapter || this._chapterClosed) this.loadChapter(st.chapter);
    this._enterPlay();
  }

  /** Nueva historia con la dificultad elegida (borra la anterior). */
  newStory(difficulty) {
    this.audio.init();
    this.profile.newStory(difficulty);
    this.loadChapter(0);
    this._enterPlay();
  }

  _enterPlay() {
    this.mode = 'play';
    this.paused = false;
    this.ui.hideTitle();
    if (!this.story.seenIntro) {
      this._openMenu(() => this.ui.showChapterIntro(this.ch, () => {
        this.story.seenIntro = true;
        this.save();
        if (!this.profile.data.seenHelp) { this.profile.data.seenHelp = true; this.ui.showHelp(); return; }
        this.resume();
        this._chapterTips();
      }));
      return;
    }
    this.ui.toast(`Capítulo ${this.ch + 1} · ${this.chapter.title} · faltan ${fmt(this.sim.storyLeft)} prendas`, 'ok', 3500);
    this.resume();
  }

  _chapterTips() {
    const tips = this.chapter.tips || [];
    tips.forEach((t, i) => setTimeout(() => { if (this.mode === 'play') this.ui.radio('rosa', t); }, 2500 + i * 9000));
  }

  restartChapter() {
    const st = this.story;
    st.state = null;
    this.save();
    this.loadChapter(st.chapter);
    this.mode = 'play';
    this.ui.hideTitle();
    this.resume();
    this.ui.toast(`Capítulo ${this.ch + 1} reiniciado`, 'warn');
  }

  /** Se completó la cuota: guarda el avance, diálogo final y pantalla del capítulo. */
  _completeChapter() {
    if (this._chapterClosed) return;
    const st = this.story, sim = this.sim, C = this.chapter;
    this._chapterClosed = true;
    const reward = Math.round(C.reward * (sim.mods.chapterBonusMul || 1));
    const time = sim.stats.playTime;
    st.before += C.quota;
    st.times[this.ch] = time;
    st.coins = sim.coins + reward;
    st.owned = { ...sim.owned };
    st.state = null;
    st.seenIntro = false;
    const last = this.ch >= CHAPTERS.length - 1;
    if (last) {
      st.finished = true;
      const total = st.times.reduce((a, b) => a + (b || 0), 0);
      const best = this.profile.data.best;
      if (!best[st.difficulty] || total < best[st.difficulty]) best[st.difficulty] = total;
      this.profile.data.totals.finishes++;
    } else st.chapter = this.ch + 1;
    this.profile.save();
    this.director.clear(); // sin camiones ni escenas a medias detrás del diálogo final
    this.audio.play('levelComplete');
    this.fx.confetti.rain(0, 0, this.world.W * 0.8, this.world.D * 0.8, this.world.H - 1, 900);
    const info = { ch: this.ch, reward, time, sim, last };
    this._openMenu(() => this.ui.showChapterOutro(this.ch, () => {
      if (last) this.ui.showEnding(this.profile.data);
      else this.ui.showChapterComplete(info);
    }));
  }

  /** Desde la pantalla de capítulo completado. */
  nextChapter() {
    this.loadChapter(this.story.chapter);
    this._enterPlay();
  }

  pause() {
    if (this.mode !== 'play' || this.ui.modalOpen) return;
    this.paused = true;
    this.ui.showPause();
  }

  resume() {
    if (this.mode !== 'play') return;
    this.paused = false;
    this.audio.init();
    if (this.ui.modalOpen) return;
    this.input.lock();
    this.ui.el.click.classList.add('hidden');
  }

  toTitle() {
    this.save();
    this.mode = 'title';
    this._suppressPause = true;
    this.input.unlock();
    this.ui.showTitle();
  }

  _openMenu(fn) {
    this._suppressPause = true;
    this.input.unlock();
    fn();
  }

  // ------------------------------------------------------------ ajustes
  applySettings(save = false) {
    const s = this.settings;
    this.audio.setVolume('master', s.volMaster);
    this.audio.setVolume('sfx', s.volSfx);
    this.audio.setVolume('ambient', s.volAmbient);
    this.audio.setVolume('music', s.volMusic);
    if (this.player) { this.player.sens = 0.0022 * s.sensitivity; this.player.invertY = s.invertY; }
    this.ui.setStreamerMode(s.streamerMode);
    if (s.quality !== this.renderer.qualityName && save) this._qualityChanged = true;
    if (save) this.profile.save();
  }

  resetProfile() {
    this.profile.reset();
    this.settings = this.profile.data.settings;
    this.director.settings = this.settings;
    this.ui.closeModal();
    this.loadChapter(0);
    this.toTitle();
    this.ui.toast('Progreso borrado', 'warn');
  }

  // ------------------------------------------------------------ guardado
  save() {
    if (!this.sim) return;
    const st = this.story;
    if (st.started && !st.finished && !this._chapterClosed && this.ch === st.chapter) st.state = this.sim.toJSON();
    this.profile.save();
  }

  // ------------------------------------------------------------ eventos sim
  _confetti(n) {
    const c = this.camera.position, f = this.player.forward(new THREE.Vector3());
    this.fx.confetti.burst(c.x + f.x * 4, c.y + 2.5, c.z + f.z * 4, n, 7);
  }

  _onSim(type, d) {
    const ui = this.ui, audio = this.audio, T = this.profile.data.totals;
    switch (type) {
      case 'objective':
        audio.play('objective');
        ui.toast(`🎯 Objetivo cumplido: ${d.text.replace('{t}', fmt(d.target))}${d.reward ? ` · +${fmt(d.reward)} 💰` : ''}`, 'ok', 4500);
        this._confetti(160);
        this.save();
        break;
      case 'levelComplete':
        this._completeChapter();
        break;
      case 'deposit': T.washed += d.n || 0; break;
      case 'storyDelivery': {
        T.deliveries++;
        const who = { nickname: this.level.name };
        if (d.kind === 'truck') {
          // la primera entrega del capítulo se ve con cámara; las demás, sólo en el mundo
          const mode = this.sim.story.deliveries <= 1 ? null : 'off';
          this.director.enqueueTruck({ amount: d.n, user: who, giftName: null, pileId: d.res?.pile?.id, mode });
          ui.toast(`🚛 ¡Entrega de clientes! Llega un camión con ${fmt(d.n)} prendas al muelle`, 'info', 4500);
        } else {
          this.director.conveyorDrop(d.n, d.res);
          ui.toast(`🛤️ ¡Entrega por la cinta! ${fmt(d.n)} prendas en camino`, 'info', 4500);
        }
        if (d.left === 0) setTimeout(() => ui.toast('📦 Ya ha llegado toda la ropa del capítulo', 'ok', 4000), 1200);
        break;
      }
      case 'washerBroken':
        audio.play('error');
        ui.toast(`🔧 ¡La lavadora ${d.id + 1} se ha averiado! Mantén E sobre ella para repararla`, 'warn', 5000);
        if (this._near(d, 25)) this.shake = Math.max(this.shake || 0, 0.25);
        if (!this.profile.data.seenBreak) { this.profile.data.seenBreak = true; ui.radio('rosa', '¡Ay, esa lavadora es muy vieja! Cuando una se avería echa humo: acércate y mantén E para repararla. La Caja de herramientas y el Mantenimiento ayudan.'); }
        break;
      case 'washerRepaired':
        if (d.by === 'mechanic') ui.toast(`🤖 El robot mecánico reparó la lavadora ${d.washer.id + 1}`, 'ok');
        else { audio.play('objective'); ui.toast(`✅ Lavadora ${d.washer.id + 1} reparada`, 'ok'); }
        T.repairs++;
        break;
      case 'rushStart':
        audio.play('alarm');
        ui.rushBanner(d, this.sim);
        if (!this.profile.data.seenRush) { this.profile.data.seenRush = true; ui.radio('rosa', '¡Un encargo urgente! Lava esas prendas antes de que se acabe el tiempo y el cliente pagará el doble y pico.'); }
        break;
      case 'rushDone':
        T.rushDone++;
        audio.play('levelComplete');
        this._confetti(220);
        ui.toast(`⏱️ ¡Encargo urgente cumplido! +${fmt(d.reward)} 💰`, 'ok', 5000);
        ui.rushBanner(null);
        break;
      case 'rushFailed':
        T.rushFailed++;
        audio.play('error');
        ui.toast(`⌛ Se acabó el tiempo del encargo (${fmt(d.done)} / ${fmt(d.target)}). El cliente se fue…`, 'warn', 5000);
        ui.rushBanner(null);
        break;
      case 'pileCleared':
        if (d.base >= 3000 && this._near(d, 40)) { ui.toast('🏔️ ¡Montaña despejada!', 'ok', 2500); audio.play('objective'); }
        break;
      case 'transportUpgraded': {
        const TT = TRANSPORT[d.tier];
        ui.toast(`${TT.icon} ¡Nuevo transporte: ${TT.name}! (F para aparcarlo/cogerlo)`, 'ok', 5000);
        if (this.mode === 'play') this._confetti(160);
        break;
      }
      case 'upgrade': audio.play('buy'); break;
      case 'washerDone': if (this._near(d, 22)) audio.play('ding'); break;
      case 'washerStart': if (this._near(d, 18)) audio.play('washerStart'); break;
      default: break;
    }
  }

  _near(o, r) {
    if (!o || this.mode !== 'play') return false;
    return Math.hypot(o.x - this.player.x, o.z - this.player.z) < r;
  }

  _onWorldEvent(type) {
    if (type === 'robotSpawn') this.audio.play('robot');
  }

  buy(id) {
    const sim = this.sim;
    if (!sim.canBuy(id)) {
      this.audio.play('error');
      const u = UPGRADE_INDEX[id];
      this.ui.toast(sim.upgradeLocked(id) ? `Se desbloquea en el capítulo ${u.from + 1}` : sim.coins < sim.upgradeCost(id) ? 'No tienes monedas suficientes' : 'Mejora al máximo', 'warn');
      return false;
    }
    sim.buy(id);
    this.ui.toast(`✅ ${UPGRADE_INDEX[id].name}`, 'ok');
    this.save();
    return true;
  }

  /** Cámara en tercera persona: el trabajador (mismo uniforme que las manos) se ve completo. */
  async _thirdPerson(dt) {
    if (!this.avatar) {
      if (this._avatarLoading) return;
      this._avatarLoading = true;
      const { Worker } = await import('../world/Worker.js');
      this.avatar = new Worker();
      this.renderer.scene.add(this.avatar.root);
      return;
    }
    const p = this.player, a = this.avatar;
    if (a.root.parent !== this.renderer.scene) this.renderer.scene.add(a.root);
    a.root.visible = true;
    a.root.position.set(p.pos.x, p.pos.y, p.pos.z);
    a.root.rotation.y = p.yaw + Math.PI;
    a.setMode(this.sim.usingCarrier ? 'push' : this.sim.hands.count > 0 ? 'carry' : 'idle');
    a.update(dt, p.speedNow || 0);
    this.hands.group.visible = false;
    // cámara detrás y por encima del hombro, sin salir del edificio
    const cam = this.camera;
    const dir = new THREE.Vector3(); cam.getWorldDirection(dir);
    const dist = p.ridingVehicle ? 6 : 3.4;
    const L = this.level, hw = L.size[0] / 2 - 0.4, hd = L.size[1] / 2 - 0.4, w = this.world;
    const o = cam.position.clone(), q = new THREE.Vector3();
    let ok = 0;
    for (let i = 1; i <= 14; i++) {
      const f = i / 14;
      q.copy(o).addScaledVector(dir, -f * dist); q.y += 0.5 * f;
      if (Math.abs(q.x) > hw || Math.abs(q.z) > hd) break;
      if (q.y < w.heightAt(q.x, q.z) + 0.35) break;
      if (q.y > Math.min(w.H - 0.4, (w.headAt ? w.headAt(q.x, q.z) : w.H) - 0.15)) break;
      ok = f;
    }
    this._tpK = ok < (this._tpK ?? 0) ? ok : Math.min(ok, (this._tpK ?? 0) + dt * 2.5);
    cam.position.copy(o).addScaledVector(dir, -this._tpK * dist);
    cam.position.y += 0.5 * this._tpK;
  }

  _typing() { const t = document.activeElement?.tagName; return t === 'INPUT' || t === 'TEXTAREA' || t === 'SELECT'; }

  memInfo() {
    const m = performance.memory;
    return m ? `mem ${(m.usedJSHeapSize / 1048576).toFixed(0)} MB` : '';
  }

  // ------------------------------------------------------------ bucle
  frame() {
    this.timer.update();
    let dt = this.timer.getDelta();
    if (dt > 0.1) dt = 0.1;
    this._fpsAcc += dt; this._fpsN++;
    if (this._fpsAcc > 0.5) { this.fps = this._fpsN / this._fpsAcc; this._fpsAcc = 0; this._fpsN = 0; }
    const inp = this.input, ui = this.ui;
    const key = (c) => inp.pressed.has(c);

    // teclas globales
    if (this.mode === 'play') {
      if (ui.dialogOpen) {
        if (key('Enter') || key('Space') || key('KeyE')) ui.advanceDialog();
        if (key('Escape')) ui.skipDialog();
      } else {
        if (key('KeyB') && !this._typing()) { if (ui.modalOpen) ui.closeModal(); else this._openMenu(() => ui.showShop()); }
        if (key('Tab')) { if (ui.modalOpen) ui.closeModal(); else this._openMenu(() => ui.showStats()); }
        if (key('Escape') && ui.modalOpen && !ui.modalLocked) ui.closeModal();
      }
    }
    if (key('F3')) { this.settings.showPerf = !this.settings.showPerf; this.profile.save(); }
    if (key('F4')) this.director.skip();
    if (key('KeyV') && this.mode === 'play' && !this._typing() && !ui.modalOpen) {
      this.thirdPerson = !this.thirdPerson;
      ui.toast(this.thirdPerson ? 'Vista en tercera persona (V)' : 'Vista en primera persona (V)', 'ok', 1800);
    }

    // la historia sólo avanza mientras se juega (en pausa, menús y diálogos, el reloj se para)
    const running = this.mode === 'play' && !this.paused && !ui.modalOpen && !this._chapterClosed;
    const simDt = running ? dt : 0;
    if (simDt > 0) {
      this.sim.tick(simDt);
      this.profile.data.totals.playTime += simDt;
    }

    // jugador
    const playing = running && inp.locked;
    this.player.frozen = !playing || this.director.camBlend > 0.5;
    this.input.enabled = this.mode === 'play' && !ui.modalOpen;
    if (this.mode === 'play') {
      this.player.update(dt);
      const st = this.interaction.update(dt);
      ui.prompt(this.director.camBlend > 0.5 ? {} : st, this.sim, this.player);
      this.hands.group.visible = this.director.camBlend < 0.3;
      this.hands.update(dt, this.camera, {
        carrying: this.sim.hands.count > 0 && !this.sim.usingCarrier, pushing: this.sim.usingCarrier, work: null,
        speed: this.player.speedNow, running: this.player.running, look: { x: inp.dx, y: inp.dy },
      });
      if (this.thirdPerson) this._thirdPerson(dt);
      else if (this.avatar) this.avatar.root.visible = false;
    } else if (this.mode === 'debug' && this.debugCam) {
      // cámara libre para pruebas automáticas (window.__game.debugCam = {p:[x,y,z], t:[x,y,z]})
      this.camera.position.set(...this.debugCam.p);
      this.camera.lookAt(...this.debugCam.t);
      this.hands.group.visible = false;
    } else {
      // cámara orbital en el menú principal
      this.titleOrbit += dt * 0.05;
      const L = this.level, R = Math.max(L.size[0], L.size[1]) * 0.36;
      const w = this.world;
      let tx = 0, tz = 0, top = 0, want = 0, found = false;
      for (let k = 1; k > 0.15 && !found; k -= 0.1) {
        tx = Math.sin(this.titleOrbit) * R * k; tz = Math.cos(this.titleOrbit) * R * k;
        top = Math.min(w.H - 1.5, w.headAt ? w.headAt(tx, tz, 1) - 0.4 : w.H);
        want = Math.max(7 + R * 0.12, w.heightAt(tx, tz) + 2);
        found = want <= top;
      }
      if (!found) {
        tx = L.spawn.x; tz = L.spawn.z;
        top = Math.min(w.H - 1.5, w.headAt ? w.headAt(tx, tz, 1) - 0.4 : w.H);
        want = Math.max(w.heightAt(tx, tz) + 1.6, Math.min(top, 7 + R * 0.12));
      }
      want = Math.min(top, want);
      const tgt = new THREE.Vector3(tx, want, tz);
      if (!this._titleY || this._titleY.distanceTo(tgt) > 6) this._titleY = tgt;
      else {
        const y = this._titleY.y + (want - this._titleY.y) * Math.min(1, dt * 1.5);
        this._titleY.set(tx, Math.min(top, Math.max(y, w.heightAt(tx, tz) + 0.6)), tz);
      }
      this.camera.position.copy(this._titleY);
      this.camera.lookAt(0, 2, 0);
      this.hands.group.visible = false;
    }
    // las cinemáticas se congelan con la partida (salvo en el menú principal, de decorado)
    const cineDt = this.mode === 'play' ? simDt : dt;
    this.director.update(cineDt);
    this.director.applyCamera(this.camera, dt);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt);
      const k = this.shake * 0.12;
      this.camera.position.x += (Math.random() - 0.5) * k; this.camera.position.y += (Math.random() - 0.5) * k;
    }
    this.world.update(this.mode === 'play' ? Math.max(simDt, dt * 0.0001) : dt, this.camera, this.mode === 'play' ? this.player : null);
    this.fx.update(dt);
    ui.update(dt, this.sim, this);

    // audio posicional
    this._audioT = (this._audioT || 0) + dt;
    if (this._audioT > 0.1 && this.audio.enabled) {
      this._audioT = 0;
      const dir = new THREE.Vector3(); this.camera.getWorldDirection(dir);
      this.audio.setListener(this.camera.position, dir);
      const loops = [];
      const cp = this.camera.position;
      if (simDt > 0) {
        this.sim.washers.forEach((w, i) => {
          if (w.state !== 'running') return;
          const d2 = (w.x - cp.x) ** 2 + (w.z - cp.z) ** 2;
          if (d2 > 900) return;
          const k = w.t / w.cycle;
          loops.push({ key: 'w' + i, kind: k > 0.78 ? 'spin' : 'wash', x: w.x, z: w.z, intensity: k > 0.78 ? (k - 0.78) / 0.22 : 0, gain: 0.45, d2 });
        });
        const bn = beltNearest(this.sim.beltGeo, cp.x, cp.z);
        const bd2 = (bn.x - cp.x) ** 2 + (bn.z - cp.z) ** 2;
        if (bd2 < 1600) loops.push({ key: 'belt', kind: 'belt', x: bn.x, z: bn.z, gain: this.sim.belt.items.length ? 0.5 : 0.28, d2: 0 });
      }
      loops.sort((a, b) => a.d2 - b.d2);
      this.audio.machineLoops(loops.slice(0, 6));
    }

    // autoguardado
    this.saveT += dt;
    if (this.saveT > 10) {
      this.saveT = 0;
      this.save();
      const ach = this.profile.checkAchievements(this.sim.stats, { robotsNow: this.sim.robots.length, transport: this.sim.carrier.tier, total: this.totalWashed });
      for (const a of ach) { ui.toast(`🏅 Logro: ${a.name}`, 'ok', 5000); this.audio.play('objective'); }
      if (this._qualityChanged) { this._qualityChanged = false; ui.toast('La calidad gráfica se aplicará al recargar la página (F5)', 'warn', 5000); }
    }

    this.renderer.render();
    inp.endFrame();
  }
}
