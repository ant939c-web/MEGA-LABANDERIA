// Sistema optimizado de representación de ropa.
//
// NUNCA se crean objetos 3D individuales por prenda. En su lugar:
//  - GarmentBatch: un BatchedMesh (1 draw call) con todas las geometrías de
//    prendas; las "prendas" son instancias (matriz + color + geometría).
//  - MoundPile: la montaña de ropa sucia. Su tamaño sigue al contador REAL
//    (escala de volumen ~ raíz cúbica) con un número acotado de instancias en
//    la superficie + un "núcleo" sólido debajo. LOD por distancia.
//  - ClothPhysics: física selectiva sólo para prendas en vuelo (camión, lluvia
//    de ropa, lavado mágico). Al asentarse pasan a una capa "suelta" que
//    acompaña a la superficie de la montaña y se funde con ella.
import * as THREE from 'three';
import { GARMENT_TYPES, buildMixTable, pickFromMix } from '../sim/garments.js';
import { garmentLibrary, OUTLINES } from './GarmentGeometry.js';
import { cloth, rng, heightToNormal } from './textures.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _e = new THREE.Euler();
const _up = new THREE.Vector3(0, 1, 0);
const _n = new THREE.Vector3();

export const TINT = {
  dirty: (c, r) => c.multiplyScalar(0.8 + r * 0.12).lerp(_tmpBrown, 0.1 + r * 0.08),
  sorted: (c, r) => c.multiplyScalar(0.62 + r * 0.1).lerp(_tmpBrown, 0.15),
  wet: (c) => c.multiplyScalar(0.72),
  dry: (c) => c,
  folded: (c) => c,
};
const _tmpBrown = new THREE.Color('#5a4630');

let SHARED_MAT = null;
/** Material único de todas las prendas: tela con trama, pliegues y brillo de tela (sheen). */
export function garmentMaterial() {
  if (SHARED_MAT) return SHARED_MAT;
  const f = cloth(21);
  const map = f.map.clone(); map.needsUpdate = true; map.repeat.set(1, 1);
  const nrm = f.normalMap.clone(); nrm.needsUpdate = true; nrm.repeat.set(1, 1);
  SHARED_MAT = new THREE.MeshPhysicalMaterial({
    map, normalMap: nrm, normalScale: new THREE.Vector2(0.65, 0.65),
    roughness: 0.93, metalness: 0, side: THREE.DoubleSide, vertexColors: true,
    sheen: 0.25, sheenRoughness: 0.8, sheenColor: new THREE.Color('#bfbfbf'),
  });
  return SHARED_MAT;
}

/** Color de una prenda según su tipo, estado y un valor aleatorio. */
export function garmentColor(type, kind, r, out = new THREE.Color(), palette = null) {
  const pal = palette || GARMENT_TYPES[type].colors;
  out.set(pal[Math.floor(r * pal.length) % pal.length]);
  (TINT[kind] || TINT.dry)(out, (r * 7.13) % 1);
  return out;
}

/**
 * Textura "montón de ropa" para el núcleo de la montaña: siluetas reales de
 * prendas (camisas, pantalones, toallas...) superpuestas en capas, cada una
 * con sombra proyectada, volumen (degradado), pliegues y costuras, más un
 * mapa de alturas → mapa normal para que la luz marque el relieve de cada
 * prenda. Se lee como un amasijo real de tela, no como confeti.
 * Devuelve { map, normalMap } (tileables, cacheados).
 */
const PATCH_CACHE = new Map();
export function patchTexture(mix, kind = 'dirty', seed = 1, palette = null) {
  seed = (seed % 3) + 1; // 3 variantes por nivel: comparten textura en GPU
  const key = JSON.stringify(mix) + kind + seed + (palette || '');
  if (PATCH_CACHE.has(key)) return PATCH_CACHE.get(key);
  const S = 1024;
  const mk = () => { const cv = document.createElement('canvas'); cv.width = cv.height = S; return cv; };
  const cv = mk(), hv = mk();
  const g = cv.getContext('2d'), hg = hv.getContext('2d');
  const rand = rng(seed * 97 + 5);
  const table = buildMixTable(mix);
  const c = new THREE.Color(), c2 = new THREE.Color();
  g.fillStyle = '#2a221b'; g.fillRect(0, 0, S, S);
  hg.fillStyle = '#000'; hg.fillRect(0, 0, S, S);
  const hex = (col) => '#' + col.getHexString(THREE.SRGBColorSpace);
  const N = 340;
  for (let i = 0; i < N; i++) {
    const layer = i / N; // las de encima quedan más altas en el mapa de alturas
    const type = pickFromMix(table, rand());
    const T = GARMENT_TYPES[type];
    const outline = OUTLINES[T.id];
    garmentColor(type, kind, rand(), c, palette);
    const sc = 120 + T.size * 150 * (0.7 + rand() * 0.5);
    const x = rand() * S, y = rand() * S, a = rand() * Math.PI * 2;
    const sx = sc * (0.85 + rand() * 0.3), sy = sc * (0.55 + rand() * 0.5); // escorzo: tela tumbada
    const folds = [];
    for (let k = 0, nf = 2 + Math.floor(rand() * 4); k < nf; k++) folds.push([rand() - 0.5, rand() - 0.5, rand() * Math.PI, 0.25 + rand() * 0.4]);
    // silueta suavizada (curvas por los puntos medios): tela, no recortes de papel
    const path = (ctx) => {
      const L = outline.length;
      ctx.beginPath();
      const mx = (j) => (outline[j % L][0] + outline[(j + 1) % L][0]) / 2, my = (j) => -(outline[j % L][1] + outline[(j + 1) % L][1]) / 2;
      ctx.moveTo(mx(0), my(0));
      for (let j = 1; j <= L; j++) ctx.quadraticCurveTo(outline[j % L][0], -outline[j % L][1], mx(j), my(j));
      ctx.closePath();
    };
    for (const [ox, oy] of [[0, 0], [S, 0], [-S, 0], [0, S], [0, -S], [S, S], [-S, -S], [S, -S], [-S, S]]) {
      const X = x + ox, Y = y + oy;
      if (X < -sc || X > S + sc || Y < -sc || Y > S + sc) continue;
      // --- color ---
      g.save(); g.translate(X, Y); g.rotate(a); g.scale(sx, sy);
      g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 26; g.shadowOffsetX = 4; g.shadowOffsetY = 6;
      path(g); g.fillStyle = hex(c); g.fill();
      g.shadowColor = 'transparent';
      g.clip();
      // volumen: luz arriba-izquierda, bordes que caen en sombra
      const grd = g.createRadialGradient(-0.12, -0.14, 0.02, 0, 0, 0.6);
      grd.addColorStop(0, 'rgba(255,255,255,0.07)'); grd.addColorStop(0.7, 'rgba(0,0,0,0)'); grd.addColorStop(1, 'rgba(0,0,0,0.2)');
      g.fillStyle = grd; g.fillRect(-0.7, -0.7, 1.4, 1.4);
      // pliegues: valle oscuro + cresta clara
      for (const [fx, fy, fa, fl] of folds) {
        g.save(); g.translate(fx * 0.5, fy * 0.5); g.rotate(fa);
        g.lineCap = 'round';
        g.strokeStyle = 'rgba(0,0,0,0.22)'; g.lineWidth = 0.08;
        g.beginPath(); g.moveTo(-fl, 0); g.quadraticCurveTo(0, 0.08, fl, 0.02); g.stroke();
        g.strokeStyle = 'rgba(255,255,255,0.08)'; g.lineWidth = 0.05;
        g.beginPath(); g.moveTo(-fl, -0.045); g.quadraticCurveTo(0, 0.035, fl, -0.025); g.stroke();
        g.restore();
      }
      // dobladillo y costura
      path(g); g.lineWidth = 0.05; g.strokeStyle = 'rgba(0,0,0,0.14)'; g.stroke();
      g.restore();
      // --- altura ---
      hg.save(); hg.translate(X, Y); hg.rotate(a); hg.scale(sx, sy);
      const base = 40 + layer * 150;
      const hgd = hg.createRadialGradient(0, 0, 0.02, 0, 0, 0.55);
      hgd.addColorStop(0, `rgb(${base + 18},${base + 18},${base + 18})`); hgd.addColorStop(1, `rgb(${base},${base},${base})`);
      path(hg); hg.fillStyle = hgd; hg.fill(); hg.clip();
      for (const [fx, fy, fa, fl] of folds) {
        hg.save(); hg.translate(fx * 0.5, fy * 0.5); hg.rotate(fa);
        hg.lineCap = 'round'; hg.strokeStyle = 'rgba(0,0,0,0.5)'; hg.lineWidth = 0.06;
        hg.beginPath(); hg.moveTo(-fl, 0); hg.quadraticCurveTo(0, 0.08, fl, 0.02); hg.stroke();
        hg.restore();
      }
      hg.restore();
    }
  }
  // fibra fina de tela encima de todo
  const id = g.getImageData(0, 0, S, S), d = id.data;
  const hd = hg.getImageData(0, 0, S, S).data;
  const h = new Float32Array(S * S);
  for (let p = 0, q = 0; q < S * S; p += 4, q++) {
    const xx = q % S, yy = (q / S) | 0;
    const w = ((xx >> 1) + (yy >> 1)) & 1 ? 1.04 : 0.96;
    d[p] *= w; d[p + 1] *= w; d[p + 2] *= w;
    h[q] = hd[p] / 255 * 0.9 + (w - 1) * 0.15;
  }
  g.putImageData(id, 0, 0);
  const map = new THREE.CanvasTexture(cv);
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = new THREE.CanvasTexture(heightToNormal(h, S, 4));
  for (const t of [map, normalMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(3, 2);
    t.anisotropy = 8;
  }
  const res = { map, normalMap };
  PATCH_CACHE.set(key, res);
  return res;
}

/** Envoltorio de BatchedMesh con todas las geometrías de prendas registradas. */
export class GarmentBatch {
  constructor(maxInstances, { castShadow = false, name = 'garments' } = {}) {
    const lib = garmentLibrary();
    let verts = 0, idx = 0;
    const all = [...lib.hi.flat(), ...lib.lo, lib.folded];
    for (const g of all) { verts += g.attributes.position.count; idx += g.index ? g.index.count : g.attributes.position.count; }
    this.mesh = new THREE.BatchedMesh(maxInstances, verts, idx, garmentMaterial());
    this.mesh.name = name;
    this.mesh.sortObjects = false;
    this.mesh.perObjectFrustumCulled = true;
    this.mesh.castShadow = castShadow;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.hi = lib.hi.map((vs) => vs.map((g) => this.mesh.addGeometry(g)));
    this.lo = lib.lo.map((g) => this.mesh.addGeometry(g));
    this.folded = this.mesh.addGeometry(lib.folded);
    this.max = maxInstances;
    this.free = [];
    this.used = 0;
  }
  geoId(type, variant, lod) { return lod ? this.lo[type] : this.hi[type][variant & 1]; }
  alloc(geoId) {
    let id;
    if (this.free.length) { id = this.free.pop(); this.mesh.setGeometryIdAt(id, geoId); this.mesh.setVisibleAt(id, true); }
    else { if (this.used >= this.max) return -1; id = this.mesh.addInstance(geoId); }
    this.used++;
    return id;
  }
  release(id) {
    if (id < 0) return;
    this.mesh.setVisibleAt(id, false);
    this.free.push(id);
    this.used--;
  }
  set(id, geoId, matrix, color) {
    if (id < 0) return;
    if (geoId != null) this.mesh.setGeometryIdAt(id, geoId);
    if (matrix) this.mesh.setMatrixAt(id, matrix);
    if (color) this.mesh.setColorAt(id, color);
  }
  dispose() { this.mesh.dispose(); }
}

/**
 * Montaña de ropa. `setCount(n)` fija el número REAL de prendas; la forma
 * visual se anima suavemente hacia el tamaño correspondiente.
 */
export class MoundPile {
  constructor({ x, z, r, mix, maxInstances = 4000, castShadow = false, kind = 'dirty', seed = 1, baseCount = 1_000_000, heightScale = 0.75, coreColor = '#5b4a3a', maxH = Infinity, palette = null, bounds = null, ceilAt = null, ceilMin = Infinity }) {
    this.x = x; this.z = z; this.R = r; this.maxH = maxH;
    // límites interiores del edificio (mundo): nada de la montaña pasa de las paredes
    this.bounds = bounds;
    // altura libre bajo lámparas/vigas (por punto): la ropa nunca la supera
    this.ceilAt = ceilAt; this.ceilMin = ceilMin;
    this.kind = kind;
    this.baseCount = baseCount;
    this.heightScale = heightScale;
    this.group = new THREE.Group();
    this.batch = new GarmentBatch(maxInstances, { castShadow, name: 'mound' });
    this.group.add(this.batch.mesh);
    this.f = 0; this.targetF = 0; this.appliedF = -1;
    this.count = 0;
    this.lodTimer = 0;
    this.camPos = new THREE.Vector3();
    const rand = rng(seed * 1337 + 11);
    // contorno irregular (lóbulos): ninguna montaña es una cúpula perfecta
    this.lob = [rand() * 6.28, rand() * 6.28, rand() * 6.28, 0.07 + rand() * 0.06, 0.04 + rand() * 0.05];
    const table = buildMixTable(mix);
    this.samples = [];
    for (let i = 0; i < maxInstances; i++) {
      // distribución sobre el disco con más densidad en el centro y capas
      const a = rand() * Math.PI * 2;
      const rr = Math.sqrt(rand()) * 1.02;
      const type = pickFromMix(table, rand());
      const cr = rand();
      this.samples.push({
        u: Math.cos(a) * rr, v: Math.sin(a) * rr, rr,
        type, variant: rand() < 0.5 ? 0 : 1,
        yaw: rand() * Math.PI * 2, tilt: (rand() - 0.5) * 0.9, roll: (rand() - 0.5) * 0.9,
        lift: rand() * 0.12, sc: 0.85 + rand() * 0.35,
        color: garmentColor(type, kind, cr, new THREE.Color(), palette),
        id: -1, lod: -1,
        order: rand(),
      });
    }
    // las instancias se revelan en orden aleatorio cuando hay pocas prendas
    this.byOrder = [...this.samples].sort((a, b) => a.order - b.order);
    // núcleo sólido (relleno bajo las prendas de la superficie)
    const coreGeo = new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2);
    const p = coreGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      _p.fromBufferAttribute(p, i);
      // mismo perfil que heightAt(): las prendas de la superficie quedan siempre por encima
      const r = Math.min(1, Math.hypot(_p.x, _p.z));
      const n = 1 + (Math.sin(_p.x * 7 + seed) * Math.cos(_p.z * 6) * 0.04) + Math.sin(_p.x * 17 + _p.z * 13) * 0.02;
      const L = this.lobe(Math.atan2(_p.z, _p.x));
      p.setXYZ(i, _p.x * n * L, Math.pow(Math.max(0, 1 - r * r), 0.85) * n, _p.z * n * L);
    }
    coreGeo.computeVertexNormals();
    this.unitPos = Float32Array.from(p.array);
    this.unitNrm = Float32Array.from(coreGeo.attributes.normal.array);
    this.coreClamped = false;
    const pt = patchTexture(mix, kind, seed, palette);
    // ~1 prenda por metro sobre la superficie, sea cual sea el radio de la montaña
    const ru = Math.max(4, Math.round(2 * Math.PI * r / 3)), rv = Math.max(2, Math.round(r * 1.2 / 3));
    const cmap = pt.map.clone(), cnrm = pt.normalMap.clone();
    cmap.repeat.set(ru, rv); cnrm.repeat.set(ru, rv);
    this.coreMat = new THREE.MeshStandardMaterial({ color: '#cfc6b8', map: cmap, normalMap: cnrm, normalScale: new THREE.Vector2(1.1, 1.1), roughness: 1 });
    this.core = new THREE.Mesh(coreGeo, this.coreMat);
    this.core.castShadow = true;
    this.core.receiveShadow = true;
    this.group.add(this.core);
    this.group.position.set(x, 0, z);
    this.group.userData.noCeil = true;
  }

  /** Instala la altura libre (techo/lámparas) y fuerza a recolocar la montaña. */
  setCeil(fn, min) { this.ceilAt = fn; this.ceilMin = min; this.appliedF = -1; }

  /** ¿Algo del techo limita la altura de esta montaña? */
  _ceilLimited(H) { return !!this.ceilAt && this.ceilMin < H + 0.3; }

  /** ¿La montaña (con lóbulos y crecimiento) llega a alguna pared? */
  _touchesWall(R) {
    const b = this.bounds;
    if (!b) return false;
    const r = R * 1.32;
    return this.x - r < b.minX || this.x + r > b.maxX || this.z - r < b.minZ || this.z + r > b.maxZ;
  }

  /**
   * Núcleo: escalado normal o, si toca una pared, vértices recortados contra el
   * muro (la ropa queda apilada contra la pared, nunca la atraviesa).
   */
  _shapeCore(R, H) {
    const geo = this.core.geometry, pos = geo.attributes.position, nrm = geo.attributes.normal;
    const sx = R * 0.97, sy = Math.max(0.01, H * 0.94);
    const limited = this._ceilLimited(H);
    if (!this._touchesWall(R) && !limited) {
      if (this.coreClamped) { pos.array.set(this.unitPos); nrm.array.set(this.unitNrm); pos.needsUpdate = nrm.needsUpdate = true; geo.computeBoundingSphere(); this.coreClamped = false; }
      this.core.scale.set(sx, sy, sx);
      return;
    }
    const b = this.bounds, u = this.unitPos, a = pos.array;
    const x0 = b ? b.minX - this.x : -Infinity, x1 = b ? b.maxX - this.x : Infinity, z0 = b ? b.minZ - this.z : -Infinity, z1 = b ? b.maxZ - this.z : Infinity;
    for (let i = 0; i < a.length; i += 3) {
      const x = Math.max(x0, Math.min(x1, u[i] * sx)), z = Math.max(z0, Math.min(z1, u[i + 2] * sx));
      let y = u[i + 1] * sy;
      if (limited && y > this.ceilMin - 0.12) y = Math.min(y, this.ceilAt(this.x + x, this.z + z) - 0.12);
      a[i] = x; a[i + 1] = Math.max(0, y); a[i + 2] = z;
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    // vértices aplastados contra muro/techo forman triángulos de área cero: su normal
    // sería (0,0,0) y el shader daría NaN (el bloom lo extiende y la imagen se va a negro)
    const na = nrm.array, un = this.unitNrm;
    for (let i = 0; i < na.length; i += 3) {
      const l = na[i] * na[i] + na[i + 1] * na[i + 1] + na[i + 2] * na[i + 2];
      if (!(l > 1e-10)) { na[i] = un[i]; na[i + 1] = un[i + 1]; na[i + 2] = un[i + 2]; }
    }
    nrm.needsUpdate = true;
    geo.computeBoundingSphere();
    this.core.scale.set(1, 1, 1);
    this.coreClamped = true;
  }

  /** Factor de tamaño a partir del número real de prendas (volumen ∝ n). */
  sizeFactor(n) {
    if (n <= 0) return 0;
    return Math.min(1.75, Math.max(0.06, Math.cbrt(n / this.baseCount)));
  }

  setCount(n) {
    this.count = Math.max(0, n);
    this.targetF = this.sizeFactor(this.count);
  }

  /** Factor de radio según el ángulo (lóbulos). */
  lobe(a) { const l = this.lob; return 1 + l[3] * Math.sin(3 * a + l[0]) + l[4] * Math.sin(5 * a + l[1]) + 0.03 * Math.sin(2 * a + l[2]); }

  radius(f = this.f) { return this.R * (0.3 + 0.7 * Math.min(f, 1)) * (f > 1 ? Math.pow(f, 0.6) : 1); }
  peak(f = this.f) { return Math.min(this.maxH, this.R * this.heightScale * f); }

  /** Altura de la superficie en coordenadas del mundo (0 fuera de la montaña). */
  heightAt(wx, wz, f = this.f) {
    if (f <= 0) return 0;
    const dx = wx - this.x, dz = wz - this.z;
    const R = this.radius(f) * this.lobe(Math.atan2(dz, dx));
    const d2 = (dx * dx + dz * dz) / (R * R);
    if (d2 >= 1) return 0;
    const h = this.peak(f) * Math.pow(1 - d2, 0.85);
    return this.ceilAt && h > this.ceilMin ? Math.min(h, this.ceilAt(wx, wz)) : h;
  }

  normalAt(wx, wz, out) {
    const e = 0.25;
    const hx = this.heightAt(wx + e, wz) - this.heightAt(wx - e, wz);
    const hz = this.heightAt(wx, wz + e) - this.heightAt(wx, wz - e);
    return out.set(-hx, 2 * e, -hz).normalize();
  }

  /** Forma unitaria de la montaña (radio 1, altura 1) con lóbulos: G(u, v). */
  _unitH(u, v) {
    const L = this.lobe(Math.atan2(v, u));
    const d2 = (u * u + v * v) / (L * L);
    return d2 >= 1 ? 0 : Math.pow(1 - d2, 0.85);
  }

  /**
   * Datos fijos de cada prenda de la superficie: la montaña sólo se escala al
   * crecer/encoger, así que posición unitaria, altura unitaria, pendiente y giro
   * propio se calculan UNA vez (antes: trigonometría por prenda y fotograma).
   */
  _prep(s) {
    const L = this.lobe(Math.atan2(s.v, s.u));
    const pu = s.u * L, pv = s.v * L, e = 0.02;
    s.pu = pu; s.pv = pv;
    s.g = this._unitH(pu, pv);
    s.gu = (this._unitH(pu + e, pv) - this._unitH(pu - e, pv)) / (2 * e);
    s.gv = (this._unitH(pu, pv + e) - this._unitH(pu, pv - e)) / (2 * e);
    _e.set(s.tilt * 0.6, s.yaw, s.roll * 0.6);
    s.q2 = new THREE.Quaternion().setFromEuler(_e);
    s.prep = true;
  }

  _apply(camPos) {
    const f = this.f;
    const R = this.radius(f), H = this.peak(f);
    this.core.visible = f > 0.08;
    this._shapeCore(R, H);
    const b = this.bounds, m = 0.35; // margen: el grosor de la prenda tampoco cruza el muro
    const bx0 = b ? b.minX - this.x + m : -Infinity, bx1 = b ? b.maxX - this.x - m : Infinity;
    const bz0 = b ? b.minZ - this.z + m : -Infinity, bz1 = b ? b.maxZ - this.z - m : Infinity;
    const lim = this._ceilLimited(H);
    const visible = Math.min(this.samples.length, Math.ceil(this.count));
    const slope = R > 0 ? H / R : 0, lift = Math.min(1, f) * 0.5, scF = f < 0.3 ? 0.9 : 1;
    const cx = camPos ? camPos.x : this.x, cz = camPos ? camPos.z : this.z;
    const mesh = this.batch.mesh;
    for (let k = 0; k < this.byOrder.length; k++) {
      const s = this.byOrder[k];
      if (k >= visible || f <= 0) {
        if (s.id >= 0) { this.batch.release(s.id); s.id = -1; s.lod = -1; }
        continue;
      }
      if (!s.prep) this._prep(s);
      const ux = s.pu * R, uz = s.pv * R;
      const lx = ux < bx0 ? bx0 : ux > bx1 ? bx1 : ux, lz = uz < bz0 ? bz0 : uz > bz1 ? bz1 : uz;
      // la parte de la montaña que "entraría" en el muro no se dibuja
      if (Math.abs(ux - lx) + Math.abs(uz - lz) > 0.25) { if (s.id >= 0) { this.batch.release(s.id); s.id = -1; s.lod = -1; } continue; }
      // la altura sale de la posición SIN recortar: lo que queda contra el muro
      // está por debajo de la superficie (dentro del núcleo), nunca flotando
      let y = H * s.g + 0.02 + s.lift * lift - (s.rr > 0.98 ? 0.05 : 0);
      if (lim && y > this.ceilMin) {
        const c = this.ceilAt(this.x + lx, this.z + lz);
        // recortada (techo, lámpara o rampa junto a una lavadora/pasillo): la prenda se
        // tumba sobre la superficie recortada (a alturas algo distintas: sin parpadeos);
        // si quedaría muy por debajo de donde estaba, no se dibuja y se ve el núcleo
        if (y - c > 2) { if (s.id >= 0) { this.batch.release(s.id); s.id = -1; s.lod = -1; } continue; }
        if (c < y) y = c - s.lift * 0.4;
      }
      const ddx = this.x + lx - cx, ddz = this.z + lz - cz;
      const lod = camPos && ddx * ddx + ddz * ddz > 484 ? 1 : 0;
      const geo = this.batch.geoId(s.type, s.variant, lod);
      if (s.id < 0) { s.id = this.batch.alloc(geo); s.lod = lod; if (s.id < 0) continue; this.batch.set(s.id, null, null, s.color); }
      else if (s.lod !== lod) { mesh.setGeometryIdAt(s.id, geo); s.lod = lod; }
      _n.set(-s.gu * slope, 1, -s.gv * slope).normalize();
      _q.setFromUnitVectors(_up, _n).multiply(s.q2);
      const sc = s.sc * scF;
      _s.set(sc, sc, sc);
      _p.set(lx, y, lz);
      _m.compose(_p, _q, _s);
      mesh.setMatrixAt(s.id, _m);
    }
    this.appliedF = f;
    this.applyAge = 0;
  }

  update(dt, camPos) {
    // animación suave del tamaño (crece/baja como un montón real)
    const k = 1 - Math.exp(-dt * 2.2);
    this.f += (this.targetF - this.f) * k;
    if (Math.abs(this.f - this.targetF) < 1e-4) this.f = this.targetF;
    this.lodTimer -= dt;
    this.applyAge = (this.applyAge || 0) + dt;
    const df = Math.abs(this.f - this.appliedF);
    // mientras crece sin parar (avalancha) se reaplica como mucho ~16 veces/s
    const changed = (df > 0.0015 && (this.applyAge > 0.06 || df > 0.05 || this.f === this.targetF)) || this.lodTimer <= 0;
    if (changed) {
      this.lodTimer = 0.6;
      if (camPos) this.camPos.copy(camPos);
      this._apply(this.camPos);
    }
  }

  dispose() { this.batch.dispose(); this.core.geometry.dispose(); this.coreMat.dispose(); }
}

/**
 * Física selectiva de prendas en vuelo (pool acotado). Cada cuerpo es un punto
 * con orientación y velocidad angular; colisiona con el terreno (suelo +
 * montaña), revolotea como tela y al dormirse se asienta como prenda suelta.
 */
export class ClothPhysics {
  constructor({ maxBodies = 900, maxLoose = 1800, bounds, heightAt, backed = null }) {
    this.batch = new GarmentBatch(maxBodies + maxLoose, { castShadow: false, name: 'physics' });
    this.mesh = this.batch.mesh;
    this.bodies = [];
    this.loose = [];
    this.maxBodies = maxBodies;
    this.maxLoose = maxLoose;
    this.bounds = bounds; // {minX,maxX,minZ,maxZ,maxY}
    this.heightAt = heightAt; // (x,z) => {h, onMound}
    // (x,z) => ¿hay ropa REAL aquí (suelo o montón)? Una prenda suelta decorativa sin
    // ropa debajo se desvanece enseguida: nunca queda ropa a la vista que no se pueda recoger
    this.backed = backed;
    this.onSettle = null;
    this.onArrive = null;
    this.gravity = 9.8;
  }

  get activeCount() { return this.bodies.length; }

  spawn(o) {
    if (this.bodies.length >= this.maxBodies) {
      // reciclar el cuerpo más antiguo (convertirlo en suelto)
      this._settle(this.bodies.shift());
    }
    const geo = this.batch.geoId(o.type, o.variant ?? 0, 0);
    const id = this.batch.alloc(geo);
    if (id < 0) return null;
    const b = {
      id, type: o.type, variant: o.variant ?? 0,
      p: new THREE.Vector3(o.x, o.y, o.z), v: new THREE.Vector3(o.vx || 0, o.vy || 0, o.vz || 0),
      q: new THREE.Quaternion().setFromEuler(_e.set(Math.random() * 6, Math.random() * 6, Math.random() * 6)),
      w: new THREE.Vector3((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8),
      scale: o.scale || 1, sleep: 0, age: 0, life: o.life ?? 30,
      flutter: o.flutter ?? 1, bounce: o.bounce ?? 0.35,
      target: o.target || null, swirl: o.swirl || 0, homing: o.homing || 0, tag: o.tag || null,
      color: o.color || garmentColor(o.type, o.kind || 'dirty', Math.random()),
    };
    this.batch.set(id, null, null, b.color);
    this.bodies.push(b);
    return b;
  }

  _settle(b) {
    if (!b) return;
    if (b.target) { this.batch.release(b.id); return; }
    const g = this.heightAt(b.p.x, b.p.z);
    const loose = { id: b.id, x: b.p.x, z: b.p.z, off: Math.max(0, b.p.y - g.h), q: b.q.clone(), scale: b.scale, age: 0, life: 45 + Math.random() * 30, onMound: g.onMound, chk: Math.random() * 0.4, fade: -1 };
    this.loose.push(loose);
    if (this.loose.length > this.maxLoose) { const old = this.loose.shift(); this.batch.release(old.id); }
    if (this.onSettle) this.onSettle(b);
  }

  update(dt) {
    dt = Math.min(dt, 1 / 30);
    const B = this.bounds;
    for (let i = this.bodies.length - 1; i >= 0; i--) {
      const b = this.bodies[i];
      b.age += dt;
      if (b.target) {
        // vuelo guiado (lavado mágico): espiral hacia el objetivo
        _p.copy(b.target).sub(b.p);
        const d = _p.length();
        if (d < 0.8 || b.age > b.life) {
          this.batch.release(b.id);
          this.bodies.splice(i, 1);
          if (this.onArrive) this.onArrive(b);
          continue;
        }
        _p.normalize();
        const desired = _p.clone().multiplyScalar(Math.min(28, 6 + b.age * 14));
        const tang = _n.set(-_p.z, 0, _p.x).multiplyScalar(b.swirl * Math.max(0, 1 - b.age * 0.35));
        desired.add(tang);
        desired.y += Math.max(0, 1.5 - b.age) * 6;
        b.v.lerp(desired, Math.min(1, dt * (1.5 + b.homing)));
        b.p.addScaledVector(b.v, dt);
      } else {
        b.v.y -= this.gravity * dt * (b.flutter > 0.5 ? 0.82 : 1);
        // resistencia del aire + aleteo de la tela
        const sp = b.v.length();
        const drag = 0.35 * b.flutter;
        b.v.multiplyScalar(1 / (1 + drag * dt * (0.4 + sp * 0.05)));
        if (sp > 1.5 && b.flutter > 0) {
          b.v.x += (Math.random() - 0.5) * 6 * dt * b.flutter;
          b.v.z += (Math.random() - 0.5) * 6 * dt * b.flutter;
          b.v.y += Math.random() * 2.5 * dt * b.flutter;
        }
        b.p.addScaledVector(b.v, dt);
        // paredes
        if (B) {
          if (b.p.x < B.minX) { b.p.x = B.minX; b.v.x = Math.abs(b.v.x) * 0.3; }
          if (b.p.x > B.maxX) { b.p.x = B.maxX; b.v.x = -Math.abs(b.v.x) * 0.3; }
          if (b.p.z < B.minZ && !B.openNorth?.(b.p.x)) { b.p.z = B.minZ; b.v.z = Math.abs(b.v.z) * 0.3; }
          if (b.p.z > B.maxZ) { b.p.z = B.maxZ; b.v.z = -Math.abs(b.v.z) * 0.3; }
          if (b.p.y > B.maxY) { b.p.y = B.maxY; b.v.y = -Math.abs(b.v.y) * 0.2; }
        }
        const g = this.heightAt(b.p.x, b.p.z);
        const floor = g.h + 0.04;
        if (b.p.y < floor) {
          b.p.y = floor;
          if (b.v.y < 0) b.v.y = -b.v.y * b.bounce * (Math.random() * 0.5 + 0.5);
          b.v.x *= 0.55; b.v.z *= 0.55;
          b.w.multiplyScalar(0.5);
          // deslizar por la ladera de la montaña
          if (g.onMound && g.n) { b.v.x += g.n.x * 3 * dt * 10; b.v.z += g.n.z * 3 * dt * 10; }
          // tender a quedar plana sobre la superficie
          _q.setFromUnitVectors(_up, g.n || _up);
          _q2.setFromAxisAngle(_up, b.age * 3.1 + b.id);
          _q.multiply(_q2);
          b.q.slerp(_q, Math.min(1, dt * 10));
          if (b.v.lengthSq() < 0.5) b.sleep += dt; else b.sleep = 0;
        } else {
          b.sleep = 0;
          const wl = b.w.length();
          if (wl > 0) { _q.setFromAxisAngle(_n.copy(b.w).divideScalar(wl), wl * dt); b.q.premultiply(_q); }
        }
        if (b.sleep > 0.25 || b.age > b.life) {
          this.bodies.splice(i, 1);
          this._settle(b);
          continue;
        }
      }
      // estiramiento visual según la velocidad (efecto "tela al viento")
      const st = Math.min(0.35, b.v.length() * 0.015);
      _s.set(b.scale * (1 + st), b.scale, b.scale * (1 - st * 0.5));
      _m.compose(b.p, b.q, _s);
      this.mesh.setMatrixAt(b.id, _m);
    }
    // prendas sueltas: acompañan a la superficie y se funden con el montón
    for (let i = this.loose.length - 1; i >= 0; i--) {
      const l = this.loose[i];
      l.age += dt;
      // sin ropa real debajo (recogida, bajo una máquina, fuera del edificio): fundido rápido
      if (this.backed && l.fade < 0 && (l.chk -= dt) <= 0) { l.chk = 0.4; if (!this.backed(l.x, l.z)) l.fade = l.age; }
      const quick = l.fade >= 0 ? (l.age - l.fade) / 0.7 : 0;
      if (l.age > l.life || quick >= 1) { this.batch.release(l.id); this.loose.splice(i, 1); continue; }
      if (l.fade < 0 && (i + Math.floor(l.age * 4)) % 3 !== 0 && l.age > 1) continue; // refresco escalonado
      const g = this.heightAt(l.x, l.z);
      const sink = Math.max(0, (l.age - (l.life - 6)) / 6, quick);
      _s.setScalar(l.scale * (1 - sink * 0.7));
      _p.set(l.x, g.h + Math.min(l.off, 0.3) * (1 - sink) + 0.03 - sink * 0.15, l.z);
      _m.compose(_p, l.q, _s);
      this.mesh.setMatrixAt(l.id, _m);
    }
  }

  clear() {
    for (const b of this.bodies) this.batch.release(b.id);
    for (const l of this.loose) this.batch.release(l.id);
    this.bodies = []; this.loose = [];
  }

  dispose() { this.batch.dispose(); }
}

/**
 * Pequeños montones/pilas para estaciones (carritos, bandejas, mesas,
 * estanterías, tambores, suelo). Cada "display" reserva un rango de
 * instancias del batch compartido y muestra un número proporcional (log)
 * a la cantidad real.
 */
export class MiniPiles {
  constructor(maxInstances = 6000) {
    this.batch = new GarmentBatch(maxInstances, { castShadow: false, name: 'mini' });
    this.mesh = this.batch.mesh;
    this.displays = new Set();
  }

  /**
   * opts: { slots, layout: 'heap'|'stack'|'shelf'|'drum', w, d, h, mix, kind, seed }
   * Devuelve un display con set(count, kind) y setTransform(matrix).
   */
  create(opts) {
    const d = new MiniDisplay(this, opts);
    this.displays.add(d);
    return d;
  }

  remove(d) { d.clear(); this.displays.delete(d); }
  dispose() { this.batch.dispose(); }
}

class MiniDisplay {
  constructor(owner, { slots = 30, layout = 'heap', w = 1, d = 1, h = 1, mix, kind = 'dirty', seed = 1, full = 2500, rows = 4, cols = 6, levels = 4, palette = null, scale = 0 }) {
    this.o = owner; this.batch = owner.batch;
    this.palette = palette;
    this.scale = scale;
    this.layout = layout; this.w = w; this.d = d; this.h = h;
    this.full = full; this.kind = kind;
    this.base = new THREE.Matrix4();
    this.items = [];
    const rand = rng(seed * 7919 + 3);
    const table = buildMixTable(mix);
    for (let i = 0; i < slots; i++) {
      const type = pickFromMix(table, rand());
      this.items.push({ type, variant: rand() < 0.5 ? 0 : 1, r: rand(), id: -1, a: rand(), b: rand(), c: rand(), yaw: rand() * 6.28 });
    }
    this.rows = rows; this.cols = cols; this.levels = levels;
    this.shown = 0;
    this.local = [];
    this._layout();
  }

  _layout() {
    const n = this.items.length;
    this.local = this.items.map((it, i) => {
      const m = new THREE.Matrix4();
      if (this.layout === 'drum') {
        // dentro de un tambor (eje Z local): prendas repartidas por el cilindro
        const ang = it.b * Math.PI * 2;
        const rr = (0.35 + it.a * 0.65) * this.w * 0.5;
        _p.set(Math.cos(ang) * rr, Math.sin(ang) * rr, (it.c - 0.5) * this.d * 0.8);
        _e.set(it.a * 6.28, it.yaw, it.c * 6.28);
        _q.setFromEuler(_e);
        _s.setScalar(0.62);
      } else if (this.layout === 'heap') {
        // capas en forma de montoncito
        const layer = Math.floor(i / 8);
        const rr = Math.sqrt(it.a) * (1 - layer * 0.08);
        const ang = it.b * Math.PI * 2;
        _p.set(Math.cos(ang) * rr * this.w * 0.42, 0.03 + layer * this.h * 0.12 + it.c * 0.05, Math.sin(ang) * rr * this.d * 0.42);
        _e.set((it.c - 0.5) * 0.7, it.yaw, (it.a - 0.5) * 0.7);
        _q.setFromEuler(_e);
        _s.setScalar(this.scale || 0.62);
      } else if (this.layout === 'stack' || this.layout === 'shelf') {
        // prendas dobladas apiladas en rejilla
        const perCol = this.levels;
        const col = Math.floor(i / perCol) % this.cols;
        const row = Math.floor(i / (perCol * this.cols));
        const lvl = i % perCol;
        const cw = this.w / this.cols, rd = this.d / Math.max(1, this.rows);
        _p.set(-this.w / 2 + cw * (col + 0.5) + (it.a - 0.5) * 0.03, lvl * 0.085 + 0.04, -this.d / 2 + rd * (row + 0.5) + (it.b - 0.5) * 0.03);
        _q.setFromAxisAngle(_up, (it.c - 0.5) * 0.12);
        _s.set(Math.min(1, cw / 0.47), 1, Math.min(1, rd / 0.36));
      }
      m.compose(_p, _q, _s);
      return m;
    });
  }

  setTransform(matrix) { this.base.copy(matrix); this._refresh(true); }

  /** Número real → número de instancias visibles (escala logarítmica). */
  set(count, kind = this.kind) {
    const n = this.items.length;
    let shown = 0;
    if (count > 0) shown = Math.max(1, Math.min(n, Math.round(n * Math.min(1, Math.log10(1 + count) / Math.log10(1 + this.full)))));
    if (this.layout === 'stack' || this.layout === 'shelf') shown = count > 0 ? Math.max(1, Math.min(n, Math.ceil(n * Math.min(1, count / this.full)))) : 0;
    const kindChanged = kind !== this.kind;
    this.kind = kind;
    if (shown === this.shown && !kindChanged) return;
    this.shown = shown;
    this._refresh(kindChanged);
  }

  _refresh(all) {
    const folded = this.layout === 'stack' || this.layout === 'shelf';
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      if (i < this.shown) {
        const geo = folded ? this.batch.folded : this.batch.geoId(it.type, it.variant, 0);
        if (it.id < 0) { it.id = this.batch.alloc(geo); all = true; }
        if (it.id < 0) continue;
        if (all || it.fresh !== true) {
          _m.multiplyMatrices(this.base, this.local[i]);
          this.batch.set(it.id, geo, _m, garmentColor(it.type, this.kind, it.r, _c, this.palette));
          it.fresh = true;
        }
      } else if (it.id >= 0) { this.batch.release(it.id); it.id = -1; it.fresh = false; }
    }
  }

  /** Para tambores giratorios: aplica una matriz extra (rotación) a todo. */
  spin(extra) {
    for (let i = 0; i < this.shown; i++) {
      const it = this.items[i];
      if (it.id < 0) continue;
      _m.multiplyMatrices(this.base, extra).multiply(this.local[i]);
      this.batch.mesh.setMatrixAt(it.id, _m);
    }
  }

  clear() { for (const it of this.items) if (it.id >= 0) { this.batch.release(it.id); it.id = -1; } this.shown = 0; }
}

/**
 * Muchos montoncitos de ropa (pasillos, ropa soltada) en UN solo BatchedMesh.
 * Cada montón muestra un número acotado de prendas en forma de cúpula; el
 * número visible y el tamaño siguen al contador real.
 */
export class HeapField {
  constructor(maxInstances = 3000) {
    this.batch = new GarmentBatch(maxInstances, { castShadow: false, name: 'heaps' });
    this.mesh = this.batch.mesh;
    this.heaps = new Map();
  }

  /** opts: { id, x, z, R, H, base, mix, kind, palette, seed, slots } */
  add(o) {
    const rand = rng((o.seed || 1) * 31 + 7);
    const table = buildMixTable(o.mix);
    const slots = o.slots || 28;
    const items = [];
    for (let i = 0; i < slots; i++) {
      const type = pickFromMix(table, rand());
      const a = rand() * Math.PI * 2, rr = Math.sqrt(rand());
      items.push({
        type, variant: rand() < 0.5 ? 0 : 1, u: Math.cos(a) * rr, v: Math.sin(a) * rr, rr,
        yaw: rand() * 6.28, tilt: (rand() - 0.5) * 1.2, roll: (rand() - 0.5) * 1.2, lift: rand(), sc: 0.8 + rand() * 0.45,
        order: rand(), color: garmentColor(type, o.kind || 'dirty', rand(), new THREE.Color(), o.palette || null), id: -1,
      });
    }
    items.sort((p, q) => p.order - q.order);
    const h = { ...o, items, count: -1, f: 0 };
    this.heaps.set(o.id, h);
    return h;
  }

  remove(id) {
    const h = this.heaps.get(id);
    if (!h) return;
    for (const it of h.items) if (it.id >= 0) { this.batch.release(it.id); it.id = -1; }
    this.heaps.delete(id);
  }

  heightAt(h, wx, wz) {
    if (h.f <= 0) return 0;
    const R = h.R * (0.35 + 0.65 * Math.min(1, h.f)) * (h.f > 1 ? Math.pow(h.f, 0.5) : 1);
    const dx = wx - h.x, dz = wz - h.z;
    const d2 = (dx * dx + dz * dz) / (R * R);
    if (d2 >= 1) return 0;
    return h.H * Math.min(1.6, h.f) * Math.pow(1 - d2, 0.9);
  }

  set(id, count) {
    const h = this.heaps.get(id);
    if (!h || h.count === count) return;
    h.count = count;
    const f = count <= 0 ? 0 : Math.min(1.8, Math.max(0.15, Math.cbrt(count / h.base)));
    h.f = f;
    const R = h.R * (0.35 + 0.65 * Math.min(1, f)) * (f > 1 ? Math.pow(f, 0.5) : 1);
    const show = count <= 0 ? 0 : Math.min(h.items.length, Math.max(1, Math.min(count, Math.ceil(h.items.length * Math.min(1, 0.25 + f * 0.75)))));
    h.items.forEach((it, k) => {
      if (k >= show) { if (it.id >= 0) { this.batch.release(it.id); it.id = -1; } return; }
      const geo = this.batch.geoId(it.type, it.variant, 0);
      if (it.id < 0) { it.id = this.batch.alloc(geo); if (it.id < 0) return; this.batch.set(it.id, null, null, it.color); }
      const wx = h.x + it.u * R, wz = h.z + it.v * R;
      const y = this.heightAt(h, wx, wz) * (0.55 + it.lift * 0.4) + 0.02;
      _e.set(it.tilt, it.yaw, it.roll);
      _q.setFromEuler(_e);
      _s.setScalar(it.sc * (h.scale || 1));
      _p.set(wx, y, wz);
      _m.compose(_p, _q, _s);
      this.batch.mesh.setMatrixAt(it.id, _m);
    });
  }

  dispose() { this.batch.dispose(); }
}
