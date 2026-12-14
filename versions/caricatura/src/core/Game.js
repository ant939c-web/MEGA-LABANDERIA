// Orquestador principal: une simulación, mundo 3D, jugador, cinemáticas,
// audio, interfaz y la integración con TikTok LIVE.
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
import { LEVELS, getLevel, beltNearest } from '../sim/levels.js';
import { UPGRADE_INDEX, TRANSPORT } from '../sim/upgrades.js';
import { EventRouter } from '../live/EventRouter.js';
import { Rankings } from '../live/Rankings.js';
import { LiveClient } from '../live/LiveClient.js';
import { inJint, jintGiftConfig, startJint } from '../live/Jint.js';
import { Profile } from './Profile.js';
import { UI } from '../ui/UI.js';
import BUNDLED_GIFTS from '../../public/config/gifts.json';

const GIFT_KEY = 'megalavanderia3d-caricatura:gifts:v1';
const fmt = (n) => Math.floor(n).toLocaleString('es-ES');
const BIG_ACTIONS = new Set(['truck_underwear', 'activate_washers', 'foam_explosion']);

export class Game {
  constructor(root) {
    this.root = root;
    this.profile = new Profile();
    this.settings = this.profile.data.settings;
    this.profile.data.totals.sessions++;
    this.mode = 'title';
    this.paused = false;
    this.fps = 60; this._fpsAcc = 0; this._fpsN = 0;
    this.sessionGifts = 0;
    this.visualBudget = 0; // limita efectos por segundo en avalanchas de regalos
    this.pendingActions = [];
    this.rankings = new Rankings(this.profile.data.rankings);
    this.robotOwners = new Map(); // nombre del robot → usuario (para la clasificación de ayudantes)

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

    // configuración inmediata (incluida en el build); luego se intenta leer config/gifts.json editable
    this.defaultGiftConfig = structuredClone(BUNDLED_GIFTS);
    this.jint = inJint(); // abierto desde jint.live: el directo llega por su SDK, no por nuestro puente
    this.giftConfig = this.jint ? jintGiftConfig(structuredClone(BUNDLED_GIFTS)) : this._loadGiftConfigLocal() || structuredClone(BUNDLED_GIFTS);
    if (this.jint) document.body.classList.add('jint');
    this.router = new EventRouter(this.giftConfig, {
      onAction: (a) => this.pendingActions.push(a),
      onEvent: (ev) => this._onLiveEvent(ev),
    });
    this.ui = new UI(uiRoot, this);
    this.director = new Director({ renderer: this.renderer, world: null, fx: this.fx, audio: this.audio, ui: this.ui, settings: this.settings });
    this.live = new LiveClient({
      url: this.settings.wsUrl,
      onEvent: (e) => this.router.ingest(e),
      onStatus: (st) => this._onLiveStatus(st),
    });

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
    this.loadLevel(Math.min(this.profile.data.lastLevel || 0, LEVELS.length - 1));
    if (this.jint) {
      this.ui.setLive({ socket: 'jint', tiktok: false, username: '' });
      startJint(this); // en www.jint.live el SDK ya está cargado y avisa del estado al momento
    } else {
      this._fetchGiftConfig();
      if (this.settings.autoConnect) this.connectLive(false);
    }

    this.timer = new THREE.Timer();
    this.timer.connect?.(document);
    this.saveT = 0;
    this._tick = () => this.frame();
    this.renderer.renderer.setAnimationLoop(this._tick);
    window.__game = this; // útil para depurar desde la consola
    if (this.jint) {
      // como el resto de juegos de JINT.live, entra directo a la partida (basta un clic para tomar el control)
      addEventListener('pointerdown', () => this.audio.init(), { once: true });
      // dentro de JINT no se guarda nada entre sesiones: sin esto «Cómo jugar» saldría en cada directo (sigue en Esc)
      this.profile.data.seenHelp = true;
      this.startLevel(this.profile.data.lastLevel || 0);
    }
  }

  // ------------------------------------------------------------ niveles
  loadLevel(index) {
    const level = getLevel(index);
    this.renderer.holdAdapt(6); // la carga y la compilación de materiales no cuentan como «equipo lento»
    this.renderer.refreshShadows();
    if (this.world) {
      this.save();
      this.director.clear();
      this.world.dispose();
      this.fx.clear();
      this.unsub?.();
      this.audio.machineLoops([]);
    }
    this.level = level;
    const saved = this.profile.levelData(level.index).state;
    let sim;
    try { sim = new LaundrySim(level, saved); }
    catch (e) { console.warn('Partida guardada dañada, se reinicia el nivel', e); sim = new LaundrySim(level, null); }
    this.sim = sim;
    this.world = new World({ renderer: this.renderer, level, sim, quality: this.renderer.q, fx: this.fx, rankings: this.rankings });
    this.world.onEvent = (t, d) => this._onWorldEvent(t, d);
    this.director.setWorld(this.world);
    if (!this.player) this.player = new Player(this.camera, this.input, this.world, sim, this.audio);
    else { this.player.world = this.world; this.player.sim = sim; }
    this.player.spawn(level);
    if (!this.interaction) this.interaction = new Interaction({ sim, world: this.world, player: this.player, hands: this.hands, audio: this.audio, ui: this.ui, fx: this.fx, input: this.input, camera: this.camera });
    else this.interaction.setWorld(this.world, sim);
    this.unsub = sim.on((t, d) => this._onSim(t, d));
    this.ui.setLevel(level);
    this.profile.data.lastLevel = level.index;
    this.titleOrbit = 0; this._titleY = null;
    this.applySettings();
  }

  startLevel(index) {
    this.audio.init();
    if (!this.level || index !== this.level.index) this.loadLevel(index);
    this.mode = 'play';
    this.ui.hideTitle();
    this.ui.toast(`${this.level.name} · ${fmt(this.sim.pending)} prendas pendientes`, 'ok', 3500);
    if (!this.profile.data.seenHelp) { this.profile.data.seenHelp = true; this.ui.showHelp(); return; }
    this.resume();
  }

  restartLevel() {
    const i = this.level.index;
    const d = this.profile.levelData(i);
    d.state = null;
    this.world.dispose(); this.world = null;
    this.director.clear();
    this.unsub?.();
    this.loadLevel(i);
    this.mode = 'play';
    this.resume();
  }

  // ------------------------------------------------------------ escena de referencia
  /** Abre el plató de dirección artística (estándar visual de los 10 niveles). */
  async openReference() {
    if (this.mode === 'ref') return;
    this.save();
    this._suppressPause = true;
    this.input.unlock();
    const { ReferenceScene } = await import('../world/ReferenceScene.js');
    this.ui.hideAll();
    this.world.group.visible = false;
    this.mode = 'ref';
    this.ref = new ReferenceScene({ renderer: this.renderer, fx: this.fx, quality: this.renderer.q, onExit: () => this.closeReference() });
  }

  closeReference() {
    if (this.mode !== 'ref') return;
    this.ref?.dispose(); this.ref = null;
    this.fx.clear();
    this.world.group.visible = true;
    this.world.applyAtmosphere();
    this.mode = 'title';
    this.ui.showTitle();
  }

  toTitle() {
    this.save();
    this.mode = 'title';
    this._suppressPause = true;
    this.input.unlock();
    this.ui.showTitle();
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
    if (s.quality !== this.renderer.qualityName && save) {
      this._qualityChanged = true;
    }
    if (save) this.profile.save();
  }

  resetProfile() {
    this.profile.reset();
    this.settings = this.profile.data.settings;
    this.rankings.reset();
    this.director.settings = this.settings;
    this.ui.closeModal();
    this.world?.dispose(); this.world = null; this.unsub?.();
    this.loadLevel(0);
    this.toTitle();
    this.ui.toast('Progreso borrado', 'warn');
  }

  // ------------------------------------------------------------ guardado
  save() {
    if (!this.sim) return;
    const d = this.profile.levelData(this.level.index);
    d.state = this.sim.toJSON();
    d.objectives = this.sim.objectivesDone;
    d.bestWashed = Math.max(d.bestWashed || 0, this.sim.washed);
    this.profile.data.rankings = this.rankings.toJSON();
    this.profile.save();
  }

  // ------------------------------------------------------------ regalos
  _loadGiftConfigLocal() {
    try { const t = localStorage.getItem(GIFT_KEY); return t ? JSON.parse(t) : null; } catch { return null; }
  }

  async _fetchGiftConfig() {
    try {
      const r = await fetch('config/gifts.json', { cache: 'no-cache' });
      const def = await r.json();
      this.defaultGiftConfig = def;
      if (!def || !Array.isArray(def.gifts)) throw new Error('formato no válido');
      this.defaultGiftConfig = def;
      if (!this._loadGiftConfigLocal()) { this.giftConfig = structuredClone(def); this.router.setConfig(this.giftConfig); }
    } catch (e) {
      console.info('Usando el mapa de regalos incluido (config/gifts.json no disponible):', e.message);
    }
  }

  saveGiftConfig(cfg) {
    if (this.jint) cfg = { ...cfg, gifts: this.giftConfig.gifts }; // en JINT los regalos los elige el streamer en jint.live
    this.giftConfig = cfg;
    this.router.setConfig(cfg);
    try { localStorage.setItem(GIFT_KEY, JSON.stringify(cfg)); } catch { /* sin almacenamiento */ }
  }

  async resetGiftConfig() {
    try { localStorage.removeItem(GIFT_KEY); } catch { /* */ }
    if (!this.defaultGiftConfig) await this._fetchGiftConfig();
    this.giftConfig = structuredClone(this.defaultGiftConfig || { gifts: [] });
    this.router.setConfig(this.giftConfig);
  }

  connectLive(force) {
    if (this.jint) return;
    const s = this.settings;
    if (this.live.url !== s.wsUrl || force) { this.live.disconnect(); }
    this.live.url = s.wsUrl;
    if (!this.live.wanted) this.live.connect(s.wsUrl);
    if (force && s.tiktokUser) {
      const tryConnect = (n = 0) => {
        if (this.live.connectTikTok(s.tiktokUser)) return;
        if (n < 20) setTimeout(() => tryConnect(n + 1), 500);
        else this.ui.toast('No se encuentra el puente. ¿Está ejecutándose "npm run bridge"?', 'warn', 5000);
      };
      tryConnect();
    }
  }

  _onLiveStatus(st) {
    this.ui.setLive(st);
    // al conectarse el puente, si hay usuario configurado y el puente no está ya en un directo
    if (st.socket === 'open' && !st.tiktok && this.settings.tiktokUser && !this._askedUser) {
      this._askedUser = true;
      this.live.connectTikTok(this.settings.tiktokUser);
    }
    if (st.socket !== 'open') this._askedUser = false;
    if (st.tiktok && !this._wasLive) this.ui.toast(`🔴 Conectado al LIVE de @${st.username}`, 'ok', 4000);
    if (!st.tiktok && this._wasLive) this.ui.toast('Se perdió la conexión con TikTok LIVE', 'warn', 4000);
    this._wasLive = st.tiktok;
  }

  /** Evento simulado (panel F2): mismo camino que los reales. */
  simulate(e) {
    this.audio.init();
    const ev = { ...e, id: e.id || `sim-${Date.now()}-${Math.random().toString(36).slice(2)}`, timestamp: Date.now() };
    return this.router.ingest(ev);
  }

  stressTest(n = 1000) {
    const t0 = performance.now();
    const before = this.sim.introduced;
    const gifts = [['Rose', 1], ['TikTok', 1], ['GG', 1], ['Ice Cream Cone', 1], ['Finger Heart', 5], ['Doughnut', 30], ['Sunglasses', 199], ['Corgi', 299], ['Galaxy', 1000], ['Desconocido', 10]];
    let ok = 0, dup = 0;
    for (let i = 0; i < n; i++) {
      const [name, dia] = gifts[i % gifts.length];
      const id = `stress-${t0}-${i % Math.floor(n * 0.9)}`; // ~10% duplicados a propósito
      const r = this.router.ingest({ id, type: i % 13 === 0 ? 'like' : 'gift', user: { uniqueId: 'fan' + (i % 97), nickname: 'Fan ' + (i % 97) }, gift: { id: name, name, diamonds: dia }, count: 1 + (i % 3) });
      if (r.ok) ok++; else if (r.reason === 'duplicate') dup++;
    }
    const ms = performance.now() - t0;
    setTimeout(() => {
      const audit = this.sim.audit();
      this.ui.toast(`Estrés: ${ok} eventos, ${dup} duplicados descartados en ${ms.toFixed(0)} ms · +${fmt(this.sim.introduced - before)} prendas · contabilidad ${audit.ok ? 'EXACTA ✅' : 'ERROR ❌'}`, audit.ok ? 'ok' : 'warn', 6000);
    }, 50);
  }

  _onLiveEvent(ev) {
    const p = this.profile.data;
    if (ev.type === 'gift') {
      p.totals.gifts += ev.count; p.totals.diamonds += ev.gift.diamonds * ev.count;
      this.sessionGifts += ev.count;
      p.records.mostGiftsSession = Math.max(p.records.mostGiftsSession, this.sessionGifts);
      this.profile.creditGifter(ev.user, ev.gift.diamonds * ev.count, ev.count);
    } else if (ev.type === 'like') p.totals.likes += ev.count;
    else if (ev.type === 'follow') p.totals.follows++;
    // feed: los eventos sin acción también se muestran (follows, shares)
    if (ev.type !== 'gift' && ev.type !== 'like' && ev.type !== 'chat') this._feedQueue = (this._feedQueue || 0) + 1;
    this._lastEv = ev;
  }

  /** Aplica las acciones pendientes (con límite por segundo para avalanchas). */
  _drainActions(dt) {
    const limit = this.giftConfig?.limits?.maxActionsPerSecond || 400;
    this._actAcc = Math.min(limit, (this._actAcc || 0) + limit * dt);
    while (this.pendingActions.length && this._actAcc >= 1) {
      this._actAcc--;
      const a = this.pendingActions.shift();
      try { this.applyAction(a); } catch (e) { console.error('Error aplicando acción', a, e); }
    }
  }

  /** Suma a una clasificación y lanza las animaciones de subida / nuevo líder. */
  credit(board, user, amount) {
    if (!user?.uniqueId || !(amount > 0)) return null;
    const res = this.rankings.credit(board, user, amount);
    if (!res) return null;
    this.world?.ranking.notify(res);
    this.ui.rankingChanged(res);
    if (res.newLeader) {
      this.audio.play('leader');
      this._confetti(260);
      this.ui.leaderCelebration(res);
    } else if (res.climbed && res.after <= 3) this.audio.play('rankUp');
    return res;
  }

  applyAction(a) {
    const sim = this.sim, ui = this.ui, d = this.director;
    const name = a.user?.nickname || 'Alguien';
    this.visualBudget = Math.max(0, this.visualBudget);
    const fxOk = this.visualBudget < 12; // pocas acciones recientes: efectos completos
    this.visualBudget += 1;
    let label = a.label;
    switch (a.type) {
      case 'wash': {
        const r = sim.washInstant(a.amount, name);
        if (fxOk && r.n > 0) d.magicWash(r.parts);
        this.credit('helped', a.user, r.n);
        label = r.n < a.amount && sim.pending === 0 ? `Lava ${fmt(r.n)} (¡no queda ropa sucia!)` : `Ayuda a lavar ${fmt(r.n)} prendas`;
        break;
      }
      case 'add_clothes': {
        // montañas nuevas por toda la lavandería (o crecen las existentes)
        // la ropa cae DONDE SEA: buena parte regada por el suelo (tapa el piso que
        // se ve) y el resto sobre montañas (nuevas o existentes)
        const show = fxOk || (this.visualBudget < 40 && this.settings.cinematics !== 'off');
        const floorN = Math.round(a.amount * 0.6);
        const rf = sim.addClothes(floorN, { scatter: true, owner: name });
        if (show && rf.drops) d.floorRain(rf.drops);
        const rest = a.amount - (rf.drops ? rf.n : 0);
        let rp = { n: 0 };
        if (rest > 0) {
          const newPile = sim.piles.filter((p) => p.count > 0 && p.role === 'gift').length < 18 && Math.random() < 0.5;
          rp = sim.addClothes(rest, { newPile, owner: name });
          if (show) d.clothesRain(rp.n, rp.pile);
        }
        this.credit('sent', a.user, (rf.drops ? rf.n : 0) + rp.n);
        label = `¡Llueven ${fmt(a.amount)} prendas por toda la lavandería!`;
        break;
      }
      case 'conveyor_drop': {
        const r = sim.addToBelt(a.amount, name);
        if (fxOk) d.conveyorDrop(a.amount, r);
        else if (r.spill && r.spillPile) d.clothesRain(r.spill, r.spillPile);
        this.credit('sent', a.user, r.onBelt + r.spill);
        label = r.spill ? `+${fmt(a.amount)} a la cinta (¡se desborda ${fmt(r.spill)}!)` : `+${fmt(a.amount)} prendas a la cinta`;
        break;
      }
      case 'truck_underwear': {
        // el contador se actualiza al instante; el camión llega después y descarga en la montaña del muelle
        const r = sim.addClothes(a.amount, { truck: true, kind: 'boxers', owner: name });
        d.enqueueTruck({ amount: r.n, user: a.user, giftName: a.gift?.name, pileId: r.pile?.id });
        this.credit('sent', a.user, r.n);
        const p = this.profile.data;
        p.totals.trucks++; p.totals.truckClothes += a.amount;
        if (a.amount > p.records.biggestTruck) { p.records.biggestTruck = a.amount; p.records.biggestTruckBy = name; }
        label = `Camión de calzoncillos: +${fmt(a.amount)}`;
        break;
      }
      case 'foam_explosion': {
        const res = sim.foamExplosion(a.amount || 5000, name, null, Math.min(60, a.seconds || 30), 3.2);
        if (!res) { label = 'Explosión de espuma (no hay lavadoras)'; break; }
        d.foamSequence(res, a.user);
        this.credit('sent', a.user, res.n);
        label = `¡EXPLOSIÓN DE ESPUMA! +${fmt(res.n)} prendas empapadas`;
        break;
      }
      case 'activate_washers': {
        const n = sim.finishCycles();
        this.credit('helped', a.user, n);
        label = n ? `¡Termina al instante ${fmt(n)} prendas en lavado!` : 'Lavadoras turbo';
        break;
      }
      case 'boost_washers': {
        sim.boostWashers(a.multiplier || 2, a.seconds || 60);
        let inUse = 0; for (const w of sim.washers) if (w.state !== 'idle') inUse += w.load;
        this.credit('helped', a.user, Math.ceil(inUse / 2));
        label = `Lavadoras x${a.multiplier || 2} durante ${Math.round(a.seconds || 60)} s`;
        break;
      }
      case 'spawn_robot': {
        const r = sim.spawnRobots(a.count || 1, a.seconds || 60, name);
        if (r.length && a.user) this.robotOwners.set(name, a.user);
        label = r.length ? `${r.length} robot${r.length > 1 ? 's' : ''} de ${name} (${Math.round(a.seconds || 60)} s)` : 'Robots al máximo';
        break;
      }
      case 'coins': sim.coins += a.amount; label = `+${fmt(a.amount)} monedas`; break;
      case 'celebrate': this._confetti(200); break;
      default: return;
    }
    a.label = label;
    // interfaz y efectos
    if (a.eventType !== 'like' || fxOk) ui.feed({ type: a.eventType, user: a.user, gift: a.gift, count: a.giftCount, comment: '' }, a);
    const big = BIG_ACTIONS.has(a.type) || (a.amount || 0) >= 25000;
    if (fxOk) {
      if (big && a.type !== 'truck_underwear' && a.type !== 'foam_explosion') { ui.giftAlert(a); this.audio.play('bigGift'); this._confetti(220); }
      else if (a.type !== 'truck_underwear' && a.type !== 'foam_explosion') { this.audio.play('gift'); if (a.eventType === 'gift' && this.visualBudget < 4) ui.giftAlert(a); }
    }
  }

  _confetti(n) {
    const c = this.camera.position, f = this.player.forward(new THREE.Vector3());
    this.fx.confetti.burst(c.x + f.x * 4, c.y + 2.5, c.z + f.z * 4, n, 7);
  }

  // ------------------------------------------------------------ eventos sim
  _onSim(type, d) {
    const ui = this.ui, audio = this.audio;
    switch (type) {
      case 'pick': {
        // un robot recoge de una montaña: se le abre un hueco por su lado (lo del jugador lo hace Interaction)
        if (!d.pile || !this.world) break;
        const r = d.to?.t === 'robot' ? this.sim.robots.find((x) => x.id === d.to.i) : null;
        if (r) this.world.piles.dig(d.pile, { x: r.x, z: r.z }, d.n);
        break;
      }
      case 'objective':
        audio.play('objective');
        ui.toast(`🎯 Objetivo cumplido: ${d.text.replace('{t}', fmt(d.target))} · +${fmt(d.reward)} 💰`, 'ok', 4500);
        this._confetti(160);
        this.save();
        break;
      case 'nextUnlocked': {
        const p = this.profile.data;
        if (d.level < LEVELS.length && p.unlocked < d.level) {
          p.unlocked = d.level;
          ui.toast(`🔓 ¡Desbloqueado el nivel ${d.level + 1}: ${LEVELS[d.level].name}!`, 'ok', 6000);
          audio.play('levelComplete');
        }
        this.save();
        break;
      }
      case 'levelComplete': {
        const ld = this.profile.levelData(this.level.index);
        ld.cleared = true;
        ld.bestTime = ld.bestTime ? Math.min(ld.bestTime, d.time) : d.time;
        const p = this.profile.data;
        if (this.level.index + 1 < LEVELS.length) p.unlocked = Math.max(p.unlocked, this.level.index + 1);
        audio.play('levelComplete');
        this.fx.confetti.rain(0, 0, this.world.W * 0.8, this.world.D * 0.8, this.world.H - 1, 900);
        this.save();
        if (this.mode === 'play') this._openMenu(() => ui.showLevelComplete(this.level, this.sim, true));
        break;
      }
      case 'deposit': {
        this.profile.data.totals.washed += d.n || 0;
        if (d.from?.t === 'robot') {
          const r = this.sim.robots.find((q) => q.id === d.from.i);
          const u = r?.owner && this.robotOwners.get(r.owner);
          if (u) this.credit('helped', u, d.n);
        }
        break;
      }
      case 'washInstant':
        this.profile.data.totals.washed += d.n || 0;
        break;
      case 'pileCleared':
        if (d.base >= 5000 && this._near(d, 40)) { ui.toast('🏔️ ¡Montaña despejada!', 'ok', 2500); audio.play('objective'); }
        break;
      case 'transportUpgraded': {
        const T = TRANSPORT[d.tier];
        ui.toast(`${T.icon} ¡Nuevo transporte: ${T.name}! (F para aparcarlo/cogerlo)`, 'ok', 5000);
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

  _onWorldEvent(type, d) {
    if (type === 'robotSpawn') this.audio.play('robot');
    if (type === 'foamBurst') { this.director.onFoamBurst(d.model, d.washer); this.shake = Math.max(this.shake || 0, this._near(d.washer, 30) ? 0.5 : 0.15); }
  }

  buy(id) {
    const sim = this.sim;
    if (!sim.canBuy(id)) { this.audio.play('error'); this.ui.toast(sim.coins < sim.upgradeCost(id) ? 'No tienes monedas suficientes' : 'Mejora al máximo', 'warn'); return false; }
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
    // se recorre el brazo de la cámara desde la cabeza: se detiene antes de meterse
    // en una montaña, salir del edificio o tocar el techo / una lámpara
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
    // se acerca al instante si algo estorba; se aleja con suavidad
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
    const key = (c) => inp.pressed.has(c); // teclas globales: funcionan también en menús
    this.visualBudget = Math.max(0, this.visualBudget - dt * 6);

    // teclas globales
    if (this.mode === 'play') {
      if (key('KeyB') && !this._typing()) { if (ui.modalOpen) ui.closeModal(); else this._openMenu(() => ui.showShop()); }
      if (key('Tab')) { if (ui.modalOpen) ui.closeModal(); else this._openMenu(() => ui.showStats()); }
      if (key('Escape') && ui.modalOpen) ui.closeModal();
    }
    if (key('F2')) { this.audio.init(); ui.toggleSim(); if (this.mode === 'play' && !ui.el.sim.classList.contains('hidden')) { this._suppressPause = true; inp.unlock(); } }
    if (key('F3')) { this.settings.showPerf = !this.settings.showPerf; this.profile.save(); }
    if (key('F4')) this.director.skip();
    if (key('KeyV') && this.mode === 'play' && !this._typing()) {
      this.thirdPerson = !this.thirdPerson;
      ui.toast(this.thirdPerson ? 'Vista en tercera persona (V)' : 'Vista en primera persona (V)', 'ok', 1800);
    }

    // simulación (sigue funcionando en pausa y en el título: los seguidores pueden ayudar siempre)
    this._drainActions(dt);
    this.sim.tick(dt);
    if (this.mode === 'play') this.profile.data.totals.playTime += dt;

    // jugador
    const playing = this.mode === 'play' && !ui.modalOpen && inp.locked;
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
    } else if (this.mode === 'ref') {
      this.hands.group.visible = false;
      if (this.avatar) this.avatar.root.visible = false;
      this.ref.update(dt, this.camera);
    } else if (this.mode === 'debug' && this.debugCam) {
      // cámara libre para pruebas automáticas (window.__game.debugCam = {p:[x,y,z], t:[x,y,z]})
      this.camera.position.set(...this.debugCam.p);
      this.camera.lookAt(...this.debugCam.t);
      this.hands.group.visible = false;
    } else {
      // cámara orbital en el menú principal
      this.titleOrbit += dt * 0.05;
      const L = this.level, R = Math.max(L.size[0], L.size[1]) * 0.36;
      // la órbita se cierra si una montaña tapa el camino (nunca entra en ella)
      const w = this.world;
      let tx = 0, tz = 0, top = 0, want = 0, found = false;
      for (let k = 1; k > 0.15 && !found; k -= 0.1) {
        tx = Math.sin(this.titleOrbit) * R * k; tz = Math.cos(this.titleOrbit) * R * k;
        top = Math.min(w.H - 1.5, w.headAt ? w.headAt(tx, tz, 1) - 0.4 : w.H);
        want = Math.max(7 + R * 0.12, w.heightAt(tx, tz) + 2);
        found = want <= top;
      }
      if (!found) { // todo cubierto de montañas: desde la zona de aparición (siempre despejada)
        tx = L.spawn.x; tz = L.spawn.z;
        top = Math.min(w.H - 1.5, w.headAt ? w.headAt(tx, tz, 1) - 0.4 : w.H);
        want = Math.max(w.heightAt(tx, tz) + 1.6, Math.min(top, 7 + R * 0.12));
      }
      want = Math.min(top, want);
      const tgt = new THREE.Vector3(tx, want, tz);
      if (!this._titleY || this._titleY.distanceTo(tgt) > 6) this._titleY = tgt; // corte limpio
      else {
        // x/z siguen la órbita; la altura se suaviza pero nunca entra en la ropa ni en el techo
        const y = this._titleY.y + (want - this._titleY.y) * Math.min(1, dt * 1.5);
        this._titleY.set(tx, Math.min(top, Math.max(y, w.heightAt(tx, tz) + 0.6)), tz);
      }
      this.camera.position.copy(this._titleY);
      this.camera.lookAt(0, 2, 0);
      this.hands.group.visible = false;
    }
    this.director.update(dt);
    this.director.applyCamera(this.camera, dt);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt);
      const k = this.shake * 0.12;
      this.camera.position.x += (Math.random() - 0.5) * k; this.camera.position.y += (Math.random() - 0.5) * k;
    }
    if (this.mode !== 'ref') this.world.update(dt, this.camera, this.mode === 'play' ? this.player : null);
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
      this.sim.washers.forEach((w, i) => {
        if (w.state !== 'running') return;
        const d2 = (w.x - cp.x) ** 2 + (w.z - cp.z) ** 2;
        if (d2 > 900) return;
        const k = w.t / w.cycle;
        loops.push({ key: 'w' + i, kind: k > 0.78 ? 'spin' : 'wash', x: w.x, z: w.z, intensity: k > 0.78 ? (k - 0.78) / 0.22 : 0, gain: 0.45, d2 });
      });
      // cinta transportadora: zumbido industrial en el tramo más cercano
      const bn = beltNearest(this.sim.beltGeo, cp.x, cp.z);
      const bd2 = (bn.x - cp.x) ** 2 + (bn.z - cp.z) ** 2;
      if (bd2 < 1600) loops.push({ key: 'belt', kind: 'belt', x: bn.x, z: bn.z, gain: this.sim.belt.items.length ? 0.5 : 0.28, d2: 0 });
      loops.sort((a, b) => a.d2 - b.d2);
      this.audio.machineLoops(loops.slice(0, 6));
    }

    // autoguardado
    this.saveT += dt;
    if (this.saveT > 10) {
      this.saveT = 0;
      this.save();
      const ach = this.profile.checkAchievements(this.sim.stats, { robotsNow: this.sim.robots.length, transport: this.sim.carrier.tier });
      for (const a of ach) { ui.toast(`🏅 Logro: ${a.name}`, 'ok', 5000); this.audio.play('objective'); }
      if (this._qualityChanged) { this._qualityChanged = false; ui.toast('La calidad gráfica se aplicará al recargar la página (F5)', 'warn', 5000); }
    }

    this.renderer.adapt(dt);
    this.renderer.render();
    inp.endFrame();
  }
}
