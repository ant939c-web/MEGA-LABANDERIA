// Sistemas de transporte del jugador (carrito, carro industrial, contenedor
// gigante y vehículo de carga). El modelo sigue a sim.carrier y muestra
// su carga real con prendas instanciadas.
import * as THREE from 'three';
import { M, box, cyl, sphere } from './props.js';
import { StatusBoard, fmtShort } from './StatusBoard.js';
import { TRANSPORT } from '../sim/upgrades.js';

const PI = Math.PI;
const _m = new THREE.Matrix4();
const _t = new THREE.Matrix4();

/** Distancia del centro del transporte respecto al jugador (delante). */
export const CARRIER_OFFSET = [0, 1.45, 1.75, 2.15, 0.0];
/** Radio de colisión aproximado de cada transporte. */
export const CARRIER_RADIUS = [0, 0.72, 0.9, 1.2, 1.25];

function wheel(r, w, x, y, z) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.add(cyl(r, r, w, M.rubber(), { rz: PI / 2, seg: 18 }));
  g.add(cyl(r * 0.55, r * 0.55, w + 0.02, M.steel(), { rz: PI / 2, seg: 12, cast: false }));
  return g;
}

// ---------- Carrito de lavandería realista (tier 1) ----------
let CANVAS = null;
/** Lona de algodón: trama tejida (mapa de normales) y ligeras manchas de uso. */
function canvasMaterials() {
  if (CANVAS) return CANVAS;
  const S = 128, h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const wx = Math.sin((x / S) * PI * 2 * 24), wy = Math.sin((y / S) * PI * 2 * 24);
    h[y * S + x] = ((Math.floor(x / (S / 24)) + Math.floor(y / (S / 24))) % 2 ? wx : wy) * 0.5 + Math.random() * 0.15;
  }
  const nc = document.createElement('canvas'); nc.width = nc.height = S;
  const ctx = nc.getContext('2d'), img = ctx.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const at = (xx, yy) => h[((yy + S) % S) * S + ((xx + S) % S)];
    const dx = at(x + 1, y) - at(x - 1, y), dy = at(x, y + 1) - at(x, y - 1), l = Math.hypot(dx, dy, 1), i = (y * S + x) * 4;
    img.data[i] = (-dx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (-dy / l * 0.5 + 0.5) * 255; img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const cc = document.createElement('canvas'); cc.width = cc.height = 256;
  const c2 = cc.getContext('2d'); c2.fillStyle = '#fff'; c2.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 160; i++) { c2.fillStyle = `rgba(60,55,50,${Math.random() * 0.05})`; c2.beginPath(); c2.arc(Math.random() * 256, Math.random() * 256, 4 + Math.random() * 24, 0, PI * 2); c2.fill(); }
  const normalMap = new THREE.CanvasTexture(nc), map = new THREE.CanvasTexture(cc);
  map.colorSpace = THREE.SRGBColorSpace;
  for (const tx of [normalMap, map]) { tx.wrapS = tx.wrapT = THREE.RepeatWrapping; }
  normalMap.repeat.set(5, 5); map.repeat.set(1.5, 1.5);
  CANVAS = {
    bag: new THREE.MeshStandardMaterial({ color: '#4a5a70', map, normalMap, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.95, side: THREE.DoubleSide }),
    hem: new THREE.MeshStandardMaterial({ color: '#3a4758', map, normalMap, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.92 }),
    patch: new THREE.MeshStandardMaterial({ color: '#e9e6dc', roughness: 0.9 }),
  };
  return CANVAS;
}

/** Rectángulo de esquinas redondeadas (lazo cerrado) en el plano XZ a la altura y. */
function roundRect(w, d, y, r, n = 6) {
  const pts = [], hw = w / 2 - r, hd = d / 2 - r;
  const corners = [[hw, hd, 0], [-hw, hd, PI / 2], [-hw, -hd, PI], [hw, -hd, PI * 1.5]];
  for (const [cx, cz, a0] of corners) for (let k = 0; k <= n; k++) { const a = a0 + (k / n) * PI / 2; pts.push(new THREE.Vector3(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r)); }
  return pts;
}
function tube(points, radius, mat, closed = false, seg = 64) {
  const curve = new THREE.CatmullRomCurve3(points, closed, 'centripetal');
  const m = new THREE.Mesh(new THREE.TubeGeometry(curve, seg, radius, 10, closed), mat);
  m.castShadow = true;
  return m;
}

/** Rueda giratoria (rodaja) de carrito: placa, horquilla, rueda de goma y buje. */
function caster(x, y, z, steel) {
  const g = new THREE.Group(); g.position.set(x, y, z);
  g.add(cyl(0.035, 0.035, 0.012, steel, { y: 0, seg: 14 }));               // placa giratoria
  for (const s of [-1, 1]) g.add(box(0.006, 0.09, 0.045, steel, { x: s * 0.024, y: -0.05, z: 0.012 })); // horquilla
  const w = new THREE.Group(); w.position.set(0, -0.09, 0.02);
  w.add(cyl(0.055, 0.055, 0.032, M.rubber(), { rz: PI / 2, seg: 20 }));
  w.add(cyl(0.032, 0.032, 0.036, new THREE.MeshStandardMaterial({ color: '#9aa1a8', roughness: 0.5, metalness: 0.3 }), { rz: PI / 2, seg: 14, cast: false }));
  w.add(cyl(0.01, 0.01, 0.06, steel, { rz: PI / 2, seg: 8, cast: false }));  // eje
  g.add(w);
  return { group: g, wheel: w };
}

/** Bolsa de lona colgada del marco: fondo redondeado y paredes algo abombadas por el peso. */
function canvasBag(w, d, top, bottom, mat) {
  const H = top - bottom;
  const geo = new THREE.BoxGeometry(1, 1, 1, 14, 10, 16);
  const p = geo.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const t = v.y + 0.5;                                    // 0 abajo, 1 arriba
    const belly = Math.sin(Math.min(1, t * 1.25) * PI) * 0.035; // abombado a media altura
    const pinch = (1 - t) ** 3 * 0.06;                       // fondo recogido
    let x = v.x * (w + belly * 2 - pinch * 2), z = v.z * (d + belly * 2 - pinch * 2);
    // esquinas del fondo redondeadas
    const cr = Math.max(0, 0.25 - t) * 0.5 * (Math.abs(v.x) * 2) * (Math.abs(v.z) * 2);
    x *= 1 - cr; z *= 1 - cr;
    // pliegues verticales suaves
    const fold = Math.sin(v.x * 21 + v.z * 17) * 0.006 * (1 - t);
    p.setXYZ(i, x + fold, bottom + t * H - (1 - Math.abs(v.x * 2)) * (1 - Math.abs(v.z * 2)) * (t < 0.01 ? 0.04 : 0), z + fold);
  }
  geo.computeVertexNormals();
  const hide = new THREE.MeshBasicMaterial({ visible: false });
  const m = new THREE.Mesh(geo, [mat, mat, hide, mat, mat, mat]); // sin tapa
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

function buildLaundryCart(style) {
  const r = new THREE.Group(), wheels = [];
  const steel = new THREE.MeshStandardMaterial({ color: '#d4d8dc', metalness: 0.9, roughness: 0.28 });
  const C = canvasMaterials();
  const W = 0.86, D = 1.24, TOP = 0.98, BOT = 0.24, R = 0.07;
  // marco: aro superior, aro inferior y cuatro postes con esquinas curvadas
  r.add(tube(roundRect(W, D, TOP, R), 0.016, steel, true, 96));
  r.add(tube(roundRect(W, D, BOT, R), 0.014, steel, true, 96));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * (W / 2 - 0.012), z = sz * (D / 2 - 0.012);
    r.add(cyl(0.014, 0.014, TOP - BOT, steel, { x, y: (TOP + BOT) / 2, z, seg: 10 }));
  }
  // travesaños de la base que sujetan la bolsa
  for (const sz of [-0.3, 0.3]) r.add(cyl(0.011, 0.011, W - 0.02, steel, { y: BOT, z: sz, rz: PI / 2, seg: 8 }));
  // asa de empuje (lado del jugador, -Z) con puño de goma
  const hz = -D / 2, hy = TOP + 0.04;
  r.add(tube([new THREE.Vector3(-W / 2 + 0.02, TOP, hz + 0.02), new THREE.Vector3(-W / 2 + 0.03, hy + 0.04, hz - 0.12), new THREE.Vector3(-W / 2 + 0.1, hy + 0.06, hz - 0.2),
    new THREE.Vector3(W / 2 - 0.1, hy + 0.06, hz - 0.2), new THREE.Vector3(W / 2 - 0.03, hy + 0.04, hz - 0.12), new THREE.Vector3(W / 2 - 0.02, TOP, hz + 0.02)], 0.015, steel, false, 64));
  r.add(cyl(0.022, 0.022, W - 0.34, new THREE.MeshStandardMaterial({ color: '#202124', roughness: 0.75 }), { y: hy + 0.06, z: hz - 0.2, rz: PI / 2, seg: 14 }));
  // bolsa de lona y dobladillo envolviendo el aro superior
  r.add(canvasBag(W - 0.02, D - 0.02, TOP - 0.01, BOT + 0.02, C.bag));
  r.add(tube(roundRect(W + 0.012, D + 0.012, TOP - 0.035, R + 0.006), 0.03, C.hem, true, 96));
  // etiqueta cosida en el lateral
  for (const s of [-1, 1]) { const pt = box(0.005, 0.12, 0.26, C.patch, { x: s * (W / 2 + 0.03), y: TOP - 0.2, z: 0.15, cast: false }); r.add(pt); }
  // parachoques de goma en las esquinas de la base
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) r.add(cyl(0.035, 0.035, 0.05, M.rubber(), { x: sx * (W / 2 - 0.01), y: BOT, z: sz * (D / 2 - 0.01), seg: 14 }));
  // cuatro rodajas giratorias
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const c = caster(sx * (W / 2 - 0.06), BOT - 0.02, sz * (D / 2 - 0.08), steel);
    r.add(c.group); wheels.push(c.wheel);
  }
  return { root: r, wheels, bed: { w: W - 0.1, d: D - 0.1, h: 0.62, y: 0.3 }, slots: 40 };
}

/** Construye la malla de un tier. Devuelve {root, wheels, bed:{w,d,h,y}, label}. */
export function buildTier(tier, style) {
  const r = new THREE.Group();
  const wheels = [];
  const accent = new THREE.MeshStandardMaterial({ color: style.raw.accent, roughness: 0.8 });
  if (tier === 1) return buildLaundryCart(style);
  if (tier === 2) {
    const steel = M.steel();
    r.add(box(1.4, 0.08, 2.0, M.darkSteel(), { y: 0.35 }));
    // jaula de acero
    for (const sx of [-0.7, 0.7]) for (let z = -0.95; z <= 0.96; z += 0.38) r.add(cyl(0.022, 0.022, 1.0, steel, { x: sx, y: 0.85, z, seg: 6 }));
    for (const sz of [-1.0, 1.0]) for (let x = -0.66; x <= 0.67; x += 0.33) r.add(cyl(0.022, 0.022, 1.0, steel, { x, y: 0.85, z: sz, seg: 6 }));
    for (const y of [0.4, 0.85, 1.35]) {
      for (const sx of [-0.7, 0.7]) r.add(cyl(0.03, 0.03, 2.0, steel, { x: sx, y, rx: PI / 2, seg: 6 }));
      for (const sz of [-1.0, 1.0]) r.add(cyl(0.03, 0.03, 1.4, steel, { y, z: sz, rz: PI / 2, seg: 6 }));
    }
    r.add(box(1.38, 0.3, 0.04, accent, { y: 1.15, z: 1.0 }));
    r.add(cyl(0.04, 0.04, 1.3, M.rubber(), { y: 1.25, z: -1.3, rz: PI / 2, seg: 10 }));
    for (const sx of [-0.55, 0.55]) r.add(cyl(0.025, 0.025, 0.35, steel, { x: sx, y: 1.25, z: -1.15, rx: PI / 2, seg: 8 }));
    for (const sx of [-0.6, 0.6]) for (const sz of [-0.85, 0.85]) { const w = wheel(0.17, 0.09, sx, 0.17, sz); r.add(w); wheels.push(w); }
    return { root: r, wheels, bed: { w: 1.3, d: 1.9, h: 0.95, y: 0.42 }, slots: 60 };
  }
  if (tier === 3) {
    // contenedor de basura gigante con ruedas (verde/acento)
    const bodyMat = new THREE.MeshStandardMaterial({ color: style.raw.accent, roughness: 0.55, metalness: 0.35 });
    const H = 1.5, W = 2.0, D = 2.7;
    r.add(box(W, 0.1, D, bodyMat, { y: 0.35 }));
    for (const s of [-1, 1]) {
      r.add(box(0.08, H, D, bodyMat, { x: s * W / 2, y: 0.35 + H / 2 }));
      r.add(box(W, H, 0.08, bodyMat, { y: 0.35 + H / 2, z: s * D / 2 }));
      r.add(box(0.14, 0.1, D + 0.1, M.darkSteel(), { x: s * W / 2, y: 0.35 + H }));
      r.add(box(W + 0.1, 0.1, 0.14, M.darkSteel(), { y: 0.35 + H, z: s * D / 2 }));
      // nervios de refuerzo
      for (const k of [-0.8, 0, 0.8]) r.add(box(0.06, H, 0.12, M.darkSteel(), { x: s * (W / 2 + 0.05), y: 0.35 + H / 2, z: k }));
    }
    r.add(box(W * 0.9, 0.5, 0.03, M.hazard(), { y: 1.1, z: D / 2 + 0.05 }));
    r.add(cyl(0.05, 0.05, 1.7, M.rubber(), { y: 1.3, z: -D / 2 - 0.4, rz: PI / 2, seg: 10 }));
    for (const sx of [-0.7, 0.7]) r.add(cyl(0.035, 0.035, 0.45, M.steel(), { x: sx, y: 1.3, z: -D / 2 - 0.2, rx: PI / 2, seg: 8 }));
    for (const sx of [-0.8, 0.8]) for (const sz of [-1.1, 1.1]) { const w = wheel(0.2, 0.12, sx, 0.2, sz); r.add(w); wheels.push(w); }
    return { root: r, wheels, bed: { w: 1.85, d: 2.55, h: 1.4, y: 0.42 }, slots: 90 };
  }
  // tier 4: vehículo eléctrico con caja basculante delante del asiento
  const paint = new THREE.MeshStandardMaterial({ color: '#f2c200', roughness: 0.35, metalness: 0.4 });
  // chasis
  r.add(box(2.1, 0.35, 4.2, M.darkSteel(), { y: 0.5, z: 0.9 }));
  // puesto del conductor (el jugador va sentado en el origen)
  r.add(box(0.9, 0.18, 0.8, M.black(), { y: 0.85, z: -0.25 }));
  r.add(box(0.9, 0.7, 0.14, M.black(), { y: 1.2, z: -0.62 }));
  r.add(box(2.1, 0.6, 0.9, paint, { y: 0.95, z: -0.6 }));
  // columna y volante
  const col = cyl(0.04, 0.04, 0.9, M.darkSteel(), { y: 1.25, z: 0.45, rx: -0.6, seg: 8 }); r.add(col);
  const wheelMesh = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.025, 8, 24), M.black());
  wheelMesh.position.set(0, 1.55, 0.25); wheelMesh.rotation.x = -PI / 2 + 0.55; r.add(wheelMesh);
  // capó y tablero
  r.add(box(2.1, 0.55, 0.5, paint, { y: 0.95, z: 0.6 }));
  const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.2), new THREE.MeshBasicMaterial({ color: '#25f4ee', toneMapped: false }));
  dash.position.set(0, 1.27, 0.38); dash.rotation.x = -0.9; r.add(dash);
  // jaula antivuelco
  for (const sx of [-0.95, 0.95]) {
    r.add(cyl(0.05, 0.05, 1.6, M.darkSteel(), { x: sx, y: 1.6, z: -0.95, seg: 8 }));
    r.add(cyl(0.05, 0.05, 1.3, M.darkSteel(), { x: sx, y: 1.85, z: 0.3, rx: 0.45, seg: 8 }));
  }
  r.add(cyl(0.05, 0.05, 1.9, M.darkSteel(), { y: 2.4, z: -0.95, rz: PI / 2, seg: 8 }));
  // caja basculante
  const bed = new THREE.Group(); bed.position.set(0, 0.75, 2.05); bed.name = 'bed';
  const H = 1.1, W = 2.1, D = 2.4;
  bed.add(box(W, 0.1, D, paint, { y: 0 }));
  for (const s of [-1, 1]) { bed.add(box(0.08, H, D, paint, { x: s * W / 2, y: H / 2 })); bed.add(box(W, H, 0.08, paint, { y: H / 2, z: s * D / 2 })); }
  bed.add(box(W * 0.9, 0.3, 0.03, M.hazard(), { y: 0.6, z: D / 2 + 0.05 }));
  r.add(bed);
  // faros y baliza
  const lampMat = new THREE.MeshBasicMaterial({ color: '#fff6d0', toneMapped: false });
  for (const sx of [-0.8, 0.8]) r.add(sphere(0.1, lampMat, { x: sx, y: 0.7, z: 3.0 }));
  const beacon = sphere(0.12, new THREE.MeshBasicMaterial({ color: '#ff9a00', toneMapped: false }), { y: 2.5, z: -0.95 }); beacon.name = 'beacon'; r.add(beacon);
  for (const sx of [-0.95, 0.95]) for (const sz of [-0.3, 2.4]) { const w = wheel(0.38, 0.28, sx, 0.38, sz); r.add(w); wheels.push(w); }
  return { root: r, wheels, bed: { w: 1.95, d: 2.25, h: 1.0, y: 0.82, z: 2.05 }, slots: 110 };
}

export class CarrierView {
  constructor(ctx, sim, style) {
    this.ctx = ctx; this.sim = sim; this.style = style;
    this.root = new THREE.Group(); this.root.name = 'carrier';
    ctx.group.add(this.root);
    this.tier = -1;
    this.wheelAngle = 0;
    this.last = new THREE.Vector3();
    this.box = new THREE.Box3();
    this.board = new StatusBoard({ y: 2.1, width: 1.6, height: 0.52 });
    this.root.add(this.board.sprite);
    this.time = 0;
  }

  _rebuild(tier) {
    if (this.model) { this.root.remove(this.model.root); this.model.root.traverse((o) => o.geometry?.dispose()); }
    if (this.contents) { this.ctx.minis.remove(this.contents); this.contents = null; }
    this.tier = tier;
    this.model = null;
    if (tier <= 0) return;
    this.model = buildTier(tier, this.style);
    this.root.add(this.model.root);
    const b = this.model.bed;
    this.contents = this.ctx.minis.create({ slots: this.model.slots, layout: 'heap', w: b.w, d: b.d, h: b.h, mix: this.ctx.mix, kind: 'dirty', seed: 1100 + tier, full: this.sim.carrierCap });
    this.board.sprite.position.y = tier === 4 ? 3.0 : tier === 3 ? 2.6 : 2.0;
    this._placed = false;
  }

  get radius() { return CARRIER_RADIUS[this.tier] || 0.7; }

  update(dt, ridden) {
    this.time += dt;
    const c = this.sim.carrier;
    if (c.tier !== this.tier) this._rebuild(c.tier);
    this.root.visible = c.tier > 0;
    if (c.tier <= 0) return;
    this.root.position.set(c.x, 0, c.z);
    this.root.rotation.y = c.yaw;
    const moved = this.last.distanceTo(this.root.position);
    this.wheelAngle += moved / 0.2;
    for (const w of this.model.wheels) w.rotation.x = this.wheelAngle;
    this.last.copy(this.root.position);
    const beacon = this.model.root.getObjectByName('beacon');
    if (beacon) beacon.material.color.set(Math.sin(this.time * 9) > 0 ? '#ff9a00' : '#401a00').multiplyScalar(2);
    this.root.updateMatrixWorld();
    const h = c.holder;
    this.contents.full = Math.max(1, h.cap);
    this.contents.set(h.count, 'dirty');
    const b = this.model.bed;
    if (moved > 0.0005 || !this._placed || this._lastCount !== h.count) {
      _m.multiplyMatrices(this.root.matrixWorld, _t.makeTranslation(0, b.y, b.z || 0));
      this.contents.setTransform(_m);
      this._placed = true; this._lastCount = h.count;
    }
    const R = this.radius;
    const cx = c.x + Math.sin(c.yaw) * (b.z || 0), cz = c.z + Math.cos(c.yaw) * (b.z || 0);
    this.box.min.set(cx - R, 0, cz - R); this.box.max.set(cx + R, b.y + b.h + 0.3, cz + R);
    const T = TRANSPORT[c.tier];
    // el cartel solo se ve con el transporte aparcado: empujándolo taparía la vista
    this.board.sprite.visible = !ridden && !c.attached;
    this.board.draw(T.name, h.count ? `${fmtShort(h.count)} / ${fmtShort(h.cap)}` : `Vacío · cabe ${fmtShort(h.cap)}`, h.count / h.cap, h.count >= h.cap ? '#ff5c5c' : h.count ? '#ffd23f' : '#8fa3b8', T.icon);
  }

  /** Punto de la caja de carga en el mundo (para efectos). */
  bedWorld(out = new THREE.Vector3()) {
    const b = this.model?.bed || { y: 0.5, h: 0.5 };
    const c = this.sim.carrier;
    return out.set(c.x + Math.sin(c.yaw) * (b.z || 0), b.y + b.h * 0.7, c.z + Math.cos(c.yaw) * (b.z || 0));
  }

  dispose() {
    if (this.contents) this.ctx.minis.remove(this.contents);
    this.board.dispose();
    this.ctx.group.remove(this.root);
  }
}
