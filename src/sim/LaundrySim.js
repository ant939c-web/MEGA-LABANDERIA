// Simulación EXACTA de la lavandería. No depende de Three.js: es lógica pura,
// se prueba con node:test. Todas las cantidades son enteros y se conservan:
//   introducidas = (todo lo que hay en cualquier contenedor) + almacenadas.
//
// Flujo: montón (sucia) → [clasificadora] → lavadora (+detergente) → mojada
//        → secadora → seca → mesa de doblado → doblada → almacén.

import { FOOTPRINTS, storageRacks } from './levels.js';
import { UPGRADE_INDEX, upgradeCost, computeMods } from './upgrades.js';

const KINDS = ['dirty', 'sorted', 'wet', 'dry', 'folded'];

export class Holder {
  constructor(capFn) {
    this.kind = null;
    this.count = 0;
    this.capFn = capFn;
  }
  get cap() { return Math.max(1, Math.floor(this.capFn())); }
  space(kind) {
    if (this.count > 0 && this.kind !== kind) return 0;
    return Math.max(0, this.cap - this.count);
  }
  put(kind, n) {
    if (n <= 0) return;
    this.kind = kind;
    this.count += n;
  }
  take(n) {
    const k = Math.min(n, this.count);
    this.count -= k;
    if (this.count === 0) this.kind = null;
    return k;
  }
  toJSON() { return { kind: this.kind, count: this.count }; }
  load(o) { this.kind = o?.kind ?? null; this.count = o?.count | 0; if (!this.count) this.kind = null; }
}

function frontOf(rot) { return { x: Math.sin(rot), z: Math.cos(rot) }; }
function accessPoint(p, kind, extra = 1.1) {
  const f = frontOf(p.rot);
  const d = FOOTPRINTS[kind][1] / 2 + extra;
  return { x: p.x + f.x * d, z: p.z + f.z * d };
}

let ROBOT_NAMES = ['LAVATRÓN', 'ESPUMÍN', 'CENTRIFUGATOR', 'SECA-3000', 'DOBLADOR', 'BURBUJA', 'JABONCITO', 'TAMBOR-X', 'R2-LAVA', 'PELUSA', 'VAPORÍN', 'PLANCHATOR'];

export class LaundrySim {
  constructor(level, saved = null) {
    this.level = level;
    this.S = level.stats;
    this.now = 0;
    this.listeners = [];
    this.nav = { path: (a, b) => [{ x: b.x, z: b.z }] };
    this.owned = {};
    this.mods = computeMods(this.owned);
    this.coins = 0;
    this.detergentDoses = 0;
    this.introduced = level.startClothes;
    this.pile = level.startClothes;
    this.hopper = 0;
    this.bins = 0;
    this.sortAcc = 0;
    this.stored = 0;
    this.nextId = 1;
    this.washers = level.washers.map((p, i) => ({
      id: i, x: p.x, z: p.z, rot: p.rot, access: accessPoint(p, 'washer'),
      active: i < level.startMachines.washers, state: 'empty', load: 0, sortedLoad: 0,
      detergent: false, t: 0, cycle: 1, idleT: 0, reservedBy: null,
    }));
    this.dryers = level.dryers.map((p, i) => ({
      id: i, x: p.x, z: p.z, rot: p.rot, access: accessPoint(p, 'dryer'),
      active: i < level.startMachines.dryers, state: 'empty', load: 0,
      t: 0, cycle: 1, idleT: 0, reservedBy: null,
    }));
    this.folds = level.folds.map((p, i) => ({
      id: i, x: p.x, z: p.z, rot: p.rot, access: accessPoint(p, 'fold', 0.9),
      input: 0, output: 0, acc: 0, reservedBy: null,
    }));
    this.sorterAccess = accessPoint(level.sorting, 'sorting');
    const racks = storageRacks(level.storage);
    this.storageAccess = racks.map((r) => accessPoint(r, 'rack', 1.0));
    const sp = level.spawn;
    const dx = sp.x - level.pile.x, dz = sp.z - level.pile.z;
    const dl = Math.hypot(dx, dz) || 1;
    this.pileAccess = { x: level.pile.x + (dx / dl) * level.pile.r * 0.95, z: level.pile.z + (dz / dl) * level.pile.r * 0.95 };
    this.carts = level.carts.map((p, i) => ({ id: i, x: p.x, z: p.z, yaw: 0, holder: new Holder(() => this.cartCap) }));
    this.hands = new Holder(() => this.armCap);
    this.robots = [];
    this.floor = [];
    this.boosts = { washUntil: 0, washMul: 1, dryUntil: 0, dryMul: 1, foldUntil: 0 };
    this.stats = {
      sorted: 0, washed: 0, washCycles: 0, dried: 0, dryCycles: 0, folded: 0, stored: 0,
      added: 0, trucks: 0, truckClothes: 0, giftWashed: 0, robotsSpawned: 0, playTime: 0, coinsEarned: 0,
    };
    this.objectives = level.objectives.map((o) => ({ ...o, done: false }));
    this.completed = false;
    this.completedAt = null;
    if (saved) this.load(saved);
    this._syncRobots();
  }

  // ---------- Eventos ----------
  on(fn) { this.listeners.push(fn); return () => { this.listeners = this.listeners.filter((f) => f !== fn); }; }
  emit(type, data) { for (const fn of this.listeners) fn(type, data); }

  // ---------- Capacidades derivadas ----------
  get washerCap() { return Math.floor(this.S.washerCap * this.mods.capMul); }
  get dryerCap() { return Math.floor(this.S.dryerCap * this.mods.capMul); }
  get cartCap() { return Math.floor(this.S.cartCap * this.mods.cartMul); }
  get armCap() { return Math.floor(this.S.armCap * this.mods.armMul); }
  get foldCap() { return this.dryerCap * 3; }
  get hopperCap() { return this.cartCap * 3; }
  get robotCap() { return Math.floor(this.S.robotCap * this.mods.capMul); }
  get workRate() { return this.mods.workMul; }
  get pending() { return this.introduced - this.stored; }

  // ---------- Slots genéricos ----------
  // slot = {t:'pile'|'hopper'|'bins'|'washer'|'dryer'|'foldIn'|'foldOut'|'storage'|'hands'|'cart'|'robot'|'floor', i}
  avail(s) {
    switch (s.t) {
      case 'pile': return { kind: 'dirty', count: this.pile };
      case 'bins': return { kind: 'sorted', count: this.bins };
      case 'washer': { const w = this.washers[s.i]; return w && w.state === 'done' ? { kind: 'wet', count: w.load } : { kind: null, count: 0 }; }
      case 'dryer': { const d = this.dryers[s.i]; return d && d.state === 'done' ? { kind: 'dry', count: d.load } : { kind: null, count: 0 }; }
      case 'foldOut': return { kind: 'folded', count: this.folds[s.i]?.output | 0 };
      case 'hands': return { kind: this.hands.kind, count: this.hands.count };
      case 'cart': { const h = this.carts[s.i]?.holder; return h ? { kind: h.kind, count: h.count } : { kind: null, count: 0 }; }
      case 'robot': { const r = this._robot(s.i); return r ? { kind: r.holder.kind, count: r.holder.count } : { kind: null, count: 0 }; }
      case 'floor': { const f = this.floor.find((p) => p.id === s.i); return f ? { kind: f.kind, count: f.count } : { kind: null, count: 0 }; }
      default: return { kind: null, count: 0 };
    }
  }

  space(s, kind) {
    switch (s.t) {
      case 'pile': return kind === 'dirty' ? Infinity : 0;
      case 'hopper': return kind === 'dirty' ? Math.max(0, this.hopperCap - this.hopper) : 0;
      case 'washer': {
        const w = this.washers[s.i];
        if (!w || !w.active || (kind !== 'dirty' && kind !== 'sorted')) return 0;
        if (w.state !== 'empty' && w.state !== 'loaded') return 0;
        return Math.max(0, this.washerCap - w.load);
      }
      case 'dryer': {
        const d = this.dryers[s.i];
        if (!d || !d.active || kind !== 'wet') return 0;
        if (d.state !== 'empty' && d.state !== 'loaded') return 0;
        return Math.max(0, this.dryerCap - d.load);
      }
      case 'foldIn': { const f = this.folds[s.i]; return f && kind === 'dry' ? Math.max(0, this.foldCap - f.input) : 0; }
      case 'storage': return kind === 'folded' ? Infinity : 0;
      case 'hands': return this.hands.space(kind);
      case 'cart': return this.carts[s.i]?.holder.space(kind) ?? 0;
      case 'robot': return this._robot(s.i)?.holder.space(kind) ?? 0;
      default: return 0;
    }
  }

  _take(s, n) {
    switch (s.t) {
      case 'pile': { const k = Math.min(n, this.pile); this.pile -= k; return k; }
      case 'bins': { const k = Math.min(n, this.bins); this.bins -= k; return k; }
      case 'washer': {
        const w = this.washers[s.i]; const k = Math.min(n, w.load);
        w.load -= k; w.sortedLoad = Math.min(w.sortedLoad, w.load);
        if (w.load === 0) { w.state = 'empty'; w.detergent = false; w.sortedLoad = 0; this.emit('washerEmpty', w); }
        return k;
      }
      case 'dryer': {
        const d = this.dryers[s.i]; const k = Math.min(n, d.load); d.load -= k;
        if (d.load === 0) { d.state = 'empty'; this.emit('dryerEmpty', d); }
        return k;
      }
      case 'foldOut': { const f = this.folds[s.i]; const k = Math.min(n, f.output); f.output -= k; return k; }
      case 'hands': return this.hands.take(n);
      case 'cart': return this.carts[s.i].holder.take(n);
      case 'robot': return this._robot(s.i).holder.take(n);
      case 'floor': {
        const idx = this.floor.findIndex((p) => p.id === s.i); if (idx < 0) return 0;
        const f = this.floor[idx]; const k = Math.min(n, f.count); f.count -= k;
        if (f.count === 0) { this.floor.splice(idx, 1); this.emit('floorRemoved', f); }
        return k;
      }
      default: return 0;
    }
  }

  _put(s, kind, n) {
    if (n <= 0) return;
    switch (s.t) {
      case 'pile': this.pile += n; break;
      case 'hopper': this.hopper += n; break;
      case 'washer': {
        const w = this.washers[s.i]; w.load += n; if (kind === 'sorted') w.sortedLoad += n;
        w.idleT = 0; if (w.state === 'empty') w.state = 'loaded';
        break;
      }
      case 'dryer': { const d = this.dryers[s.i]; d.load += n; d.idleT = 0; if (d.state === 'empty') d.state = 'loaded'; break; }
      case 'foldIn': this.folds[s.i].input += n; break;
      case 'storage': {
        this.stored += n; this.stats.stored += n;
        const c = n * this.S.coinPerItem; this.coins += c; this.stats.coinsEarned += c;
        this.emit('stored', { n });
        break;
      }
      case 'hands': this.hands.put(kind, n); break;
      case 'cart': this.carts[s.i].holder.put(kind, n); break;
      case 'robot': this._robot(s.i).holder.put(kind, n); break;
      default: throw new Error('Slot no admite entrada: ' + s.t);
    }
  }

  /** Mueve hasta `max` prendas de un slot a otro. Devuelve cuántas se movieron. */
  transfer(from, to, max = Infinity) {
    const a = this.avail(from);
    if (!a.count || !a.kind) return 0;
    const n = Math.min(a.count, this.space(to, a.kind), Math.floor(max));
    if (n <= 0) return 0;
    const got = this._take(from, n);
    this._put(to, a.kind, got);
    this.emit('transfer', { from, to, kind: a.kind, n: got });
    return got;
  }

  // ---------- Acciones del jugador ----------
  sortWork(dt) {
    if (this.hopper <= 0) { this.sortAcc = 0; return 0; }
    this.sortAcc += this.S.sortRate * this.workRate * dt;
    const k = Math.min(Math.floor(this.sortAcc), this.hopper);
    this.sortAcc -= Math.floor(this.sortAcc);
    if (k > 0) { this.hopper -= k; this.bins += k; this.stats.sorted += k; this.emit('sorted', { n: k }); }
    return k;
  }

  foldWork(i, dt, rateMul = 1) {
    const f = this.folds[i];
    if (!f || f.input <= 0) { if (f) f.acc = 0; return 0; }
    f.acc += this.S.foldRate * this.workRate * rateMul * dt;
    const k = Math.min(Math.floor(f.acc), f.input);
    f.acc -= Math.floor(f.acc);
    if (k > 0) { f.input -= k; f.output += k; this.stats.folded += k; this.emit('folded', { i, n: k }); }
    return k;
  }

  refillDetergent() { this.detergentDoses = 10; this.emit('detergentRefill', {}); }

  addDetergent(i) {
    const w = this.washers[i];
    if (!w || w.state !== 'loaded' || w.detergent) return false;
    if (this.detergentDoses <= 0) return false;
    this.detergentDoses--;
    w.detergent = true;
    this.emit('detergent', w);
    return true;
  }

  canStartWasher(i) {
    const w = this.washers[i];
    return !!w && w.active && w.state === 'loaded' && w.load > 0 && (w.detergent || this.mods.autoDetergent);
  }

  startWasher(i, force = false) {
    const w = this.washers[i];
    if (!w || !w.active || w.state !== 'loaded' || w.load <= 0) return false;
    if (!w.detergent && !this.mods.autoDetergent && !force) return false;
    w.detergent = true;
    w.state = 'running';
    w.t = 0;
    w.cycle = this.S.washTime * this.mods.washTimeMul;
    this.emit('washerStart', w);
    return true;
  }

  startDryer(i) {
    const d = this.dryers[i];
    if (!d || !d.active || d.state !== 'loaded' || d.load <= 0) return false;
    d.state = 'running';
    d.t = 0;
    d.cycle = this.S.dryTime * this.mods.dryTimeMul;
    this.emit('dryerStart', d);
    return true;
  }

  /** Suelta lo que lleva un holder al suelo en (x,z). La ropa sucia cerca del montón vuelve al montón. */
  dropToFloor(from, x, z) {
    const a = this.avail(from);
    if (!a.count) return 0;
    const p = this.level.pile;
    if (a.kind === 'dirty' && Math.hypot(x - p.x, z - p.z) < p.r + 2.5) return this.transfer(from, { t: 'pile' });
    let f = this.floor.find((q) => q.kind === a.kind && Math.hypot(q.x - x, q.z - z) < 1.6);
    if (!f) {
      f = { id: this.nextId++, x, z, kind: a.kind, count: 0 };
      this.floor.push(f);
      this.emit('floorAdded', f);
    }
    const n = this._take(from, a.count);
    f.count += n;
    this.emit('transfer', { from, to: { t: 'floor', i: f.id }, kind: a.kind, n });
    return n;
  }

  pickFromFloor(id, to) { return this.transfer({ t: 'floor', i: id }, to); }

  // ---------- Mejoras ----------
  upgradeCost(id) { return upgradeCost(UPGRADE_INDEX[id], this.owned[id] || 0, this.level.index); }
  upgradeMax(id) { return UPGRADE_INDEX[id].max(this.level); }
  canBuy(id) {
    const owned = this.owned[id] || 0;
    return owned < this.upgradeMax(id) && this.coins >= this.upgradeCost(id);
  }
  buy(id) {
    if (!this.canBuy(id)) return false;
    this.coins -= this.upgradeCost(id);
    this.owned[id] = (this.owned[id] || 0) + 1;
    this._applyMods();
    this.emit('upgrade', { id, level: this.owned[id] });
    return true;
  }
  _applyMods() {
    this.mods = computeMods(this.owned);
    const sw = this.level.startMachines.washers + this.mods.extraWashers;
    this.washers.forEach((w, i) => {
      if (!w.active && i < sw) { w.active = true; this.emit('machineAdded', { type: 'washer', m: w }); }
    });
    const sd = this.level.startMachines.dryers + this.mods.extraDryers;
    this.dryers.forEach((d, i) => {
      if (!d.active && i < sd) { d.active = true; this.emit('machineAdded', { type: 'dryer', m: d }); }
    });
    this._syncRobots();
  }

  // ---------- Acciones de regalos (seguidores) ----------
  addClothes(n, opts = {}) {
    n = Math.max(0, Math.floor(n));
    if (!n) return 0;
    this.pile += n;
    this.introduced += n;
    this.stats.added += n;
    if (opts.truck) { this.stats.trucks++; this.stats.truckClothes += n; }
    if (this.completed && this.pending > 0) { /* el nivel sigue completado; la ropa extra es bonus */ }
    this.emit('clothesAdded', { n, ...opts });
    return n;
  }

  /** Lavado mágico instantáneo: saca ropa sucia y la deja limpia en el almacén. */
  washInstant(n) {
    n = Math.max(0, Math.floor(n));
    let left = n;
    const fromPile = Math.min(left, this.pile); this.pile -= fromPile; left -= fromPile;
    const fromBins = Math.min(left, this.bins); this.bins -= fromBins; left -= fromBins;
    const fromHopper = Math.min(left, this.hopper); this.hopper -= fromHopper; left -= fromHopper;
    const done = n - left;
    if (done > 0) {
      this.stats.washed += done; this.stats.dried += done; this.stats.folded += done;
      this.stats.giftWashed += done;
      this._put({ t: 'storage' }, 'folded', done);
      this.emit('washInstant', { n: done });
    }
    return done;
  }

  /** Llena (si hace falta), dosifica y arranca todas las lavadoras. */
  activateWashers() {
    let started = 0;
    for (const w of this.washers) {
      if (!w.active) continue;
      if (w.state === 'empty' || w.state === 'loaded') {
        this.transfer({ t: 'bins' }, { t: 'washer', i: w.id });
        this.transfer({ t: 'pile' }, { t: 'washer', i: w.id });
        if (w.load > 0) { w.detergent = true; if (this.startWasher(w.id, true)) started++; }
      }
    }
    this.boosts.washUntil = Math.max(this.boosts.washUntil, this.now) + 20;
    this.boosts.washMul = Math.max(this.boosts.washMul, 1.5);
    this.emit('activateWashers', { started });
    return started;
  }

  boostDryers(mul = 3, seconds = 60) {
    this.boosts.dryUntil = Math.max(this.boosts.dryUntil, this.now) + seconds;
    this.boosts.dryMul = Math.max(this.boosts.dryMul === 1 ? 1 : this.boosts.dryMul, mul);
    for (const d of this.dryers) if (d.state === 'loaded') this.startDryer(d.id);
    this.emit('boostDryers', { mul, seconds });
  }

  boostWashers(mul = 2, seconds = 60) {
    this.boosts.washUntil = Math.max(this.boosts.washUntil, this.now) + seconds;
    this.boosts.washMul = Math.max(this.boosts.washMul === 1 ? 1 : this.boosts.washMul, mul);
    this.emit('boostWashers', { mul, seconds });
  }

  /** Ayuda a doblar: dobla `n` prendas ya y activa el doblado automático un rato. */
  autoFold(n, seconds = 30) {
    n = Math.floor(n);
    let left = n;
    for (const f of this.folds) {
      if (left <= 0) break;
      const k = Math.min(left, f.input);
      f.input -= k; f.output += k; left -= k; this.stats.folded += k;
    }
    // si faltan prendas secas en las mesas, se toman de secadoras terminadas
    for (const d of this.dryers) {
      if (left <= 0) break;
      if (d.state !== 'done') continue;
      const k = this._take({ t: 'dryer', i: d.id }, left);
      const f = this.folds.reduce((a, b) => (b.output < a.output ? b : a), this.folds[0]);
      f.output += k; left -= k; this.stats.folded += k;
    }
    this.boosts.foldUntil = Math.max(this.boosts.foldUntil, this.now) + seconds;
    const done = n - left;
    this.emit('autoFold', { n: done, seconds });
    return done;
  }

  /** Termina al instante todas las tareas en curso. */
  completeTasks() {
    let count = 0;
    const sorted = this.hopper; this.hopper = 0; this.bins += sorted; this.stats.sorted += sorted; count += sorted;
    for (const w of this.washers) if (w.state === 'running') { w.t = w.cycle; count += w.load; }
    for (const d of this.dryers) if (d.state === 'running') { d.t = d.cycle; count += d.load; }
    this._tickMachines(0);
    for (const f of this.folds) {
      const k = f.input; f.input = 0; f.output += k; this.stats.folded += k; count += k;
      const o = f.output; f.output = 0; if (o) this._put({ t: 'storage' }, 'folded', o); count += o;
    }
    this.emit('completeTasks', { count });
    return count;
  }

  spawnRobots(count = 1, seconds = 90, owner = null) {
    const out = [];
    for (let i = 0; i < count; i++) {
      if (this.robots.filter((r) => r.temp).length >= 24) break; // límite de seguridad
      out.push(this._addRobot(true, seconds, owner));
    }
    this.stats.robotsSpawned += out.length;
    return out;
  }

  // ---------- Robots ----------
  _robot(id) { return this.robots.find((r) => r.id === id); }

  _addRobot(temp, seconds = 0, owner = null) {
    const d = this.level.robotDock;
    const id = this.nextId++;
    const name = owner ? `${owner}` : ROBOT_NAMES[(id * 7) % ROBOT_NAMES.length];
    const r = {
      id, name, temp, owner, expireAt: temp ? this.now + seconds : Infinity,
      x: d.x + (Math.random() - 0.5) * 2, z: d.z + (Math.random() - 0.5) * 2, yaw: 0,
      state: 'idle', path: [], pi: 0, actT: 0, job: null, wait: 0, carryingSince: 0,
      holder: null, task: 'Esperando',
    };
    r.holder = new Holder(() => this.robotCap);
    this.robots.push(r);
    this.emit('robotAdded', r);
    return r;
  }

  _syncRobots() {
    const perm = this.robots.filter((r) => !r.temp).length;
    for (let i = perm; i < this.mods.robots; i++) this._addRobot(false);
  }

  _release(r) {
    if (!r.job) return;
    for (const st of [r.job.srcRef, r.job.dstRef]) if (st && st.reservedBy === r.id) st.reservedBy = null;
  }

  _stationOf(slot) {
    if (slot.t === 'washer') return this.washers[slot.i];
    if (slot.t === 'dryer') return this.dryers[slot.i];
    if (slot.t === 'foldIn' || slot.t === 'foldOut') return this.folds[slot.i];
    return null;
  }

  _posOf(slot, r) {
    switch (slot.t) {
      case 'pile': return this.pileAccess;
      case 'hopper': case 'bins': return this.sorterAccess;
      case 'washer': return this.washers[slot.i].access;
      case 'dryer': return this.dryers[slot.i].access;
      case 'foldIn': case 'foldOut': return this.folds[slot.i].access;
      case 'storage': {
        let best = this.storageAccess[0], bd = Infinity;
        for (const p of this.storageAccess) { const dd = Math.hypot(p.x - r.x, p.z - r.z); if (dd < bd) { bd = dd; best = p; } }
        return best;
      }
      case 'floor': { const f = this.floor.find((q) => q.id === slot.i); return f ? { x: f.x, z: f.z } : null; }
      default: return null;
    }
  }

  _free(st, r) { return !st.reservedBy || st.reservedBy === r.id || !this._robot(st.reservedBy); }

  _nearest(list, r) {
    let best = null, bd = Infinity;
    for (const it of list) {
      const p = it.access || it;
      const d = Math.hypot(p.x - r.x, p.z - r.z);
      if (d < bd) { bd = d; best = it; }
    }
    return best;
  }

  _destFor(kind, r) {
    switch (kind) {
      case 'dirty': case 'sorted': {
        const w = this._nearest(this.washers.filter((w) => w.active && (w.state === 'empty' || w.state === 'loaded') && this._free(w, r) && w.load < this.washerCap), r);
        if (w) return { t: 'washer', i: w.id };
        if (kind === 'dirty' && this.hopper < this.hopperCap) return { t: 'hopper' };
        return null;
      }
      case 'wet': {
        const d = this._nearest(this.dryers.filter((d) => d.active && (d.state === 'empty' || d.state === 'loaded') && this._free(d, r) && d.load < this.dryerCap), r);
        return d ? { t: 'dryer', i: d.id } : null;
      }
      case 'dry': {
        const f = this._nearest(this.folds.filter((f) => f.input < this.foldCap), r);
        return f ? { t: 'foldIn', i: f.id } : null;
      }
      case 'folded': return { t: 'storage' };
      default: return null;
    }
  }

  _chooseJob(r) {
    // 1) Si ya lleva algo, llevarlo a su destino
    if (r.holder.count > 0) {
      const dst = this._destFor(r.holder.kind, r);
      if (!dst) return null;
      return { type: 'deliver', dst, label: 'Entregando' };
    }
    // 2) Ropa tirada en el suelo
    if (this.floor.length) {
      const f = this._nearest(this.floor.filter((q) => !q.reservedBy || q.reservedBy === r.id), r);
      if (f && this._destFor(f.kind, r)) return { type: 'haul', src: { t: 'floor', i: f.id }, srcRef: f, label: 'Recogiendo ropa del suelo' };
    }
    // 3) Secadora terminada → mesa de doblado
    const dDone = this._nearest(this.dryers.filter((d) => d.state === 'done' && this._free(d, r)), r);
    if (dDone && this._destFor('dry', r)) return { type: 'haul', src: { t: 'dryer', i: dDone.id }, srcRef: dDone, label: 'Vaciando secadora' };
    // 4) Lavadora terminada → secadora
    const wDone = this._nearest(this.washers.filter((w) => w.state === 'done' && this._free(w, r)), r);
    if (wDone && this._destFor('wet', r)) return { type: 'haul', src: { t: 'washer', i: wDone.id }, srcRef: wDone, label: 'Vaciando lavadora' };
    // 5) Ropa doblada → almacén
    const fOut = this._nearest(this.folds.filter((f) => f.output > 0 && this._free(f, r)), r);
    if (fOut) return { type: 'haul', src: { t: 'foldOut', i: fOut.id }, srcRef: fOut, label: 'Llevando ropa al almacén' };
    // 6) Cargar lavadoras con ropa sucia
    const wFree = this._nearest(this.washers.filter((w) => w.active && (w.state === 'empty' || w.state === 'loaded') && this._free(w, r) && w.load < this.washerCap), r);
    if (wFree) {
      const src = this.bins >= Math.min(this.robotCap * 0.5, 1) && this.bins > 0 ? { t: 'bins' } : (this.pile > 0 ? { t: 'pile' } : (this.bins > 0 ? { t: 'bins' } : null));
      if (src) return { type: 'haul', src, dst: { t: 'washer', i: wFree.id }, dstRef: wFree, label: 'Cargando lavadora' };
    }
    // 7) Doblar en una mesa
    const fIn = this._nearest(this.folds.filter((f) => f.input > 0 && this._free(f, r)), r);
    if (fIn) return { type: 'work', work: 'fold', at: { t: 'foldIn', i: fIn.id }, srcRef: fIn, dur: 4, label: 'Doblando ropa' };
    // 8) Clasificar
    if (this.hopper > 0) return { type: 'work', work: 'sort', at: { t: 'hopper' }, dur: 4, label: 'Clasificando' };
    return null;
  }

  _goto(r, pos) {
    r.path = this.nav.path({ x: r.x, z: r.z }, pos) || [pos];
    r.pi = 0;
    r.state = 'move';
  }

  _tickRobot(r, dt) {
    const speed = this.S.robotSpeed * this.mods.robotSpeedMul;
    if (r.state === 'idle') {
      r.wait -= dt;
      if (r.wait > 0) return;
      const expired = r.temp && this.now >= r.expireAt;
      if (expired && r.holder.count === 0) { r.state = 'leaving'; return; }
      const job = expired ? (r.holder.count > 0 ? this._chooseJob(r) : null) : this._chooseJob(r);
      if (!job) {
        r.wait = 0.8; r.task = r.holder.count ? 'Esperando hueco libre' : 'Buscando trabajo';
        if (r.holder.count > 0) {
          r.carryingSince += 0.8;
          if (r.carryingSince > 45) { this.dropToFloor({ t: 'robot', i: r.id }, r.x, r.z); r.carryingSince = 0; }
        }
        return;
      }
      r.carryingSince = 0;
      r.job = job; r.task = job.label;
      if (job.srcRef) job.srcRef.reservedBy = r.id;
      if (job.dstRef) job.dstRef.reservedBy = r.id;
      if (job.type === 'deliver') { job.phase = 'toDst'; this._goto(r, this._posOf(job.dst, r)); }
      else if (job.type === 'haul') { job.phase = 'toSrc'; this._goto(r, this._posOf(job.src, r)); }
      else { job.phase = 'toWork'; this._goto(r, this._posOf(job.at, r)); }
      return;
    }
    if (r.state === 'move') {
      let move = speed * dt;
      while (move > 0 && r.pi < r.path.length) {
        const p = r.path[r.pi];
        const dx = p.x - r.x, dz = p.z - r.z;
        const d = Math.hypot(dx, dz);
        if (d < 1e-4) { r.pi++; continue; }
        const st = Math.min(d, move);
        r.x += (dx / d) * st; r.z += (dz / d) * st;
        r.yaw = Math.atan2(dx, dz);
        move -= st;
        if (st >= d) r.pi++;
      }
      if (r.pi >= r.path.length) { r.state = 'act'; r.actT = 0.7; }
      return;
    }
    if (r.state === 'act') {
      r.actT -= dt;
      const job = r.job;
      if (job && job.type === 'work') {
        if (job.work === 'fold') this.foldWork(job.at.i, dt, 0.6);
        else this.sortWork(dt * 0.6);
        job.dur -= dt;
        if (job.dur > 0) return;
        this._finishJob(r); return;
      }
      if (r.actT > 0) return;
      if (!job) { r.state = 'idle'; return; }
      const me = { t: 'robot', i: r.id };
      if (job.phase === 'toSrc') {
        const got = this.transfer(job.src, me);
        if (job.srcRef && job.srcRef.reservedBy === r.id) job.srcRef.reservedBy = null;
        if (!got) { this._finishJob(r); return; }
        const dst = job.dst && this.space(job.dst, r.holder.kind) > 0 ? job.dst : this._destFor(r.holder.kind, r);
        if (!dst) { this._finishJob(r); return; }
        job.dst = dst; job.phase = 'toDst';
        const st = this._stationOf(dst); if (st) { job.dstRef = st; st.reservedBy = r.id; }
        this._goto(r, this._posOf(dst, r));
        return;
      }
      if (job.phase === 'toDst') {
        let dst = job.dst;
        if (this.space(dst, r.holder.kind) <= 0) dst = this._destFor(r.holder.kind, r);
        if (dst) {
          this.transfer(me, dst);
          if (dst.t === 'washer') {
            const w = this.washers[dst.i];
            const sourceLeft = this.pile + this.bins;
            if (w.state === 'loaded' && (w.load >= this.washerCap * 0.9 || sourceLeft === 0)) { w.detergent = true; this.startWasher(w.id, true); }
          } else if (dst.t === 'dryer') {
            const d = this.dryers[dst.i];
            const wetLeft = this.washers.some((w) => w.state === 'done' || w.state === 'running');
            if (d.state === 'loaded' && (d.load >= this.dryerCap * 0.9 || !wetLeft)) this.startDryer(d.id);
          }
        }
        this._finishJob(r);
      }
    }
  }

  _finishJob(r) {
    this._release(r);
    r.job = null;
    r.state = 'idle';
    r.wait = 0.25;
  }

  // ---------- Bucle ----------
  _tickMachines(dt) {
    const washMul = this.now < this.boosts.washUntil ? this.boosts.washMul : 1;
    if (this.now >= this.boosts.washUntil) this.boosts.washMul = 1;
    const dryMul = this.now < this.boosts.dryUntil ? this.boosts.dryMul : 1;
    if (this.now >= this.boosts.dryUntil) this.boosts.dryMul = 1;
    for (const w of this.washers) {
      if (w.state === 'running') {
        w.t += dt * washMul;
        if (w.t >= w.cycle) {
          w.state = 'done'; w.t = w.cycle; w.detergent = false;
          this.stats.washed += w.load; this.stats.washCycles++;
          const bonus = w.sortedLoad * this.S.coinPerItem * 0.5;
          this.coins += bonus; this.stats.coinsEarned += bonus;
          this.emit('washerDone', w);
        }
      } else if (w.state === 'loaded') {
        w.idleT += dt;
        // Arranque automático de lavadoras llenas con detergente (o dosificador)
        if ((w.detergent || this.mods.autoDetergent) && (w.load >= this.washerCap || w.idleT > 25)) this.startWasher(w.id);
      }
    }
    for (const d of this.dryers) {
      if (d.state === 'running') {
        d.t += dt * dryMul;
        if (d.t >= d.cycle) {
          d.state = 'done'; d.t = d.cycle;
          this.stats.dried += d.load; this.stats.dryCycles++;
          this.emit('dryerDone', d);
        }
      } else if (d.state === 'loaded') {
        d.idleT += dt;
        if (d.load >= this.dryerCap || d.idleT > 20) this.startDryer(d.id);
      }
    }
    if (this.now < this.boosts.foldUntil) for (const f of this.folds) this.foldWork(f.id, dt, 2);
  }

  tick(dt) {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.25);
    this.now += dt;
    this.stats.playTime += dt;
    this._tickMachines(dt);
    for (let i = this.robots.length - 1; i >= 0; i--) {
      const r = this.robots[i];
      if (r.state === 'leaving') {
        this._release(r);
        this.robots.splice(i, 1);
        this.emit('robotRemoved', r);
        continue;
      }
      this._tickRobot(r, dt);
    }
    this._checkObjectives();
  }

  // ---------- Objetivos ----------
  objectiveProgress(o) {
    switch (o.type) {
      case 'stored': return this.stats.stored;
      case 'washCycles': return this.stats.washCycles;
      case 'folded': return this.stats.folded;
      case 'sorted': return this.stats.sorted;
      case 'clear': return this.pending === 0 ? 1 : 0;
      default: return 0;
    }
  }

  get objectivesDone() { return this.objectives.filter((o) => o.done).length; }
  get nextUnlocked() { return this.objectivesDone >= this.level.unlockNextAt; }

  _checkObjectives() {
    for (const o of this.objectives) {
      if (o.done) continue;
      if (this.objectiveProgress(o) >= o.target) {
        o.done = true;
        this.coins += o.reward; this.stats.coinsEarned += o.reward;
        this.emit('objective', o);
        if (this.objectivesDone === this.level.unlockNextAt) this.emit('nextUnlocked', { level: this.level.index + 1 });
      }
    }
    if (!this.completed && this.pending === 0) {
      this.completed = true;
      this.completedAt = this.stats.playTime;
      this.emit('levelComplete', { time: this.stats.playTime });
    }
  }

  // ---------- Contabilidad ----------
  breakdown() {
    const b = { dirty: 0, sorted: 0, wet: 0, dry: 0, folded: 0 };
    b.dirty += this.pile + this.hopper;
    b.sorted += this.bins;
    for (const w of this.washers) {
      if (w.state === 'done') b.wet += w.load;
      else { b.sorted += w.sortedLoad; b.dirty += w.load - w.sortedLoad; }
    }
    for (const d of this.dryers) { if (d.state === 'done') b.dry += d.load; else b.wet += d.load; }
    for (const f of this.folds) { b.dry += f.input; b.folded += f.output; }
    const holders = [this.hands, ...this.carts.map((c) => c.holder), ...this.robots.map((r) => r.holder)];
    for (const h of holders) if (h.count) b[h.kind] += h.count;
    for (const f of this.floor) b[f.kind] += f.count;
    return b;
  }

  audit() {
    const b = this.breakdown();
    const inSystem = KINDS.reduce((s, k) => s + b[k], 0);
    const accounted = inSystem + this.stored;
    return { ok: accounted === this.introduced && inSystem === this.pending, introduced: this.introduced, accounted, pending: this.pending, inSystem, b };
  }

  // ---------- Guardado ----------
  toJSON() {
    return {
      v: 1, now: this.now, owned: this.owned, coins: this.coins, detergentDoses: this.detergentDoses,
      introduced: this.introduced, pile: this.pile, hopper: this.hopper, bins: this.bins, stored: this.stored,
      nextId: this.nextId,
      washers: this.washers.map((w) => ({ state: w.state, load: w.load, sortedLoad: w.sortedLoad, detergent: w.detergent, t: w.t, cycle: w.cycle })),
      dryers: this.dryers.map((d) => ({ state: d.state, load: d.load, t: d.t, cycle: d.cycle })),
      folds: this.folds.map((f) => ({ input: f.input, output: f.output })),
      carts: this.carts.map((c) => ({ x: c.x, z: c.z, yaw: c.yaw, h: c.holder.toJSON() })),
      hands: this.hands.toJSON(),
      robots: this.robots.map((r) => ({ id: r.id, name: r.name, temp: r.temp, owner: r.owner, left: r.temp ? Math.max(0, r.expireAt - this.now) : -1, x: r.x, z: r.z, h: r.holder.toJSON() })),
      floor: this.floor.map((f) => ({ id: f.id, x: f.x, z: f.z, kind: f.kind, count: f.count })),
      boosts: this.boosts, stats: this.stats,
      objectives: this.objectives.map((o) => o.done),
      completed: this.completed, completedAt: this.completedAt,
    };
  }

  load(s) {
    if (!s || s.v !== 1) return;
    this.now = s.now || 0;
    this.owned = s.owned || {};
    this.mods = computeMods(this.owned);
    this.coins = s.coins || 0;
    this.detergentDoses = s.detergentDoses | 0;
    this.introduced = s.introduced; this.pile = s.pile; this.hopper = s.hopper; this.bins = s.bins; this.stored = s.stored;
    this.nextId = s.nextId || 1;
    const sw = this.level.startMachines.washers + this.mods.extraWashers;
    s.washers?.forEach((o, i) => { const w = this.washers[i]; if (!w) return; Object.assign(w, o); w.active = i < sw; });
    const sd = this.level.startMachines.dryers + this.mods.extraDryers;
    s.dryers?.forEach((o, i) => { const d = this.dryers[i]; if (!d) return; Object.assign(d, o); d.active = i < sd; });
    s.folds?.forEach((o, i) => { if (this.folds[i]) Object.assign(this.folds[i], o); });
    s.carts?.forEach((o, i) => { const c = this.carts[i]; if (!c) return; c.x = o.x; c.z = o.z; c.yaw = o.yaw || 0; c.holder.load(o.h); });
    this.hands.load(s.hands);
    this.robots = [];
    for (const o of s.robots || []) {
      const r = this._addRobot(o.temp, o.left, o.owner);
      r.id = o.id; r.name = o.name; r.x = o.x; r.z = o.z; r.holder.load(o.h);
    }
    this.floor = (s.floor || []).map((f) => ({ ...f }));
    this.boosts = { ...this.boosts, ...(s.boosts || {}) };
    this.stats = { ...this.stats, ...(s.stats || {}) };
    (s.objectives || []).forEach((d, i) => { if (this.objectives[i]) this.objectives[i].done = !!d; });
    this.completed = !!s.completed; this.completedAt = s.completedAt ?? null;
    // Reparación defensiva: si algo no cuadra, se corrige el montón para conservar el total.
    const a = this.audit();
    if (!a.ok) this.pile = Math.max(0, this.pile + (this.introduced - a.accounted));
  }
}
