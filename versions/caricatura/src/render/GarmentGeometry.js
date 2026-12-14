// Geometrías procedurales de prendas: siluetas 2D reales (camisa, pantalón...)
// subdivididas y "arrugadas" con ruido para parecer tela caída. Dos variantes
// por tipo + versión de bajo detalle (LOD) + prenda doblada.
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GARMENT_TYPES } from '../sim/garments.js';

export const OUTLINES = {
  shirt: [[-0.08, 0.33], [-0.26, 0.3], [-0.47, 0.17], [-0.39, 0.04], [-0.25, 0.11], [-0.25, -0.34], [0.25, -0.34], [0.25, 0.11], [0.39, 0.04], [0.47, 0.17], [0.26, 0.3], [0.08, 0.33], [0.0, 0.26]],
  jacket: [[-0.07, 0.36], [-0.27, 0.32], [-0.52, -0.05], [-0.58, -0.36], [-0.45, -0.38], [-0.36, -0.05], [-0.27, 0.06], [-0.27, -0.38], [0.27, -0.38], [0.27, 0.06], [0.36, -0.05], [0.45, -0.38], [0.58, -0.36], [0.52, -0.05], [0.27, 0.32], [0.07, 0.36], [0.0, 0.22]],
  uniform: [[-0.08, 0.34], [-0.25, 0.31], [-0.5, -0.02], [-0.55, -0.32], [-0.44, -0.34], [-0.35, -0.04], [-0.25, 0.08], [-0.25, -0.42], [0.25, -0.42], [0.25, 0.08], [0.35, -0.04], [0.44, -0.34], [0.55, -0.32], [0.5, -0.02], [0.25, 0.31], [0.08, 0.34], [0.0, 0.25]],
  pants: [[-0.2, 0.5], [0.2, 0.5], [0.25, -0.5], [0.05, -0.5], [0.0, 0.08], [-0.05, -0.5], [-0.25, -0.5]],
  shorts: [[-0.22, 0.25], [0.22, 0.25], [0.29, -0.2], [0.04, -0.23], [0.0, 0.02], [-0.04, -0.23], [-0.29, -0.2]],
  dress: [[-0.08, 0.46], [-0.14, 0.46], [-0.17, 0.18], [-0.13, 0.02], [-0.4, -0.5], [0.4, -0.5], [0.13, 0.02], [0.17, 0.18], [0.14, 0.46], [0.08, 0.46], [0.0, 0.34]],
  socks: [[-0.07, 0.34], [0.07, 0.34], [0.07, -0.08], [0.2, -0.12], [0.27, -0.18], [0.22, -0.26], [-0.04, -0.26], [-0.08, -0.18]],
  underwear: [[-0.24, 0.14], [0.24, 0.14], [0.22, 0.02], [0.1, -0.1], [0.05, -0.22], [-0.05, -0.22], [-0.1, -0.1], [-0.22, 0.02]],
  boxers: [[-0.25, 0.21], [0.25, 0.21], [0.29, -0.19], [0.04, -0.21], [0.0, -0.04], [-0.04, -0.21], [-0.29, -0.19]],
  towel: [[-0.28, 0.45], [0.28, 0.45], [0.28, -0.45], [-0.28, -0.45]],
  sheet: [[-0.5, 0.5], [0.5, 0.5], [0.5, -0.5], [-0.5, -0.5]],
};

// ruido de valor 3D sencillo para arrugas
function hash3(x, y, z, s) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 1274126177) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise3(x, y, z, s) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const l = (a, b, t) => a + (b - a) * t;
  const c = (dx, dy, dz) => hash3(xi + dx, yi + dy, zi + dz, s);
  return l(l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v),
    l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v), w);
}

function subdivide(geo, levels) {
  let g = geo.index ? geo.toNonIndexed() : geo;
  for (let l = 0; l < levels; l++) {
    const p = g.attributes.position.array, uv = g.attributes.uv.array;
    const np = [], nu = [];
    for (let t = 0; t < p.length / 9; t++) {
      const P = (i) => [p[t * 9 + i * 3], p[t * 9 + i * 3 + 1], p[t * 9 + i * 3 + 2]];
      const U = (i) => [uv[t * 6 + i * 2], uv[t * 6 + i * 2 + 1]];
      const a = P(0), b = P(1), c = P(2), ua = U(0), ub = U(1), uc = U(2);
      const m = (x, y) => x.map((v, i) => (v + y[i]) / 2);
      const ab = m(a, b), bc = m(b, c), ca = m(c, a), uab = m(ua, ub), ubc = m(ub, uc), uca = m(uc, ua);
      for (const [x, y, z, ux, uy, uz] of [[a, ab, ca, ua, uab, uca], [ab, b, bc, uab, ub, ubc], [ca, bc, c, uca, ubc, uc], [ab, bc, ca, uab, ubc, uca]]) {
        np.push(...x, ...y, ...z); nu.push(...ux, ...uy, ...uz);
      }
    }
    g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(np, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(nu, 2));
  }
  return g;
}

function shapeFrom(points, scale) {
  const s = new THREE.Shape();
  points.forEach(([x, y], i) => (i ? s.lineTo(x * scale, y * scale) : s.moveTo(x * scale, y * scale)));
  s.closePath();
  return s;
}

function crumple(geo, { seed, amp, freq, bend, scale }) {
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  const fdir = [Math.cos(seed * 1.7), Math.sin(seed * 1.7)];
  const fdir2 = [Math.cos(seed * 2.9 + 1), Math.sin(seed * 2.9 + 1)];
  const detail = new Float64Array(pos.count);
  let dmin = Infinity, dmax = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const nx = v.x / scale, nz = v.z / scale;
    let y = (vnoise3(nx * freq, nz * freq, 0.5, seed) - 0.5) * amp * 2;
    y += (vnoise3(nx * freq * 2.3, nz * freq * 2.3, 3.5, seed + 9) - 0.5) * amp * 0.8;
    // pliegues largos de tela caída: crestas redondeadas y valles marcados
    const f1 = Math.sin((nx * fdir[0] + nz * fdir[1]) * 9 + seed);
    const f2 = Math.sin((nx * fdir2[0] + nz * fdir2[1]) * 6.5 + seed * 0.7);
    y += (1 - Math.abs(f1)) * amp * 0.75 - amp * 0.35;
    y += (1 - Math.abs(f2)) * amp * 0.45 - amp * 0.2;
    detail[i] = y;
    if (y < dmin) dmin = y; if (y > dmax) dmax = y;
    // curvatura general: los bordes caen
    const r2 = nx * nx + nz * nz;
    y += bend * (0.25 - r2) * scale;
    // ligero desplazamiento lateral para romper la silueta
    v.x += (vnoise3(nx * 3, nz * 3, 7.1, seed) - 0.5) * 0.05 * scale;
    v.z += (vnoise3(nx * 3, nz * 3, 9.3, seed) - 0.5) * 0.05 * scale;
    pos.setXYZ(i, v.x, y * scale, v.z);
  }
  pos.needsUpdate = true;
  // oclusión ambiental por vértice: los valles de los pliegues quedan en sombra
  const col = new Float32Array(pos.count * 3);
  const span = Math.max(1e-6, dmax - dmin);
  for (let i = 0; i < pos.count; i++) {
    const t = Math.min(1, Math.max(0, (detail[i] - dmin) / span));
    const ao = 0.58 + 0.42 * Math.pow(t, 0.7);
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = ao;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

function garmentGeo(typeId, scale, variant, detail) {
  const outline = OUTLINES[typeId];
  let geo;
  if (typeId === 'sheet' || typeId === 'towel') {
    const w = (outline[1][0] - outline[0][0]) * scale, h = (outline[0][1] - outline[2][1]) * scale;
    const seg = detail === 'hi' ? (typeId === 'sheet' ? 14 : 10) : 3;
    geo = new THREE.PlaneGeometry(w, h, seg, seg);
    geo = geo.toNonIndexed();
  } else {
    geo = new THREE.ShapeGeometry(shapeFrom(outline, scale), 2);
    // UV a partir de la posición
    const p = geo.attributes.position;
    const uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i) * 2; uv[i * 2 + 1] = p.getY(i) * 2; }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo = subdivide(geo, detail === 'hi' ? 2 : 0);
  }
  geo.deleteAttribute('normal');
  geo.rotateX(-Math.PI / 2);
  geo = mergeVertices(geo, 1e-4);
  const big = typeId === 'sheet' || typeId === 'towel' ? 1.4 : 1;
  crumple(geo, {
    seed: variant * 31 + typeId.length * 7,
    amp: (detail === 'hi' ? 0.09 : 0.055) * big,
    freq: typeId === 'sheet' ? 4 : 3,
    bend: 0.12 + variant * 0.05,
    scale,
  });
  geo.computeVertexNormals();
  // UV escalada para la trama de tela
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2.2, uv.getY(i) * 2.2);
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  geo.userData.support = supportPoints(geo);
  return geo;
}

/**
 * Puntos de apoyo de una prenda: los vértices más bajos y los más alejados del centro (bordes caídos,
 * puntas de mangas y perneras), más una muestra repartida. Con ellos se calcula en microsegundos cuánto
 * baja la prenda bajo su origen con cualquier giro, para apoyarla SOBRE el suelo y no dentro de él.
 */
function supportPoints(geo) {
  const p = geo.attributes.position, n = p.count;
  const idx = new Set();
  const by = (f, k) => [...Array(n).keys()].sort((a, b) => f(a) - f(b)).slice(0, k).forEach((i) => idx.add(i));
  by((i) => p.getY(i), 10);
  by((i) => -Math.hypot(p.getX(i), p.getZ(i)), 12);
  by((i) => p.getX(i), 3); by((i) => -p.getX(i), 3); by((i) => p.getZ(i), 3); by((i) => -p.getZ(i), 3);
  for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 16))) idx.add(i);
  const out = new Float32Array(idx.size * 3);
  let k = 0;
  for (const i of idx) { out[k++] = p.getX(i); out[k++] = p.getY(i); out[k++] = p.getZ(i); }
  return out;
}

/** Cuánto baja (en metros, ≥ 0) la prenda por debajo de su origen con el giro q y la escala s. */
export function sinkDepth(geo, q, s = 1) {
  const a = geo.userData.support;
  if (!a) return 0;
  // y de q·v sin construir vectores: fila Y de la matriz de rotación
  const { x, y, z, w } = q;
  const r0 = 2 * (x * y + w * z), r1 = 1 - 2 * (x * x + z * z), r2 = 2 * (y * z - w * x);
  let min = 0;
  for (let i = 0; i < a.length; i += 3) {
    const v = r0 * a[i] + r1 * a[i + 1] + r2 * a[i + 2];
    if (v < min) min = v;
  }
  return -min * s;
}

function foldedGeo() {
  const g = new THREE.BoxGeometry(0.44, 0.075, 0.34, 6, 2, 5);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const ex = 1 - Math.pow(Math.abs(v.x) / 0.22, 6), ez = 1 - Math.pow(Math.abs(v.z) / 0.17, 6);
    if (v.y > 0) v.y += 0.018 * Math.max(0, ex) * Math.max(0, ez);
    // bordes redondeados por el doblez
    if (Math.abs(v.x) > 0.2) v.y *= 0.8;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const k = p.getY(i) > 0 ? 1 : 0.7; col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = k; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeBoundingBox();
  g.userData.support = supportPoints(g);
  return g;
}

let LIB = null;

/** Biblioteca de geometrías: hi[type][variant], lo[type], folded. Se construye una vez. */
export function garmentLibrary() {
  if (LIB) return LIB;
  const hi = [], lo = [];
  GARMENT_TYPES.forEach((t) => {
    const s = t.size;
    hi.push([garmentGeo(t.id, s, 0, 'hi'), garmentGeo(t.id, s, 1, 'hi')]);
    lo.push(garmentGeo(t.id, s, 2, 'lo'));
  });
  LIB = { hi, lo, folded: foldedGeo() };
  return LIB;
}
