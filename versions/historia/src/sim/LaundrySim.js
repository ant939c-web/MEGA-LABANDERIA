// Simulación EXACTA de la lavandería. No depende de Three.js: es lógica pura,
// se prueba con node:test. Todas las cantidades son enteros y se conservan:
//   introducidas = montones + cinta + lo que llevan jugador/robots + lavadas.
//
// Mecánica: la ropa sucia está repartida en montones por toda la lavandería
// (y llega por la cinta transportadora, camiones y regalos). El jugador (y los
// robots) la recogen y la meten en las lavadoras, que arrancan solas. Cada
// prenda depositada en una lavadora cuenta al instante como lavada.

import { washerAccess, beltGeometry, beltPoint, beltNearest, blockedZones, pileRadiusFor, FLOOR_FULL } from './levels.js';
import { UPGRADE_INDEX, TRANSPORT, upgradeCost, computeMods } from './upgrades.js';

export class Holder {
  constructor(capFn) { this.capFn = capFn; this.count = 0; }
  get cap() { return Math.max(1, Math.floor(this.capFn())); }
  get space() { return Math.max(0, this.cap - this.count); }
  toJSON() { return this.count; }
  load(v) { this.count = Math.max(0, Math.floor(Number(typeof v === 'object' && v ? v.count : v) || 0)); }
}

const ROBOT_NAMES = ['LAVATRÓN', 'ESPUMÍN', 'CENTRIFUGATOR', 'RECOGE-3000', 'CARGADOR', 'BURBUJA', 'JABONCITO', 'TAMBOR-X', 'R2-LAVA', 'PELUSA', 'VAPORÍN', 'MONTACARGAS'];
const MAX_PILES = 140;

/** Factor de tamaño de un montón: volumen ∝ prendas. */
export function pileFactor(p) {
  if (p.count <= 0) return 0;
  return Math.min(1.75, Math.max(0.06, Math.cbrt(p.count / p.base)));
}
export function pileRadius(p, f = pileFactor(p)) { return f <= 0 ? 0 : p.R * (0.3 + 0.7 * Math.min(f, 1)) * (f > 1 ? Math.pow(f, 0.6) : 1); }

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
    this.introduced = level.startClothes;
    this.washed = 0;
    this.nextId = 1;
    this.zones = blockedZones(level);
    this.piles = level.piles.map((p) => this._mkPile(p.x, p.z, p.count, { R: p.r, H: p.h, role: p.role, base: p.count }));
    // alfombra de ropa del suelo (celdas de 2×2 m con un contador exacto cada una)
    const f = level.floor || { C: 2, nx: 0, nz: 0, x0: 0, z0: 0, mask: [], counts: [] };
    this.floor = { C: f.C, nx: f.nx, nz: f.nz, x0: f.x0, z0: f.z0, mask: f.mask, counts: f.counts.slice(), version: 0 };
    this.washers = level.washers.map((p, i) => ({
      id: i, x: p.x, z: p.z, rot: p.rot, access: washerAccess(p),
      active: i < level.startWashers, state: 'idle', load: 0, t: 0, cycle: 1, fillT: 0, foamUntil: 0, foamStart: 0, reservedBy: null, lastBy: null,
    }));
    this.beltGeo = beltGeometry(level.belt);
    this.belt = { items: [], speed: this.S.beltSpeed };
    this.hands = new Holder(() => this.armCap);
    this.carrier = { tier: 0, attached: true, x: level.spawn.x, z: level.spawn.z - 1.5, yaw: 0, holder: new Holder(() => this.carrierCap) };
    this.robots = [];
    this.foamZones = [];
    this.boosts = { washUntil: 0, washMul: 1 };
    this.stats = {
      washed: 0, washCycles: 0, picked: 0, beltPicked: 0, pilesCleared: 0, added: 0, trucks: 0, truckClothes: 0,
      beltAdded: 0, beltOverflow: 0, foams: 0, giftWashed: 0, robotsSpawned: 0, robotWashed: 0, playTime: 0, coinsEarned: 0,
    };
    this.objectives = level.objectives.map((o) => ({ ...o, done: false }));
    this.completed = false;
    this.completedAt = null;
    // MODO HISTORIA: cuota del capítulo, entregas de clientes y encargos urgentes
    const st = level.story;
    this.story = st ? {
      quota: st.quota, arriveLeft: st.arrive, deliveries: 0,
      nextDelivery: st.deliveryEvery * 0.8, every: st.deliveryEvery,
      rush: null, rushNext: st.rush ? st.rush.every * 0.6 : Infinity, hist: [],
    } : null;
    Object.assign(this.stats, { repairs: 0, breakdowns: 0, rushDone: 0, rushFailed: 0, deliveries: 0 });
    if (saved) this.load(saved);
    this._syncRobots();
  }

  // ---------- Eventos ----------
  on(fn) { this.listeners.push(fn); return () => { this.listeners = this.listeners.filter((f) => f !== fn); }; }
  emit(type, data) { for (const fn of this.listeners) fn(type, data); }

  // ---------- Capacidades ----------
  get washerCap() { return Math.floor(this.S.washerCap * this.mods.capMul); }
  get armCap() { return Math.floor(this.S.armCap * this.mods.armMul); }
  get transport() { return TRANSPORT[this.carrier.tier]; }
  get carrierCap() { return this.carrier.tier ? Math.floor(TRANSPORT[this.carrier.tier].cap * this.S.transportMul * this.mods.carryMul) : 0; }
  get robotCap() { return Math.floor(this.S.robotCap * this.mods.robotCapMul); }
  get pending() { return this.introduced - this.washed; }
  get beltCount() { let n = 0; for (const it of this.belt.items) n += it.n; return n; }
  get beltCap() { return this.S.beltCap; }
  get pileTotal() { let n = this.floorTotal; for (const p of this.piles) n += p.count; return n; }
  get floorTotal() { let n = 0; for (const c of this.floor.counts) n += c; return n; }

  // ---------- Ropa por el suelo ----------
  floorCell(x, z) {
    const F = this.floor;
    const i = Math.floor((x - F.x0) / F.C), j = Math.floor((z - F.z0) / F.C);
    if (i < 0 || j < 0 || i >= F.nx || j >= F.nz) return -1;
    return j * F.nx + i;
  }
  floorCellCenter(c, out = { x: 0, z: 0 }) {
    const F = this.floor;
    out.x = F.x0 + ((c % F.nx) + 0.5) * F.C; out.z = F.z0 + (Math.floor(c / F.nx) + 0.5) * F.C;
    return out;
  }
  /** Prendas del suelo a menos de `radius` m de (x, z). */
  floorNear(x, z, radius = 1.6) {
    const F = this.floor, cc = { x: 0, z: 0 };
    let n = 0;
    const r = Math.ceil(radius / F.C) + 1;
    const ci = Math.floor((x - F.x0) / F.C), cj = Math.floor((z - F.z0) / F.C);
    for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
      if (i < 0 || j < 0 || i >= F.nx || j >= F.nz) continue;
      const c = j * F.nx + i;
      if (!F.counts[c]) continue;
      this.floorCellCenter(c, cc);
      if (Math.hypot(cc.x - x, cc.z - z) <= radius + F.C * 0.7) n += F.counts[c];
    }
    return n;
  }
  /** Quita hasta n prendas del suelo alrededor de (x, z), de la celda más cercana hacia fuera. */
  _takeFloor(x, z, n, radius = 1.6) {
    const F = this.floor, cc = { x: 0, z: 0 };
    const r = Math.ceil(radius / F.C) + 1;
    const ci = Math.floor((x - F.x0) / F.C), cj = Math.floor((z - F.z0) / F.C);
    const cells = [];
    for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
      if (i < 0 || j < 0 || i >= F.nx || j >= F.nz) continue;
      const c = j * F.nx + i;
      if (!F.counts[c]) continue;
      this.floorCellCenter(c, cc);
      const d = Math.hypot(cc.x - x, cc.z - z);
      if (d <= radius + F.C * 0.7) cells.push([d, c]);
    }
    cells.sort((a, b) => a[0] - b[0]);
    let left = n;
    for (const [, c] of cells) { const k = Math.min(left, F.counts[c]); F.counts[c] -= k; left -= k; if (!left) break; }
    if (left < n) F.version++;
    return n - left;
  }
  /**
   * Reparte n prendas por el suelo en cualquier sitio libre (no sólo en montañas):
   * prefiere el piso que aún se ve, hasta taparlo. Devuelve las caídas [{x, z, n}].
   */
  floorScatter(n, rand = Math.random) {
    const F = this.floor;
    n = Math.max(0, Math.floor(n));
    if (!n || !F.counts.length) return [];
    const N = F.counts.length;
    // buffers reutilizados: esto se llama en avalanchas de cientos de regalos por segundo
    if (!this._fs || this._fs.w.length !== N) this._fs = { w: new Float32Array(N), cum: new Float64Array(N), under: new Uint8Array(N) };
    const { w: wOf, cum, under } = this._fs;
    // celdas tapadas por montañas vivas: sólo se recorren las celdas cercanas a cada montón
    under.fill(0);
    for (const p of this.piles) {
      if (!(p.count > 0)) continue;
      const rr = pileRadius(p) * 0.8;
      if (rr <= 0) continue;
      const i0 = Math.max(0, Math.floor((p.x - rr - F.x0) / F.C)), i1 = Math.min(F.nx - 1, Math.floor((p.x + rr - F.x0) / F.C));
      const j0 = Math.max(0, Math.floor((p.z - rr - F.z0) / F.C)), j1 = Math.min(F.nz - 1, Math.floor((p.z + rr - F.z0) / F.C));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const dx = F.x0 + (i + 0.5) * F.C - p.x, dz = F.z0 + (j + 0.5) * F.C - p.z;
        if (dx * dx + dz * dz < rr * rr) under[j * F.nx + i] = 1;
      }
    }
    let tot = 0, cands = 0;
    for (let c = 0; c < N; c++) {
      let w = 0;
      if (F.mask[c] && !under[c]) {
        // peso: mucho más donde se ve el suelo; las celdas ya tapadas siguen recibiendo algo (se apila)
        const fill = F.counts[c] / FLOOR_FULL;
        w = fill < 1 ? 1.2 - fill : 0.12;
        cands++;
      }
      wOf[c] = w; tot += w; cum[c] = tot;
    }
    if (!cands) return [];
    const drops = Math.max(1, Math.min(cands, 60, Math.ceil(n / 60)));
    const cc = { x: 0, z: 0 };
    const out = [];
    let left = n;
    const nb = [];
    for (let d = 0; d < drops; d++) {
      // zona de caída al azar ∝ peso (búsqueda binaria en el acumulado)
      const r = rand() * tot;
      let lo = 0, hi = N - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < r) lo = m + 1; else hi = m; }
      let pick = lo;
      while (pick < N - 1 && !wOf[pick]) pick++;
      if (!wOf[pick]) { pick = lo; while (pick > 0 && !wOf[pick]) pick--; }
      const k = d === drops - 1 ? left : Math.floor(n / drops);
      if (k <= 0) continue;
      left -= k;
      // la ropa se desparrama: celda central + vecinas (más a las que aún dejan ver el piso)
      const pi = pick % F.nx, pj = Math.floor(pick / F.nx);
      const spread = k > 600 ? 2 : 1;
      nb.length = 0;
      let nw = 0;
      for (let j = pj - spread; j <= pj + spread; j++) for (let i = pi - spread; i <= pi + spread; i++) {
        if (i < 0 || j < 0 || i >= F.nx || j >= F.nz) continue;
        const c = j * F.nx + i;
        if (!wOf[c]) continue;
        const w = wOf[c] * (c === pick ? 2.5 : 1 / (1 + Math.hypot(i - pi, j - pj)));
        nb.push(c, w); nw += w;
      }
      let given = 0;
      for (let q = 0; q < nb.length; q += 2) {
        const g = q === nb.length - 2 ? k - given : Math.floor(k * nb[q + 1] / nw);
        F.counts[nb[q]] += g; given += g;
      }
      this.floorCellCenter(pick, cc);
      out.push({ x: cc.x + (rand() - 0.5) * F.C, z: cc.z + (rand() - 0.5) * F.C, n: k, cell: pick });
    }
    F.version++;
    return out;
  }
  get usingCarrier() { return this.carrier.tier > 0 && this.carrier.attached; }
  /** Contenedor activo del jugador: el transporte si lo lleva, si no las manos. */
  get playerSlot() { return this.usingCarrier ? { t: 'carrier' } : { t: 'hands' }; }
  get playerLoad() { return this.usingCarrier ? this.carrier.holder : this.hands; }
  /** Prendas por segundo al recoger/descargar manteniendo E. */
  // Modo Historia: el ritmo crece más despacio que la capacidad (llenar un contenedor
  // gigante lleva su tiempo; con las manos es casi inmediato)
  pickRate(holder = this.playerLoad) { return Math.max(25, 3.2 * Math.pow(holder.cap, 0.62)) * this.mods.pickMul * (this.S.diffPick || 1); }
  get moveMul() { return this.mods.moveMul * (this.S.diffMove || 1) * (this.usingCarrier ? this.transport.speed : 1); }
  /** La carga frena: brazos o transporte llenos = más lento (la Faja lumbar lo reduce). */
  carrySlow(holder = this.playerLoad) {
    const k = (this.S.slow || 0) * this.mods.slowMul;
    if (!k || !holder.count) return 1;
    return Math.max(0.4, 1 - k * Math.pow(Math.min(1, holder.count / holder.cap), 1.3));
  }
  /** Monedas por prenda lavada. */
  get coinPerItem() { return this.S.coinPerItem * this.mods.coinMul; }

  // ---------- Montones ----------
  _mkPile(x, z, count, { R, H, role = 'drop', base, kind = 'mixed', owner = null } = {}) {
    const b = Math.max(40, Math.floor(base ?? count));
    const r = R ?? pileRadiusFor(b);
    const p = {
      id: this.nextId++, x, z, R: r, H: H ?? Math.min(this.level.height - 0.8, r * 0.9), base: b,
      count: Math.max(0, Math.floor(count)), role, kind, owner, seed: (this.nextId * 2654435761) >>> 0, born: this.now,
    };
    return p;
  }

  pile(id) { return this.piles.find((p) => p.id === id); }
  pileRadius(p) { return pileRadius(p); }
  pilePeak(p) { const f = pileFactor(p); return Math.min(this.level.height - 0.4, p.H * f); }

  /** Punto del borde del montón más cercano a `from`. */
  pileAccess(p, from) {
    const r = pileRadius(p) + 0.45;
    const dx = from.x - p.x, dz = from.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    return { x: p.x + (dx / d) * r, z: p.z + (dz / d) * r };
  }

  /** Busca un hueco libre para un montón nuevo de radio r. */
  findFreeSpot(r, near = null, tries = 240, rand = Math.random) {
    // primero con separación normal; si la lavandería está muy llena, se admite que
    // toque a otros montones (las zonas de paso se respetan SIEMPRE con el radio real)
    return this._freeSpot(r, near, tries, rand, 1) || this._freeSpot(r, near, tries >> 1, rand, 0.35);
  }

  _freeSpot(r, near, tries, rand, gap) {
    const [W, D] = this.level.size;
    const hit = (zn, x, z, rad) => { const cx = Math.max(zn.minX, Math.min(x, zn.maxX)), cz = Math.max(zn.minZ, Math.min(z, zn.maxZ)); return Math.hypot(x - cx, z - cz) < rad; };
    for (let k = 0; k < tries; k++) {
      let x, z;
      if (near && k < tries / 2) { const a = rand() * Math.PI * 2, d = near.r + rand() * 8; x = near.x + Math.cos(a) * d; z = near.z + Math.sin(a) * d; }
      else { x = (rand() - 0.5) * (W - 2 * r - 2); z = (rand() - 0.5) * (D - 2 * r - 2); }
      if (Math.abs(x) > W / 2 - r - 0.6 || Math.abs(z) > D / 2 - r - 0.6) continue;
      let ok = true;
      for (const zn of this.zones) if (hit(zn, x, z, r + 0.2)) { ok = false; break; }
      if (ok) for (const p of this.piles) if (p.count > 0 && Math.hypot(p.x - x, p.z - z) < (pileRadius(p) + r) * gap + 0.6 * gap) { ok = false; break; }
      if (ok) return { x, z };
    }
    return null;
  }

  _takePile(p, n) {
    const k = Math.min(n, p.count);
    if (k <= 0) return 0;
    p.count -= k;
    if (p.count === 0) {
      this.stats.pilesCleared++;
      this.emit('pileCleared', p);
      // los montones pequeños creados al soltar ropa desaparecen del todo
      if (p.role === 'drop' || p.role === 'foam' || p.role === 'gift') this.piles = this.piles.filter((q) => q !== p);
    }
    return k;
  }

  // ---------- Transferencias ----------
  _holderOf(s) {
    if (s.t === 'hands') return this.hands;
    if (s.t === 'carrier') return this.carrier.holder;
    if (s.t === 'robot') return this._robot(s.i)?.holder;
    return null;
  }

  /** Recoge del montón `pileId` hacia `to` (manos, transporte o robot). */
  pickFromPile(pileId, to, max = Infinity) {
    const p = this.pile(pileId);
    const h = this._holderOf(to);
    if (!p || !h) return 0;
    const n = Math.floor(Math.min(max, h.space, p.count));
    if (n <= 0) return 0;
    this._takePile(p, n);
    h.count += n;
    this.stats.picked += n;
    this.emit('pick', { pile: p, n, to });
    return n;
  }

  /** Recoge la ropa regada por el suelo alrededor de (x, z). */
  pickFromFloor(x, z, radius, to, max = Infinity) {
    const h = this._holderOf(to);
    if (!h) return 0;
    const want = Math.floor(Math.min(max, h.space));
    if (want <= 0) return 0;
    const got = this._takeFloor(x, z, want, radius);
    if (!got) return 0;
    h.count += got;
    this.stats.picked += got;
    this.emit('pick', { pile: null, floor: true, n: got, to });
    return got;
  }

  /** Recoge de la cinta cerca de (x, z). */
  pickFromBelt(x, z, radius, to, max = Infinity) {
    const h = this._holderOf(to);
    if (!h) return 0;
    let want = Math.floor(Math.min(max, h.space));
    if (want <= 0) return 0;
    const near = beltNearest(this.beltGeo, x, z);
    if (near.d > radius + this.beltGeo.width / 2) return 0;
    let got = 0;
    // primero lo que está más cerca a lo largo de la cinta
    const items = this.belt.items.filter((it) => it.s >= 0 && Math.abs(it.s - near.s) < radius + 1.5).sort((a, b) => Math.abs(a.s - near.s) - Math.abs(b.s - near.s));
    for (const it of items) {
      if (want <= 0) break;
      const k = Math.min(want, it.n);
      it.n -= k; want -= k; got += k;
    }
    if (got) {
      this.belt.items = this.belt.items.filter((it) => it.n > 0);
      h.count += got;
      this.stats.picked += got; this.stats.beltPicked += got;
      this.emit('beltPick', { n: got, s: near.s, to });
    }
    return got;
  }

  /** Lo que hay al alcance en la cinta cerca de (x, z). */
  beltAvailableNear(x, z, radius) {
    const near = beltNearest(this.beltGeo, x, z);
    if (near.d > radius + this.beltGeo.width / 2) return 0;
    let n = 0;
    for (const it of this.belt.items) if (it.s >= 0 && Math.abs(it.s - near.s) < radius + 1.5) n += it.n;
    return n;
  }

  washerSpace(i) {
    const w = this.washers[i];
    if (!w || !w.active || w.broken || w.state === 'running' || this.now < w.foamUntil) return 0;
    return Math.max(0, this.washerCap - w.load);
  }

  /** Mete ropa en una lavadora. Cuenta como lavada al instante y la lavadora arranca sola. */
  depositToWasher(i, from, max = Infinity, by = null) {
    const h = this._holderOf(from);
    const w = this.washers[i];
    if (!h || !w) return 0;
    const n = Math.floor(Math.min(max, h.count, this.washerSpace(i)));
    if (n <= 0) return 0;
    h.count -= n;
    w.load += n;
    w.lastBy = by;
    if (w.state === 'idle') w.state = 'filling';
    w.fillT = 2.4;
    w.idle = 0;
    this.washed += n;
    this.stats.washed += n;
    const c = n * this.coinPerItem; this.coins += c; this.stats.coinsEarned += c;
    if (from.t === 'robot') this.stats.robotWashed += n;
    this.emit('deposit', { washer: w, n, from, by });
    if (w.load >= this.washerCap) this._startWasher(w);
    return n;
  }

  _startWasher(w) {
    if (w.state === 'running' || w.load <= 0) return false;
    w.state = 'running';
    w.t = 0;
    w.cycle = Math.max(4, this.S.washTime * this.mods.washTimeMul * (0.45 + 0.55 * Math.min(1, w.load / this.washerCap)));
    this.emit('washerStart', w);
    return true;
  }

  /** Suelta lo que lleva `from` en el suelo (se fusiona con un montón cercano). */
  dropToFloor(from, x, z) {
    const h = this._holderOf(from);
    if (!h || !h.count) return 0;
    const n = h.count;
    h.count = 0;
    let target = null;
    for (const p of this.piles) if (p.count > 0 && Math.hypot(p.x - x, p.z - z) < pileRadius(p) + 1.2) { target = p; break; }
    if (target) target.count += n;
    else {
      const p = this._mkPile(x, z, n, { role: 'drop', base: Math.max(n, 150) });
      this.piles.push(p);
      this.emit('pileAdded', p);
    }
    this.emit('drop', { n, x, z });
    return n;
  }

  // ---------- Transporte ----------
  /** Aparca el transporte donde está (el jugador vuelve a usar las manos). */
  parkCarrier() {
    const c = this.carrier;
    if (!c.tier || !c.attached) return false;
    c.attached = false;
    this.emit('carrier', { attached: false });
    return true;
  }

  /** Vuelve a coger el transporte; lo que se lleva en las manos pasa a él. */
  attachCarrier() {
    const c = this.carrier;
    if (!c.tier || c.attached) return false;
    const n = Math.min(this.hands.count, c.holder.space);
    if (this.hands.count - n > 0) return false; // no cabe lo que llevas
    this.hands.count -= n;
    c.holder.count += n;
    c.attached = true;
    this.emit('carrier', { attached: true, moved: n });
    return true;
  }

  // ---------- Mejoras ----------
  get chapter() { return this.level.chapter ?? this.level.index; }
  upgradeCost(id) { return upgradeCost(UPGRADE_INDEX[id], this.owned[id] || 0); }
  upgradeMax(id) { return UPGRADE_INDEX[id].max(this.level, this.chapter); }
  upgradeLocked(id) { const u = UPGRADE_INDEX[id]; return !!u && (u.from || 0) > this.chapter; }
  canBuy(id) {
    const u = UPGRADE_INDEX[id];
    if (!u || this.upgradeLocked(id)) return false;
    return (this.owned[id] || 0) < this.upgradeMax(id) && this.coins >= this.upgradeCost(id);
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
    const want = this.level.startWashers + this.mods.extraWashers;
    this.washers.forEach((w, i) => {
      const a = i < want;
      if (a && !w.active) { w.active = true; this.emit('machineAdded', w); }
    });
    if (this.mods.transport > this.carrier.tier) {
      this.carrier.tier = this.mods.transport;
      this.carrier.attached = true;
      this.emit('transportUpgraded', { tier: this.carrier.tier });
    }
    this.belt.speed = this.S.beltSpeed * this.mods.beltMul;
    this._syncRobots();
  }

  // ---------- Acciones de regalos (seguidores) ----------
  /**
   * Añade ropa sucia. opts: { pileId, newPile, x, z, kind, truck, owner, role }
   * Por defecto reparte entre hacer crecer una montaña existente o crear una nueva.
   */
  addClothes(n, opts = {}) {
    n = Math.max(0, Math.floor(n));
    if (!n) return { n: 0, pile: null };
    if (opts.scatter) {
      // cae en cualquier parte del suelo, no en una montaña concreta
      const drops = this.floorScatter(n);
      if (drops.length) {
        this.introduced += n;
        this.stats.added += n;
        this.emit('clothesAdded', { n, pile: null, drops, ...opts });
        return { n, pile: null, drops };
      }
    }
    let p = opts.pileId != null ? this.pile(opts.pileId) : null;
    if (!p && opts.truck) p = this.piles.find((q) => q.role === 'dock');
    if (!p && (opts.newPile || (opts.newPile !== false && Math.random() < 0.5)) && this.piles.length < MAX_PILES) {
      const r = pileRadiusFor(n);
      const spot = opts.x != null ? { x: opts.x, z: opts.z } : this.findFreeSpot(Math.min(r, 7));
      if (spot) {
        p = this._mkPile(spot.x, spot.z, 0, { role: opts.role || 'gift', base: Math.max(n, 400), kind: opts.kind || 'mixed', owner: opts.owner || null });
        this.piles.push(p);
        this.emit('pileAdded', p);
      }
    }
    if (!p) {
      // crece una montaña existente (más probable cuanto más grande), pero sólo las
      // que, ya crecidas, no tapan el acceso a una lavadora
      const live = this.piles.filter((q) => q.role !== 'scatter' && q.role !== 'drop');
      const roomy = live.filter((q) => this._growClearance(q, n) >= 0);
      if (!roomy.length && this.piles.length < MAX_PILES) {
        const spot = this.findFreeSpot(Math.min(pileRadiusFor(n), 7));
        if (spot) {
          p = this._mkPile(spot.x, spot.z, 0, { role: opts.role || 'gift', base: Math.max(n, 400), kind: opts.kind || 'mixed', owner: opts.owner || null });
          this.piles.push(p);
          this.emit('pileAdded', p);
        }
      }
      if (!p && roomy.length) {
        let tot = 0; for (const q of roomy) tot += q.base;
        let r = Math.random() * tot;
        p = roomy[0];
        for (const q of roomy) { r -= q.base; if (r <= 0) { p = q; break; } }
      }
      if (!p) {
        // todo lleno: la montaña que más margen deja
        const pool = live.length ? live : this.piles;
        p = pool.reduce((b, q) => (!b || this._growClearance(q, n) > this._growClearance(b, n) ? q : b), null);
      }
    }
    p.count += n;
    if (opts.kind === 'boxers' && p.kind === 'mixed' && p.count === n) p.kind = 'boxers';
    this.introduced += n;
    this.stats.added += n;
    if (opts.truck) { this.stats.trucks++; this.stats.truckClothes += n; }
    this.emit('clothesAdded', { n, pile: p, ...opts });
    return { n, pile: p };
  }

  /** Cae ropa en la cinta transportadora. Si se llena, se desborda en un montón junto a la tolva. */
  /** Margen (m) entre la montaña `q` crecida con `n` prendas y el acceso a las lavadoras. */
  _growClearance(q, n) {
    const r = pileRadius({ ...q, count: q.count + n });
    let m = Infinity;
    for (const z of this.zones) {
      if (!z.access) continue;
      const dx = Math.max(z.minX - q.x, 0, q.x - z.maxX), dz = Math.max(z.minZ - q.z, 0, q.z - z.maxZ);
      m = Math.min(m, Math.hypot(dx, dz) - r);
    }
    return m;
  }

  addToBelt(n, owner = null) {
    n = Math.max(0, Math.floor(n));
    if (!n) return { onBelt: 0, spill: 0 };
    const space = Math.max(0, this.beltCap - this.beltCount);
    const onBelt = Math.min(n, space);
    const spill = n - onBelt;
    this.introduced += onBelt;
    this.stats.added += onBelt;
    this.stats.beltAdded += onBelt;
    if (onBelt) {
      const lumps = Math.min(48, Math.max(3, Math.ceil(onBelt / 80)));
      const per = Math.floor(onBelt / lumps);
      let rest = onBelt - per * lumps;
      let s = Math.min(0, ...this.belt.items.map((it) => it.s - 0.6), 0);
      for (let i = 0; i < lumps; i++) {
        const k = per + (rest > 0 ? 1 : 0); if (rest > 0) rest--;
        if (k > 0) this.belt.items.push({ id: this.nextId++, s, n: k, seed: Math.random(), owner });
        s -= 0.6;
      }
      this.belt.items.sort((a, b) => b.s - a.s);
    }
    let spillPile = null;
    if (spill) {
      spillPile = this.piles.find((p) => p.role === 'spill');
      if (!spillPile) {
        const g = this.beltGeo, a = g.pts[0], s0 = g.segs[0];
        const x = a.x - s0.dz * 4.5, z = a.z + s0.dx * 4.5;
        spillPile = this._mkPile(x, z, 0, { role: 'spill', base: Math.max(spill, 2000), R: 3.5, H: 3.2 });
        this.piles.push(spillPile);
        this.emit('pileAdded', spillPile);
      }
      spillPile.count += spill;
      this.introduced += spill;
      this.stats.added += spill;
      this.stats.beltOverflow += spill;
    }
    this.emit('beltAdded', { n, onBelt, spill, owner, spillPile });
    return { onBelt, spill, spillPile };
  }

  /** Lavado mágico: retira `n` prendas de las montañas (las más grandes primero). */
  washInstant(n, by = null) {
    n = Math.max(0, Math.floor(n));
    let left = n;
    const parts = [];
    let guard = 0;
    while (left > 0 && guard++ < 200) {
      let best = null;
      for (const p of this.piles) if (p.count > 0 && (!best || p.count > best.count)) best = p;
      if (!best) break;
      const k = Math.min(left, best.count, Math.max(1, Math.ceil(n / 3)));
      this._takePile(best, k);
      left -= k;
      const prev = parts.find((q) => q.pile === best);
      if (prev) prev.n += k; else parts.push({ pile: best, n: k });
    }
    // después, la ropa regada por el suelo
    if (left > 0) {
      const F = this.floor, cc = { x: 0, z: 0 };
      for (let c = 0; c < F.counts.length && left > 0; c++) {
        if (!F.counts[c]) continue;
        const k = Math.min(left, F.counts[c]);
        F.counts[c] -= k; left -= k;
        this.floorCellCenter(c, cc);
        if (parts.length < 40) parts.push({ pile: null, x: cc.x, z: cc.z, n: k });
      }
      F.version++;
    }
    // si no queda nada en los montones, también de la cinta
    if (left > 0) for (const it of this.belt.items) { const k = Math.min(left, it.n); it.n -= k; left -= k; if (!left) break; }
    this.belt.items = this.belt.items.filter((it) => it.n > 0);
    const done = n - left;
    if (done > 0) {
      this.washed += done;
      this.stats.washed += done;
      this.stats.giftWashed += done;
      this.emit('washInstant', { n: done, parts, by });
    }
    return { n: done, parts };
  }

  /** Termina al instante todos los ciclos y deja las lavadoras listas. */
  finishCycles() {
    let loads = 0;
    for (const w of this.washers) if (w.state === 'running') { w.t = w.cycle; loads += w.load; }
    for (const w of this.washers) if (w.state === 'filling') { this._startWasher(w); w.t = w.cycle; loads += w.load; }
    this._tickMachines(0);
    for (const w of this.washers) w.foamUntil = Math.min(w.foamUntil, this.now);
    this.boostWashers(1.5, 20);
    this.emit('finishCycles', { loads });
    return loads;
  }

  boostWashers(mul = 2, seconds = 60) {
    this.boosts.washUntil = Math.max(this.boosts.washUntil, this.now) + seconds;
    this.boosts.washMul = Math.max(this.boosts.washMul === 1 ? 1 : this.boosts.washMul, mul);
    this.emit('boostWashers', { mul, seconds });
  }

  /**
   * ¡Explosión de espuma! Una lavadora revienta: queda fuera de servicio un rato,
   * escupe `spill` prendas empapadas en un montón nuevo y el suelo se cubre de
   * espuma resbaladiza (te mueves más despacio), que desaparece poco a poco.
   */
  foamExplosion(spill = 5000, owner = null, washerIndex = null, seconds = 30, warn = 0) {
    const act = this.washers.filter((w) => w.active && this.now >= w.foamUntil);
    const pool = act.length ? act : this.washers.filter((w) => w.active);
    if (!pool.length) return null;
    const w = washerIndex != null && this.washers[washerIndex]?.active ? this.washers[washerIndex] : pool[Math.floor(Math.random() * pool.length)];
    // `warn` segundos de aviso (alarma + vibración) antes de reventar
    warn = Math.max(0, Math.min(6, warn));
    w.foamStart = this.now + warn;
    w.foamUntil = this.now + warn + Math.min(seconds, 25);
    const fx = Math.sin(w.rot), fz = Math.cos(w.rot);
    const zone = { id: this.nextId++, x: w.x + fx * 6, z: w.z + fz * 6, r: 10, t0: this.now + warn, until: this.now + warn + seconds, washer: w.id };
    this.foamZones.push(zone);
    // montón empapado a un lado del frente (sin tapar el acceso)
    const sx = -fz, sz = fx;
    let px = w.x + fx * 7 + sx * 4.5, pz = w.z + fz * 7 + sz * 4.5;
    const [W, D] = this.level.size;
    px = Math.max(-W / 2 + 3, Math.min(W / 2 - 3, px)); pz = Math.max(-D / 2 + 3, Math.min(D / 2 - 3, pz));
    const res = this.addClothes(spill, { newPile: true, x: px, z: pz, role: 'foam', kind: 'foam', owner });
    this.stats.foams++;
    this.emit('foam', { washer: w, zone, pile: res.pile, n: res.n, owner });
    return { washer: w, zone, pile: res.pile, n: res.n };
  }

  /** Multiplicador de velocidad del jugador por la espuma en (x, z). */
  foamSlow(x, z) {
    let m = 1;
    for (const f of this.foamZones) {
      if (this.now < f.t0) continue;
      const k = Math.max(0, 1 - (this.now - f.t0) / (f.until - f.t0));
      if (Math.hypot(x - f.x, z - f.z) < f.r * (0.6 + 0.4 * k)) m = Math.min(m, 1 - 0.4 * k);
    }
    return m;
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
      state: 'idle', path: [], pi: 0, actT: 0, job: null, wait: 0, stuck: 0,
      holder: null, task: 'Esperando', washedTotal: 0,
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

  _goto(r, pos) {
    r.path = this.nav.path({ x: r.x, z: r.z }, pos) || [pos];
    r.pi = 0;
    r.state = 'move';
  }

  _chooseWasher(r) {
    let best = null, bd = Infinity;
    for (const w of this.washers) {
      if (this.washerSpace(w.id) <= 0) continue;
      if (w.reservedBy && w.reservedBy !== r.id && this._robot(w.reservedBy)) continue;
      const d = Math.hypot(w.access.x - r.x, w.access.z - r.z);
      if (d < bd) { bd = d; best = w; }
    }
    return best;
  }

  _choosePile(r) {
    let best = null, bs = Infinity;
    for (const p of this.piles) {
      if (p.count <= 0) continue;
      const busy = this.robots.filter((o) => o !== r && o.job?.pile === p.id).length;
      const d = Math.hypot(p.x - r.x, p.z - r.z) - pileRadius(p);
      const score = d + busy * 6 - Math.min(8, Math.log10(p.count + 1) * 1.5);
      if (score < bs) { bs = score; best = p; }
    }
    return best;
  }

  _tickRobot(r, dt) {
    const speed = this.S.robotSpeed * this.mods.robotSpeedMul;
    const me = { t: 'robot', i: r.id };
    if (r.state === 'idle') {
      r.wait -= dt;
      if (r.wait > 0) return;
      const expired = r.temp && this.now >= r.expireAt;
      if (r.holder.count > 0) {
        const w = this._chooseWasher(r);
        if (!w) {
          r.wait = 0.8; r.task = 'Esperando lavadora libre'; r.stuck += 0.8;
          if (r.stuck > 40 || (expired && r.stuck > 6)) { this.dropToFloor(me, r.x, r.z); r.stuck = 0; }
          return;
        }
        r.stuck = 0;
        w.reservedBy = r.id;
        r.job = { phase: 'toWasher', washer: w.id };
        r.task = `Llevando ${r.holder.count} a la lavadora ${w.id + 1}`;
        this._goto(r, w.access);
        return;
      }
      if (expired) { r.state = 'leaving'; return; }
      const p = this._choosePile(r);
      if (!p) { r.wait = 1; r.task = '¡No queda ropa!'; return; }
      r.job = { phase: 'toPile', pile: p.id };
      r.task = 'Yendo a recoger ropa';
      this._goto(r, this.pileAccess(p, r));
      return;
    }
    if (r.state === 'move') {
      let move = speed * dt;
      while (move > 0 && r.pi < r.path.length) {
        const pt = r.path[r.pi];
        const dx = pt.x - r.x, dz = pt.z - r.z;
        const d = Math.hypot(dx, dz);
        if (d < 1e-4) { r.pi++; continue; }
        const st = Math.min(d, move);
        r.x += (dx / d) * st; r.z += (dz / d) * st;
        r.yaw = Math.atan2(dx, dz);
        move -= st;
        if (st >= d) r.pi++;
      }
      if (r.pi >= r.path.length) { r.state = 'act'; r.actT = 0.9; }
      return;
    }
    if (r.state === 'act') {
      r.actT -= dt;
      if (r.actT > 0) return;
      const job = r.job;
      if (job?.phase === 'toPile') {
        const p = this.pile(job.pile);
        if (p && p.count > 0) {
          this.pickFromPile(p.id, me);
          r.task = `Recogiendo ${r.holder.count}`;
        }
      } else if (job?.phase === 'toWasher') {
        const w = this.washers[job.washer];
        if (w.reservedBy === r.id) w.reservedBy = null;
        const n = this.depositToWasher(job.washer, me, Infinity, r.owner ? { robot: r.id, owner: r.owner } : { robot: r.id });
        r.washedTotal += n;
      }
      r.job = null; r.state = 'idle'; r.wait = 0.2;
    }
  }

  // ---------- Máquinas y cinta ----------
  _tickMachines(dt) {
    const mul = this.now < this.boosts.washUntil ? this.boosts.washMul : 1;
    if (this.now >= this.boosts.washUntil) this.boosts.washMul = 1;
    for (const w of this.washers) {
      if (!w.active) continue;
      if (w.state === 'filling') {
        w.fillT -= dt;
        if (w.fillT <= 0) this._startWasher(w);
      } else if (w.state === 'running') {
        w.t += dt * mul;
        if (w.t >= w.cycle) {
          const load = w.load;
          w.state = 'idle'; w.load = 0; w.t = 0;
          this.stats.washCycles++;
          this.emit('washerDone', { ...w, load });
          if (this.story && Math.random() < (this.S.breakChance || 0) * this.mods.breakMul) this._breakWasher(w);
        }
      }
    }
  }

  // ---------- Averías (Modo Historia) ----------
  _breakWasher(w) {
    w.broken = true; w.repair = 0; w.autoRepair = 0;
    this.stats.breakdowns++;
    this.emit('washerBroken', w);
  }

  /** Segundos de trabajo necesarios para reparar una lavadora. */
  get repairTime() { return (this.S.repairTime || 5) / this.mods.repairMul; }

  /** El jugador repara (mantener E). Devuelve el progreso 0-1. */
  repairWasher(i, dt, by = 'player') {
    const w = this.washers[i];
    if (!w || !w.broken) return 1;
    w.repair = (w.repair || 0) + dt;
    if (w.repair >= this.repairTime) {
      w.broken = false; w.repair = 0; w.autoRepair = 0;
      this.stats.repairs++;
      this.emit('washerRepaired', { washer: w, by });
      return 1;
    }
    return w.repair / this.repairTime;
  }

  _tickBreakdowns(dt) {
    if (!this.mods.mechanic) return;
    // el robot mecánico repara solo, de una en una (más lento que el jugador)
    const w = this.washers.find((q) => q.active && q.broken);
    if (!w) return;
    w.autoRepair = (w.autoRepair || 0) + dt;
    if (w.autoRepair > 6) this.repairWasher(w.id, dt / 2.2, 'mechanic');
  }

  // ---------- Entregas y encargos (Modo Historia) ----------
  _tickStory(dt) {
    const S = this.story;
    // historial de lavado (para ajustar los encargos al ritmo real del jugador)
    if (!S.hist.length || this.now - S.hist[S.hist.length - 1][0] >= 5) { S.hist.push([this.now, this.washed]); if (S.hist.length > 40) S.hist.shift(); }
    // entregas: cada cierto tiempo, o enseguida si la lavandería se queda casi vacía
    if (S.arriveLeft > 0) {
      const low = this.pending < Math.max(400, S.quota * 0.05);
      if (this.now >= S.nextDelivery || low) {
        const size = Math.max(600, Math.round((this.level.story.arrive) / 6));
        const n = Math.min(S.arriveLeft, size);
        S.arriveLeft -= n; S.deliveries++; this.stats.deliveries++;
        S.nextDelivery = this.now + S.every;
        const kind = S.deliveries % 3 === 2 ? 'belt' : 'truck'; // camión, cinta, camión, camión, cinta…
        let res;
        if (kind === 'belt') res = this.addToBelt(n, null);
        else res = this.addClothes(n, { truck: true, owner: null });
        this.emit('storyDelivery', { n, kind, res, left: S.arriveLeft });
      }
    }
    // encargos urgentes
    const R = this.level.story.rush;
    if (!R) return;
    if (S.rush) {
      const done = this.washed - S.rush.start;
      if (done >= S.rush.target) {
        const reward = Math.round(S.rush.reward);
        this.coins += reward; this.stats.coinsEarned += reward; this.stats.rushDone++;
        this.emit('rushDone', { ...S.rush, reward });
        S.rush = null; S.rushNext = this.now + R.every;
      } else if (this.now >= S.rush.t0 + S.rush.dur) {
        this.stats.rushFailed++;
        this.emit('rushFailed', { ...S.rush, done });
        S.rush = null; S.rushNext = this.now + R.every;
      }
    } else if (this.now >= S.rushNext) {
      const left = this.pending + S.arriveLeft;
      const dur = R.dur + 15 * this.mods.vip;
      // ritmo de los últimos ~2 min (mínimo razonable al principio)
      const h = S.hist, a = h[0], b = h[h.length - 1];
      const rate = a && b && b[0] - a[0] > 20 ? (b[1] - a[1]) / (b[0] - a[0]) : 0;
      const base = Math.max(rate, this.armCap / 9);
      const target = Math.min(left, Math.max(150, Math.round(base * dur * 0.85 / 50) * 50));
      if (target < 150) { S.rushNext = this.now + 30; return; }
      S.rush = { target, dur, t0: this.now, start: this.washed, reward: target * this.coinPerItem * 2.5 * (1 + 0.4 * this.mods.vip), id: this.nextId++ };
      this.emit('rushStart', S.rush);
    }
  }

  /** Prendas que aún faltan para terminar la cuota del capítulo (dentro + por llegar). */
  get storyLeft() { return this.story ? this.pending + this.story.arriveLeft : this.pending; }

  _tickBelt(dt) {
    const g = this.beltGeo;
    const items = this.belt.items;
    if (!items.length) return;
    const step = this.belt.speed * dt;
    let prevS = Infinity;
    let delivered = 0;
    const end = this.piles.find((p) => p.role === 'belt');
    for (const it of items) {
      let s = it.s + step;
      if (prevS !== Infinity) s = Math.min(s, prevS - 0.55); // atasco: no se adelantan
      it.s = Math.max(it.s, s);
      if (it.s >= g.length) { delivered += it.n; it.n = 0; }
      else prevS = it.s;
    }
    if (delivered) {
      this.belt.items = items.filter((it) => it.n > 0);
      if (end) end.count += delivered;
      else this.piles.push(this._mkPile(g.pts[g.pts.length - 1].x, g.pts[g.pts.length - 1].z, delivered, { role: 'belt', base: 20000 }));
      this.emit('beltDeliver', { n: delivered, pile: end });
    }
  }

  beltPoint(s, out) { return beltPoint(this.beltGeo, s, out); }

  tick(dt) {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.25);
    this.now += dt;
    this.stats.playTime += dt;
    this._tickMachines(dt);
    this._tickBelt(dt);
    if (this.story) { this._tickBreakdowns(dt); this._tickStory(dt); }
    if (this.foamZones.length) this.foamZones = this.foamZones.filter((f) => f.until > this.now);
    for (let i = this.robots.length - 1; i >= 0; i--) {
      const r = this.robots[i];
      if (r.state === 'leaving') {
        if (r.holder.count) this.dropToFloor({ t: 'robot', i: r.id }, r.x, r.z);
        for (const w of this.washers) if (w.reservedBy === r.id) w.reservedBy = null;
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
      case 'washed': return this.stats.washed;
      case 'washCycles': return this.stats.washCycles;
      case 'pilesCleared': return this.stats.pilesCleared;
      case 'beltPicked': return this.stats.beltPicked;
      case 'clear': return this.storyLeft === 0 ? 1 : 0;
      case 'repairs': return this.stats.repairs;
      case 'rushDone': return this.stats.rushDone;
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
    if (!this.completed && this.storyLeft === 0) {
      this.completed = true;
      this.completedAt = this.stats.playTime;
      this.emit('levelComplete', { time: this.stats.playTime });
    }
  }

  // ---------- Contabilidad ----------
  breakdown() {
    let carried = this.hands.count + this.carrier.holder.count;
    for (const r of this.robots) carried += r.holder.count;
    const piles = this.pileTotal;
    const belt = this.beltCount;
    return { piles, floor: this.floorTotal, belt, carried, washed: this.washed, pending: this.pending, pileCount: this.piles.filter((p) => p.count > 0).length };
  }

  audit() {
    const b = this.breakdown();
    const accounted = b.piles + b.belt + b.carried + b.washed;
    return { ok: accounted === this.introduced, accounted, introduced: this.introduced, ...b };
  }

  toJSON() {
    return {
      v: 2, now: this.now, owned: this.owned, coins: this.coins, introduced: this.introduced, washed: this.washed, nextId: this.nextId,
      piles: this.piles.map((p) => ({ ...p })),
      floor: this.floor.counts.slice(),
      washers: this.washers.map((w) => ({ state: w.state, load: w.load, t: w.t, cycle: w.cycle, fillT: w.fillT, foamUntil: w.foamUntil, foamStart: w.foamStart || 0, broken: !!w.broken, repair: w.repair || 0 })),
      story: this.story ? { ...this.story, rush: this.story.rush ? { ...this.story.rush } : null, hist: this.story.hist.slice() } : null,
      belt: this.belt.items.map((it) => ({ s: it.s, n: it.n, seed: it.seed })),
      hands: this.hands.count,
      carrier: { tier: this.carrier.tier, attached: this.carrier.attached, x: this.carrier.x, z: this.carrier.z, yaw: this.carrier.yaw, n: this.carrier.holder.count },
      robots: this.robots.map((r) => ({ id: r.id, name: r.name, temp: r.temp, owner: r.owner, left: r.temp ? Math.max(0, r.expireAt - this.now) : -1, x: r.x, z: r.z, n: r.holder.count })),
      foamZones: this.foamZones,
      boosts: this.boosts, stats: this.stats,
      objectives: this.objectives.map((o) => o.done),
      completed: this.completed, completedAt: this.completedAt,
    };
  }

  load(s) {
    if (!s || s.v !== 2) return; // partidas del diseño anterior: se empieza el nivel de nuevo
    this.now = s.now || 0;
    this.owned = s.owned || {};
    this.mods = computeMods(this.owned);
    this.coins = s.coins || 0;
    this.introduced = s.introduced; this.washed = s.washed || 0;
    this.nextId = s.nextId || this.nextId;
    if (Array.isArray(s.piles)) this.piles = s.piles.filter((p) => p && Number.isFinite(p.x)).map((p) => ({ ...p, count: Math.max(0, Math.floor(p.count || 0)) }));
    // partidas anteriores a la ropa del suelo: el suelo empieza vacío (el total se conserva)
    this.floor.counts = Array.isArray(s.floor) && s.floor.length === this.floor.counts.length ? s.floor.map((c) => Math.max(0, Math.floor(c || 0))) : this.floor.counts.map(() => 0);
    this.floor.version++;
    const sw = this.level.startWashers + this.mods.extraWashers;
    s.washers?.forEach((o, i) => { const w = this.washers[i]; if (!w) return; Object.assign(w, o); w.active = i < sw; });
    this.washers.forEach((w, i) => { w.active = i < sw; });
    this.belt.items = (s.belt || []).filter((it) => it.n > 0).map((it) => ({ id: this.nextId++, s: it.s, n: Math.floor(it.n), seed: it.seed ?? Math.random() }));
    this.hands.load(s.hands);
    if (s.carrier) {
      Object.assign(this.carrier, { tier: Math.min(TRANSPORT.length - 1, s.carrier.tier | 0), attached: s.carrier.attached !== false, x: s.carrier.x, z: s.carrier.z, yaw: s.carrier.yaw || 0 });
      this.carrier.holder.load(s.carrier.n);
    }
    this.carrier.tier = Math.max(this.carrier.tier, this.mods.transport);
    this.robots = [];
    for (const o of s.robots || []) {
      const r = this._addRobot(o.temp, o.left, o.owner);
      r.id = o.id; r.name = o.name; r.x = o.x; r.z = o.z; r.holder.load(o.n);
    }
    this.foamZones = (s.foamZones || []).filter((f) => f.until > this.now);
    this.boosts = { ...this.boosts, ...(s.boosts || {}) };
    this.stats = { ...this.stats, ...(s.stats || {}) };
    (s.objectives || []).forEach((d, i) => { if (this.objectives[i]) this.objectives[i].done = !!d; });
    this.completed = !!s.completed; this.completedAt = s.completedAt ?? null;
    if (this.story && s.story) Object.assign(this.story, s.story, { hist: Array.isArray(s.story.hist) ? s.story.hist : [] });
    // Reparación defensiva: si algo no cuadra, se corrige el montón más grande para conservar el total.
    const a = this.audit();
    if (!a.ok) {
      const diff = this.introduced - a.accounted;
      let big = this.piles.reduce((m, p) => (!m || p.count > m.count ? p : m), null);
      if (big) big.count = Math.max(0, big.count + diff);
      const b2 = this.audit();
      if (!b2.ok) this.introduced = b2.accounted;
    }
  }
}
