// Director de cinemáticas: cola de eventos espectaculares (camiones de
// calzoncillos, lluvias de ropa, lavados mágicos) sin solaparse.
import * as THREE from 'three';
import { TruckModel } from './Truck.js';
import { GARMENT_INDEX } from '../sim/garments.js';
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
    this.queue = []; this.active = null; this.camActive = false; this.camBlend = 0;
    if (this.world) { this.world.setAlarm(false); this.world.setDoor(false); this.world.visualPileOffset = 0; }
    this.ui?.hideCinematic?.();
  }

  get busy() { return !!this.active; }
  get pendingTrucks() { return this.queue.filter((q) => q.type === 'truck').length + (this.active?.type === 'truck' ? 1 : 0); }

  /** Encola un camión. Si la cola está llena, se fusiona con el último. */
  enqueueTruck({ amount, user, giftName }) {
    this.world.visualPileOffset = (this.world.visualPileOffset || 0) + amount;
    const pending = this.queue.filter((q) => q.type === 'truck');
    if (pending.length >= this.maxQueue) {
      const last = pending[pending.length - 1];
      last.amount += amount;
      if (!last.users.includes(user.nickname)) last.users.push(user.nickname);
      last.combo++;
      return;
    }
    this.queue.push({ type: 'truck', amount, users: [user.nickname], user, giftName, combo: 1 });
  }

  /** Lluvia de ropa desde el techo sobre el montón (añadir ropa). */
  clothesRain(amount, user) {
    const w = this.world;
    w.visualPileOffset = (w.visualPileOffset || 0) + amount;
    const p = w.level.pile;
    const n = Math.min(160, 20 + Math.floor(Math.log10(amount + 1) * 30));
    this._dropTask({ total: amount, n, dur: 2.2, origin: () => this.tmpV.set(p.x + (Math.random() - 0.5) * p.r, w.H - 0.8, p.z + (Math.random() - 0.5) * p.r), vel: () => [(Math.random() - 0.5) * 2, -1, (Math.random() - 0.5) * 2], type: null });
    this.audio?.play('whoosh');
  }

  /** Lavado mágico: prendas vuelan del montón al almacén en espiral. */
  magicWash(amount) {
    const w = this.world;
    const p = w.level.pile;
    const racks = w.racks;
    const n = Math.min(140, 15 + Math.floor(Math.log10(amount + 1) * 25));
    for (let i = 0; i < n; i++) {
      setTimeout(() => {
        if (this.world !== w) return;
        const target = racks[i % racks.length].center(new THREE.Vector3());
        const a = Math.random() * PI * 2;
        const r = Math.random() * w.mound.radius() * 0.7;
        const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
        const b = w.physics.spawn({ type: Math.floor(Math.random() * 11), x, y: w.mound.heightAt(x, z) + 0.3, z, vx: 0, vy: 6, vz: 0, target, swirl: 9, homing: 1, life: 6, kind: 'dry', color: garmentColor(Math.floor(Math.random() * 11), 'dry', Math.random()) });
        if (b) b.tag = 'magic';
      }, i * 18);
    }
    this.fx.spark.emit({ x: p.x, y: w.mound.peak() + 1, z: p.z, count: 140, spread: [p.r * 0.5, 1, p.r * 0.5], vel: [0, 4, 0], velSpread: 3, life: 1.8, size: 0.3, sizeEnd: 0.02, palette: ['#7cf7ff', '#ffffff', '#b46bff', '#ffd23f'], gravity: -0.5 });
    this.audio?.play('magic');
  }

  _dropTask(o) {
    const w = this.world;
    const task = { ...o, t: 0, spawned: 0, credited: 0, world: w };
    (this.dropTasks || (this.dropTasks = [])).push(task);
  }

  _tickDrops(dt) {
    if (!this.dropTasks) return;
    for (let i = this.dropTasks.length - 1; i >= 0; i--) {
      const d = this.dropTasks[i];
      if (d.world !== this.world) { this.dropTasks.splice(i, 1); continue; }
      d.t += dt;
      const k = Math.min(1, d.t / d.dur);
      const want = Math.floor(d.n * k);
      while (d.spawned < want) {
        d.spawned++;
        const o = d.origin();
        const v = d.vel();
        const type = d.type ?? Math.floor(Math.random() * 11);
        this.world.physics.spawn({ type, variant: Math.random() < 0.5 ? 0 : 1, x: o.x, y: o.y, z: o.z, vx: v[0], vy: v[1], vz: v[2], kind: 'dirty', flutter: 1, bounce: 0.4, color: d.palette ? garmentColor(type, 'dry', Math.random()) : undefined });
      }
      // el montón visual crece mientras cae la ropa
      const credit = Math.floor(d.total * ease(Math.min(1, d.t / (d.dur + 0.8))));
      const delta = credit - d.credited;
      if (delta > 0) { d.credited = credit; this.world.visualPileOffset = Math.max(0, (this.world.visualPileOffset || 0) - delta); }
      if (d.t > d.dur + 0.8 && d.credited >= d.total) this.dropTasks.splice(i, 1);
    }
  }

  // -------------------------------------------------------------- camión
  _startTruck(ev) {
    const w = this.world;
    const N = -w.D / 2;
    const dx = w.level.dockX;
    const mode = this.settings.cinematics; // 'full' | 'short' | 'off'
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
    const pile = w.level.pile;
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
    if (delta > 0) { a.credited = credit; w.visualPileOffset = Math.max(0, (w.visualPileOffset || 0) - delta); }
  }

  _creditRemaining() {
    const a = this.active;
    const delta = a.ev.amount - a.credited;
    if (delta > 0) { a.credited = a.ev.amount; this.world.visualPileOffset = Math.max(0, (this.world.visualPileOffset || 0) - delta); }
  }

  _camera(phase, dt) {
    const w = this.world, tr = this.truck;
    const N = -w.D / 2, dx = w.level.dockX;
    const p = this.camPos, l = this.camLook;
    const tp = tr.root.position;
    const rear = tr.rearWorld(this.tmpV);
    const pile = w.level.pile;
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
    if (!this.active && this.queue.length) {
      const ev = this.queue.shift();
      if (ev.type === 'truck') this._startTruck(ev);
    }
    if (this.active?.type === 'truck') this._tickTruck(dt);
    // si no hay cinemáticas activas, el desfase visual se consume poco a poco
    if (!this.active && !this.queue.length && !(this.dropTasks && this.dropTasks.length) && this.world.visualPileOffset > 0) {
      this.world.visualPileOffset = Math.max(0, this.world.visualPileOffset - Math.max(500, this.world.visualPileOffset * dt));
    }
  }
}
