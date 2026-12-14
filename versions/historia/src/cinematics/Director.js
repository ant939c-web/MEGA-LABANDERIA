// Director de cinemáticas: cola de eventos espectaculares (camiones de
// calzoncillos, lluvias de ropa, lavados mágicos) sin solaparse.
import * as THREE from 'three';
import { TruckModel } from './Truck.js';
import { GARMENT_INDEX } from '../sim/garments.js';

const MAX_DROP_TASKS = 24;      // lluvias de ropa simultáneas como máximo
const MAX_SPAWN_PER_FRAME = 45;  // prendas en vuelo nuevas por fotograma como máximo
import { garmentColor } from '../render/GarmentField.js';

const PI = Math.PI;
const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const lerp = (a, b, t) => a + (b - a) * t;

export class Director {
  constructor({ renderer, world, fx, audio, ui, settings }) {
    this.r = renderer; this.world = world; this.fx = fx; this.audio = audio; this.ui = ui; this.settings = settings;
    this.queue = [];
    this.active = null;
    this.camActive = false;
    this.camBlend = 0;
    this.camPos = new THREE.Vector3();
    this.camLook = new THREE.Vector3();
    this.tmpV = new THREE.Vector3();
    this.tmpV2 = new THREE.Vector3();
    this.truck = null;
    this.maxQueue = 12;
    this.trucksShown = 0;
  }

  setWorld(world) {
    this.clear();
    this.world = world;
  }

  clear() {
    if (this.truck) { this.world?.group.remove(this.truck.root); this.truck.dispose(); this.truck = null; }
    this.queue = []; this.active = null; this.camActive = false; this.camBlend = 0; this.dropTasks = [];
    if (this.world) { this.world.setAlarm(false); this.world.setDoor(false); this.world.piles.offsets.clear(); }
    this.ui?.hideCinematic?.();
  }

  get busy() { return !!this.active; }
  get pendingTrucks() { return this.queue.filter((q) => q.type === 'truck').length + (this.active?.type === 'truck' ? 1 : 0); }

  // ---- desfase visual: prendas ya contadas que aún "vienen de camino" ----
  _hide(pileId, n) { if (pileId == null || n <= 0) return; const o = this.world.piles.offsets; o.set(pileId, (o.get(pileId) || 0) + n); }
  _reveal(pileId, n) {
    const o = this.world.piles.offsets;
    if (pileId == null || !o.has(pileId)) return;
    const v = o.get(pileId) - n;
    if (v > 0) o.set(pileId, v); else o.delete(pileId);
  }
  _pile(id) { return this.world.sim.pile(id); }

  /** Encola un camión que descarga en el montón `pileId` (montaña del muelle). */
  enqueueTruck({ amount, user, giftName, pileId, mode = null }) {
    this._hide(pileId, amount);
    const pending = this.queue.filter((q) => q.type === 'truck' && q.pileId === pileId);
    if (pending.length >= this.maxQueue) {
      const last = pending[pending.length - 1];
      last.amount += amount;
      if (!last.users.includes(user.nickname)) last.users.push(user.nickname);
      last.combo++;
      return;
    }
    this.queue.push({ type: 'truck', amount, users: [user.nickname], user, giftName, combo: 1, pileId, mode });
  }

  /** Lluvia de ropa desde el techo sobre un montón (nuevo o existente). */
  clothesRain(amount, pile, { boxers = false } = {}) {
    const w = this.world;
    if (!pile) return;
    this._hide(pile.id, amount);
    const R = Math.max(1.5, w.sim.pileRadius({ ...pile, count: pile.count }) || pile.R);
    const n = Math.min(160, 24 + Math.floor(Math.log10(amount + 1) * 30));
    this._dropTask({
      total: amount, n, dur: 2.4, pileId: pile.id,
      origin: () => this.tmpV.set(pile.x + (Math.random() - 0.5) * R * 1.2, w.H - 0.8, pile.z + (Math.random() - 0.5) * R * 1.2),
      vel: () => [(Math.random() - 0.5) * 2, -1, (Math.random() - 0.5) * 2],
      type: boxers ? GARMENT_INDEX.boxers : null,
    });
    this.fx.dust.emit({ x: pile.x, y: w.H - 1, z: pile.z, count: 30, spread: [R, 0.4, R], vel: [0, -1, 0], velSpread: 0.8, life: 2.5, size: 0.5, sizeEnd: 1.6, alpha: 0.2, color: '#d9cbb0' });
    this.audio?.play('whoosh');
  }

  /** Lluvia de ropa repartida por el suelo: cae en muchos puntos a la vez. */
  floorRain(drops) {
    const w = this.world;
    if (!drops || !drops.length) return;
    const n = Math.min(220, 30 + drops.length * 5);
    w.floorCover?.delayReveal(2.2);
    this._dropTask({
      total: 0, n, dur: 2.2, pileId: null,
      origin: () => { const q = drops[Math.floor(Math.random() * drops.length)]; return this.tmpV.set(q.x + (Math.random() - 0.5) * 3, w.H - 0.6 - Math.random() * 1.5, q.z + (Math.random() - 0.5) * 3); },
      vel: () => [(Math.random() - 0.5) * 1.5, -1.5, (Math.random() - 0.5) * 1.5],
      type: null, life: 6,
    });
    for (let i = 0; i < Math.min(6, drops.length); i++) {
      const q = drops[i];
      this.fx.dust.emit({ x: q.x, y: w.H - 1, z: q.z, count: 8, spread: [2, 0.3, 2], vel: [0, -1, 0], velSpread: 0.6, life: 2, size: 0.4, sizeEnd: 1.2, alpha: 0.18, color: '#d9cbb0' });
    }
    this.audio?.play('whoosh');
  }

  /** Regalo a la cinta: las prendas caen por la tolva gigante. */
  conveyorDrop(amount, res) {
    const w = this.world, cv = w.conveyor;
    const top = cv.chuteWorld(new THREE.Vector3());
    const n = Math.min(90, 14 + Math.floor(Math.log10(amount + 1) * 18));
    this._dropTask({
      total: 0, n, dur: 1.8, pileId: null,
      origin: () => this.tmpV.set(top.x + (Math.random() - 0.5) * 3, top.y + 3 + Math.random() * 2, top.z + (Math.random() - 0.5) * 3),
      vel: () => [(Math.random() - 0.5) * 0.6, -3, (Math.random() - 0.5) * 0.6],
      type: null, life: 1.6,
    });
    if (res?.spill && res.spillPile) this.clothesRain(res.spill, res.spillPile);
    this.fx.steam.emit({ x: top.x, y: top.y, z: top.z, count: 20, spread: [2, 0.3, 2], vel: [0, 1, 0], velSpread: 1, life: 1.2, size: 0.6, sizeEnd: 1.8, alpha: 0.25 });
    this.audio?.play('conveyorDrop');
  }

  /** Lavado mágico: prendas salen volando de las montañas hacia las lavadoras. */
  magicWash(parts) {
    const w = this.world;
    const targets = w.washers.filter((m) => m.root.visible).map((m) => m.mouth(new THREE.Vector3()));
    if (!targets.length || !parts?.length) return;
    const total = parts.reduce((a, p) => a + p.n, 0);
    const n = Math.min(150, 18 + Math.floor(Math.log10(total + 1) * 26));
    let i = 0;
    for (const part of parts) {
      const k = Math.max(1, Math.round(n * part.n / total));
      for (let j = 0; j < k && i < n; j++, i++) {
        const delay = i * 16;
        setTimeout(() => {
          if (this.world !== w) return;
          const s = part.pile ? w.piles.surfacePoint(part.pile, new THREE.Vector3()) : new THREE.Vector3(part.x + (Math.random() - 0.5) * 2, 0.1, part.z + (Math.random() - 0.5) * 2);
          const b = w.physics.spawn({ type: Math.floor(Math.random() * 11), x: s.x, y: s.y + 0.2, z: s.z, vx: 0, vy: 7, vz: 0, target: targets[(i + j) % targets.length], swirl: 7, homing: 1, life: 6, kind: 'dirty' });
          if (b) b.tag = 'magic';
        }, delay);
      }
      const top = part.pile ? w.piles.topPoint(part.pile, new THREE.Vector3()) : new THREE.Vector3(part.x, 0, part.z);
      const sr = part.pile ? part.pile.R * 0.4 : 1;
      this.fx.spark.emit({ x: top.x, y: top.y + 1, z: top.z, count: part.pile ? 80 : 20, spread: [sr, 1, sr], vel: [0, 4, 0], velSpread: 3, life: 1.8, size: 0.3, sizeEnd: 0.02, palette: ['#7cf7ff', '#ffffff', '#b46bff', '#ffd23f'], gravity: -0.5 });
    }
    this.audio?.play('magic');
  }

  /**
   * Explosión de espuma: alarma + aviso, la lavadora vibra, la puerta revienta,
   * la espuma sale disparada y cubre el suelo. No toma la cámara.
   */
  foamSequence(res, user) {
    const w = this.world;
    const m = w.washers[res.washer.id];
    if (res.pile) this._hide(res.pile.id, res.n);
    this.foams = this.foams || [];
    this.foams.push({ res, user, model: m, t: 0, burst: false, world: w });
    this.audio?.play('foamAlarm');
    this.ui?.foamWarning?.({ user, washer: res.washer.id + 1, amount: res.n });
  }

  /** La lavadora acaba de reventar (lo avisa el modelo). */
  onFoamBurst(model, washer) {
    const f = (this.foams || []).find((q) => q.res.washer.id === washer.id && !q.burst);
    const w = this.world;
    const mouth = model.mouth(new THREE.Vector3());
    const fr = model.front;
    this.fx.foam.emit({ x: mouth.x, y: mouth.y, z: mouth.z, count: 260, spread: [0.6, 0.6, 0.6], vel: [fr.x * 7, 3, fr.z * 7], velSpread: 4, life: 3.5, size: 0.35, sizeEnd: 0.9, alpha: 0.95, drag: 1.2, gravity: 2.5 });
    this.fx.confetti.burst(mouth.x, mouth.y + 1, mouth.z, 160, 7);
    this.audio?.play('foamBurst');
    w.shake = Math.max(w.shake || 0, 0.6);
    if (f) {
      f.burst = true;
      this.ui?.foamBurst?.({ user: f.user, amount: f.res.n });
      // prendas empapadas salen disparadas hacia el montón de espuma
      const p = f.res.pile;
      if (p) {
        const n = Math.min(120, 30 + Math.floor(Math.log10(f.res.n + 1) * 20));
        const dx = p.x - mouth.x, dz = p.z - mouth.z, d = Math.hypot(dx, dz) || 1;
        this._dropTask({
          total: f.res.n, n, dur: 1.6, pileId: p.id,
          origin: () => this.tmpV.set(mouth.x + (Math.random() - 0.5), mouth.y, mouth.z + (Math.random() - 0.5)),
          vel: () => { const sp = d * (0.7 + Math.random() * 0.5); return [dx / d * sp * 0.75 + fr.x * 2, 4 + Math.random() * 3, dz / d * sp * 0.75 + fr.z * 2]; },
          type: null, palette: true,
        });
      }
    }
  }

  _dropTask(o) {
    const w = this.world;
    const tasks = this.dropTasks || (this.dropTasks = []);
    // avalancha de regalos: nunca más de MAX_DROP_TASKS lluvias a la vez (no se congela)
    if (tasks.length >= MAX_DROP_TASKS) {
      // se suma a una lluvia en curso sobre el mismo montón...
      const same = o.pileId != null ? tasks.find((t) => t.pileId === o.pileId && t.world === w) : null;
      if (same) { same.total += o.total; same.n = Math.min(same.n + 10, 200); same.dur = Math.max(same.dur, same.t + 1.2); return; }
      // ...o la ropa aparece directamente (ya está contada en la simulación)
      if (o.pileId != null && o.total > 0) this._reveal(o.pileId, o.total);
      return;
    }
    tasks.push({ ...o, t: 0, spawned: 0, credited: 0, world: w });
  }

  _tickDrops(dt) {
    if (!this.dropTasks) return;
    let budget = MAX_SPAWN_PER_FRAME; // prendas físicas nuevas por fotograma, entre todas las lluvias
    for (let i = this.dropTasks.length - 1; i >= 0; i--) {
      const d = this.dropTasks[i];
      if (d.world !== this.world) { this.dropTasks.splice(i, 1); continue; }
      d.t += dt;
      const k = Math.min(1, d.t / d.dur);
      const want = Math.floor(d.n * k);
      if (want - d.spawned > budget) d.spawned = want - budget; // se salta las que no caben (sólo visual)
      while (d.spawned < want) {
        d.spawned++; budget--;
        const o = d.origin();
        const v = d.vel();
        const type = d.type ?? Math.floor(Math.random() * 11);
        this.world.physics.spawn({ type, variant: Math.random() < 0.5 ? 0 : 1, x: o.x, y: o.y, z: o.z, vx: v[0], vy: v[1], vz: v[2], kind: d.palette ? 'wet' : 'dirty', flutter: 1, bounce: 0.4, life: d.life ?? 30 });
      }
      // el montón visual crece mientras cae la ropa
      const credit = Math.floor(d.total * ease(Math.min(1, d.t / (d.dur + 0.8))));
      const delta = credit - d.credited;
      if (delta > 0) { d.credited = credit; this._reveal(d.pileId, delta); }
      if (d.t > d.dur + 0.8 && d.credited >= d.total) this.dropTasks.splice(i, 1);
    }
  }

  _tickFoams(dt) {
    if (!this.foams) return;
    for (let i = this.foams.length - 1; i >= 0; i--) {
      const f = this.foams[i];
      f.t += dt;
      if (f.world !== this.world || f.t > 40) { this.foams.splice(i, 1); continue; }
      if (!f.burst && Math.random() < dt * 10) {
        // vapor y burbujas escapando por las juntas durante el aviso
        const p = f.model.worldPoint((Math.random() - 0.5) * 2, 2 + Math.random() * 0.6, 1.2);
        this.fx.foam.emit({ x: p.x, y: p.y, z: p.z, count: 3, vel: [0, 0.6, 0], velSpread: 0.6, life: 1.4, size: 0.12, sizeEnd: 0.3, alpha: 0.9, drag: 2 });
        this.fx.steam.emit({ x: p.x, y: p.y + 0.5, z: p.z, count: 1, vel: [0, 1.5, 0], velSpread: 0.5, life: 1.2, size: 0.4, sizeEnd: 1.4, alpha: 0.25 });
      }
      if (f.burst && f.t > 30) this.foams.splice(i, 1);
    }
  }

  // -------------------------------------------------------------- camión
  _startTruck(ev) {
    const w = this.world;
    const N = -w.D / 2;
    const dx = w.level.dockX;
    const mode = ev.mode || this.settings.cinematics; // 'full' | 'short' | 'off'
    const short = mode === 'short' || this.queue.length > 0 || this.trucksShown > 0 && this.queue.length > 2;
    const big = ev.amount >= 100000;
    if (!this.truck) {
      this.truck = new TruckModel({ color: big ? '#e8b64c' : ['#d62828', '#1e88e5', '#2a9d8f', '#8e24aa'][this.trucksShown % 4], scale: big ? 1.55 : 1.35 });
      w.group.add(this.truck.root);
    }
    const tr = this.truck;
    const rearOff = -tr.trailerBack * tr.scale;
    const stopZ = N + 3 - rearOff;
    const startRev = N - 34;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(dx + 70, 0, N - 16), new THREE.Vector3(dx + 32, 0, N - 16), new THREE.Vector3(dx + 9, 0, N - 22), new THREE.Vector3(dx, 0, startRev),
    ]);
    const T = short
      ? { drive: 0, rev: 4.0, stop: 0.4, open: 1.0, dump: 3.6, close: 0.8, leave: 4 }
      : { drive: 4.8, rev: 5.0, stop: 0.8, open: 1.3, dump: 4.6, close: 1.0, leave: 5 };
    let t = 0;
    const marks = {};
    for (const k of ['drive', 'rev', 'stop', 'open', 'dump', 'close', 'leave']) { marks[k] = [t, t + T[k]]; t += T[k]; }
    this.active = { type: 'truck', ev, t: 0, T, marks, curve, stopZ, startRev, short, mode, credited: 0, spawned: 0, total: t, phase: '' };
    this.trucksShown++;
    this.camActive = mode !== 'off';
    w.setAlarm(true);
    w.setDoor(true);
    this.audio?.play('horn');
    setTimeout(() => this.audio?.play('alarm'), 400);
    const names = ev.users.length > 3 ? `${ev.users.slice(0, 3).join(', ')} y ${ev.users.length - 3} más` : ev.users.join(', ');
    this.ui?.showCinematic?.({ stage: 'incoming', user: names, amount: ev.amount, combo: ev.combo, giftName: ev.giftName, big });
    const pos = tr.root.position;
    if (short) { pos.set(dx, 0, startRev); tr.root.rotation.y = PI; }
    else { pos.copy(curve.getPoint(0)); }
    tr.setDoors(0);
    tr.root.visible = true;
  }

  _tickTruck(dt) {
    const a = this.active, w = this.world, tr = this.truck;
    a.t += dt;
    const t = a.t, m = a.marks;
    const ph = (k) => (t - m[k][0]) / (m[k][1] - m[k][0]);
    const pos = tr.root.position;
    const prev = pos.clone();
    let phase;
    if (t < m.drive[1]) {
      phase = 'drive';
      const k = ease(ph('drive'));
      const p = a.curve.getPoint(k), tg = a.curve.getTangent(Math.min(0.999, k + 0.001));
      pos.copy(p); tr.root.rotation.y = Math.atan2(tg.x, tg.z);
    } else if (t < m.rev[1]) {
      phase = 'rev';
      const k = ease(ph('rev'));
      pos.set(w.level.dockX, 0, lerp(a.startRev, a.stopZ, k)); tr.root.rotation.y = PI;
      if (Math.floor(t * 2) !== Math.floor((t - dt) * 2)) this.audio?.play('reverseBeep');
    } else if (t < m.stop[1]) {
      phase = 'stop';
      if (a.phase !== 'stop') { this.audio?.play('airbrake'); const r = tr.rearWorld(this.tmpV); this.fx.steam.emit({ x: r.x, y: 0.6, z: r.z - 2, count: 30, spread: [2, 0.3, 1], vel: [0, 0.5, 0], velSpread: 1.5, life: 1.5, size: 0.6, sizeEnd: 2, alpha: 0.35 }); }
    } else if (t < m.open[1]) {
      phase = 'open';
      tr.setDoors(ease(ph('open')));
      if (a.phase !== 'open') this.audio?.play('doorOpen');
    } else if (t < m.dump[1]) {
      phase = 'dump';
      tr.setDoors(1);
      if (a.phase !== 'dump') {
        this.audio?.play('avalanche');
        this.ui?.showCinematic?.({ stage: 'arrived', user: a.ev.users.join(', '), amount: a.ev.amount, combo: a.ev.combo, big: a.ev.amount >= 100000 });
        const r = tr.rearWorld(this.tmpV);
        this.fx.confetti.burst(r.x, 5, r.z + 2, 300, 9);
      }
      this._dump(dt, ph('dump'));
    } else if (t < m.close[1]) {
      phase = 'close';
      tr.setDoors(1 - ease(ph('close')));
      this._creditRemaining();
    } else if (t < m.leave[1]) {
      phase = 'leave';
      const k = ease(ph('leave'));
      pos.set(w.level.dockX, 0, lerp(a.stopZ, a.startRev - 40, k)); tr.root.rotation.y = PI;
      if (k > 0.25) { w.setDoor(false); w.setAlarm(false); }
      this.camActive = false;
    } else {
      w.setDoor(false); w.setAlarm(false);
      tr.root.visible = false;
      this.active = null;
      this.ui?.hideCinematic?.();
      return;
    }
    a.phase = phase;
    tr.root.updateMatrixWorld();
    tr.roll(prev.distanceTo(pos) / tr.scale * (phase === 'rev' ? -1 : 1));
    // humo del tubo de escape
    if (phase !== 'stop' && phase !== 'open' && phase !== 'dump' && Math.random() < dt * 20) {
      for (let i = 0; i < 2; i++) { const e = tr.exhaustWorld(i, this.tmpV2); this.fx.smoke.emit({ x: e.x, y: e.y, z: e.z, count: 1, vel: [0, 2, 0], velSpread: 0.4, life: 2, size: 0.5, sizeEnd: 2.5, alpha: 0.4, color: '#555', drag: 0.4 }); }
    }
    tr.tailMats.forEach((mm) => (mm.emissiveIntensity = phase === 'rev' ? (Math.sin(t * 12) > 0 ? 4 : 0.5) : 1.2));
    if (this.camActive) this._camera(phase, dt);
  }

  _dump(dt, k) {
    const a = this.active, w = this.world, tr = this.truck;
    const phys = w.physics;
    const visual = Math.min(Math.floor(phys.maxBodies * 0.85), 120 + Math.floor(Math.log10(a.ev.amount + 1) * 90));
    const want = Math.floor(visual * Math.min(1, k * 1.25));
    const rear = tr.rearWorld(this.tmpV);
    const pile = this._pile(a.ev.pileId) || { x: w.level.dockX, z: -w.D / 2 + 10 };
    const boxers = GARMENT_INDEX.boxers, under = GARMENT_INDEX.underwear;
    while (a.spawned < want) {
      a.spawned++;
      const toPileX = pile.x - rear.x, toPileZ = pile.z - rear.z;
      const d = Math.hypot(toPileX, toPileZ) || 1;
      const sp = 5 + Math.random() * 7;
      const type = Math.random() < 0.85 ? boxers : under;
      phys.spawn({
        type, variant: Math.random() < 0.5 ? 0 : 1,
        x: rear.x + (Math.random() - 0.5) * 3.2, y: 1.8 + Math.random() * 4, z: rear.z + 0.5,
        vx: (toPileX / d) * sp + (Math.random() - 0.5) * 5, vy: 3 + Math.random() * 7, vz: (toPileZ / d) * sp + (Math.random() - 0.5) * 3,
        kind: 'dirty', flutter: 1.2, bounce: 0.55, scale: 1.25,
        color: garmentColor(type, 'dry', Math.random()),
      });
    }
    if (Math.random() < dt * 30) this.fx.dust.emit({ x: rear.x, y: 1, z: rear.z + 2, count: 2, spread: [2, 0.5, 1], vel: [0, 0.6, 1], velSpread: 1, life: 1.5, size: 0.6, sizeEnd: 2.2, alpha: 0.25, color: '#c9b79a' });
    // el montón visual crece con la avalancha
    const credit = Math.floor(a.ev.amount * ease(Math.min(1, k * 1.1)));
    const delta = credit - a.credited;
    if (delta > 0) { a.credited = credit; this._reveal(a.ev.pileId, delta); }
  }

  _creditRemaining() {
    const a = this.active;
    const delta = a.ev.amount - a.credited;
    if (delta > 0) { a.credited = a.ev.amount; this._reveal(a.ev.pileId, delta); }
  }

  _camera(phase, dt) {
    const w = this.world, tr = this.truck;
    const N = -w.D / 2, dx = w.level.dockX;
    const p = this.camPos, l = this.camLook;
    const tp = tr.root.position;
    const rear = tr.rearWorld(this.tmpV);
    const pile = this._pile(this.active.ev.pileId) || { x: dx, z: N + 10 };
    const side = dx > 0 ? -1 : 1;
    let tp2, tl2;
    switch (phase) {
      case 'drive': tp2 = [dx + side * 20, 7, N - 36]; tl2 = [tp.x, 3, tp.z]; break;
      case 'rev': tp2 = [dx + side * 8, 4.2, N + 13]; tl2 = [rear.x, 3, rear.z - 2]; break;
      case 'stop': case 'open': tp2 = [rear.x + side * 4.5, 2.6, rear.z + 6.5]; tl2 = [rear.x, 3, rear.z]; break;
      case 'dump': {
        const ang = this.active.t * 0.15;
        tp2 = [pile.x + side * (8 + Math.sin(ang) * 2), 2.2, pile.z + 6 + Math.cos(ang)];
        tl2 = [(rear.x + pile.x) / 2, 3.2, (rear.z + pile.z) / 2];
        break;
      }
      default: tp2 = [dx + side * 6, 4, N + 10]; tl2 = [rear.x, 2, rear.z];
    }
    // dentro del edificio la cámara no se mete en montañas, paredes ni lámparas
    if (tp2[2] > N + 0.5) {
      const hw = w.W / 2 - 0.6, hd = w.D / 2 - 0.6;
      tp2[0] = Math.max(-hw, Math.min(hw, tp2[0])); tp2[2] = Math.min(hd, tp2[2]);
      let g = 0;
      for (let a = 0; a < 6.28; a += 1.05) g = Math.max(g, w.heightAt(tp2[0] + Math.cos(a) * 0.8, tp2[2] + Math.sin(a) * 0.8));
      const top = Math.min(w.H - 0.5, (w.headAt ? w.headAt(tp2[0], tp2[2], 0.8) : w.H) - 0.3);
      tp2[1] = Math.min(top, Math.max(tp2[1], g + 1.2));
    }
    const k = this._camCut !== phase ? 1 : Math.min(1, dt * 2.5);
    if (this._camCut !== phase && phase !== 'drive' && phase !== 'rev' && this._camCut) { /* corte suave */ }
    this._camCut = phase;
    p.x = lerp(p.x, tp2[0], k); p.y = lerp(p.y, tp2[1], k); p.z = lerp(p.z, tp2[2], k);
    l.x = lerp(l.x, tl2[0], Math.min(1, dt * 5)); l.y = lerp(l.y, tl2[1], Math.min(1, dt * 5)); l.z = lerp(l.z, tl2[2], Math.min(1, dt * 5));
    if (k === 1) l.set(...tl2);
  }

  skip() {
    if (!this.active) return;
    if (this.active.type === 'truck') {
      this._creditRemaining();
      this.camActive = false;
    }
  }

  /** Aplica la cámara cinematográfica (mezclando con la del jugador). */
  applyCamera(camera, dt) {
    const target = this.camActive ? 1 : 0;
    this.camBlend += (target - this.camBlend) * Math.min(1, dt * 3);
    if (this.camBlend < 0.002) return false;
    const b = ease(this.camBlend);
    const playerPos = camera.position.clone();
    const playerQ = camera.quaternion.clone();
    const m = new THREE.Matrix4().lookAt(this.camPos, this.camLook, new THREE.Vector3(0, 1, 0));
    const cq = new THREE.Quaternion().setFromRotationMatrix(m);
    camera.position.lerpVectors(playerPos, this.camPos, b);
    camera.quaternion.slerpQuaternions(playerQ, cq, b);
    return this.camBlend > 0.5;
  }

  update(dt) {
    this._tickDrops(dt);
    this._tickFoams(dt);
    if (!this.active && this.queue.length) {
      const ev = this.queue.shift();
      if (ev.type === 'truck') this._startTruck(ev);
    }
    if (this.active?.type === 'truck') this._tickTruck(dt);
    // sin cinemáticas pendientes, cualquier desfase visual restante se consume poco a poco
    const o = this.world.piles.offsets;
    if (o.size && !this.active && !this.queue.length && !this.dropTasks?.length && !this.foams?.some((f) => !f.burst)) {
      for (const [id, v] of o) { const k = Math.max(500, v * dt); if (v - k > 0) o.set(id, v - k); else o.delete(id); }
    }
  }
}
