// Geometrías procedurales de prendas: siluetas 2D reales (camisa, pantalón...)
// subdivididas y "arrugadas" con ruido para parecer tela caída. Dos variantes
// por tipo + versión de bajo detalle (LOD) + prenda doblada.
import * as THREE from 'three';
import { GARMENT_TYPES } from '../sim/garments.js';
import { smoothOutline, typeMapper, FOLDED_CELL } from './GarmentAtlas.js';

export { OUTLINES } from './outlines.js';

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

function insidePoly(pts, x, y) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/** Punto más cercano del contorno y distancia a él. */
function nearestOnPoly(pts, x, y, out) {
  let bd = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1e-9;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
    const qx = ax + dx * t, qy = ay + dy * t, d = (x - qx) ** 2 + (y - qy) ** 2;
    if (d < bd) { bd = d; out[0] = qx; out[1] = qy; }
  }
  return Math.sqrt(bd);
}

/**
 * Malla de tela: rejilla regular dentro de la silueta suavizada; los vértices
 * del borde se ajustan al contorno. Devuelve posiciones en unidades de prenda.
 */
function clothGrid(pts, res) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const cs = Math.max(x1 - x0, y1 - y0) / res;
  const nx = Math.ceil((x1 - x0) / cs) + 2, ny = Math.ceil((y1 - y0) / cs) + 2;
  const gx = (i) => x0 - cs * 0.5 + i * cs, gy = (j) => y0 - cs * 0.5 + j * cs;
  const kept = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (insidePoly(pts, gx(i) + cs / 2, gy(j) + cs / 2)) kept[j * nx + i] = 1;
  const vid = new Int32Array((nx + 1) * (ny + 1)).fill(-1);
  const pos = [], idx = [], near = [0, 0];
  const cellK = (i, j) => (i >= 0 && j >= 0 && i < nx && j < ny ? kept[j * nx + i] : 0);
  const vert = (i, j) => {
    const k = j * (nx + 1) + i;
    if (vid[k] >= 0) return vid[k];
    let x = gx(i), y = gy(j);
    const all = cellK(i - 1, j - 1) && cellK(i, j - 1) && cellK(i - 1, j) && cellK(i, j);
    if (!all) { nearestOnPoly(pts, x, y, near); x = near[0]; y = near[1]; } // borde: sobre el contorno
    vid[k] = pos.length / 3; pos.push(x, y, 0);
    return vid[k];
  };
  // triángulo válido: área positiva (mismo sentido que la rejilla) y no degenerado
  const tri = (a, b, c) => {
    const ax = pos[a * 3], ay = pos[a * 3 + 1], bx = pos[b * 3], by = pos[b * 3 + 1], cx = pos[c * 3], cy = pos[c * 3 + 1];
    if ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax) > cs * cs * 0.02) idx.push(a, b, c);
  };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (!kept[j * nx + i]) continue;
    const a = vert(i, j), b = vert(i + 1, j), c = vert(i + 1, j + 1), d = vert(i, j + 1);
    if ((i + j) & 1) { tri(a, b, c); tri(a, c, d); } else { tri(a, b, d); tri(b, c, d); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

// volumen de cada prenda (dos capas de tela, mangas y perneras tubulares) y tamaño de sus arrugas
const PUFF = { shirt: 0.016, uniform: 0.018, jacket: 0.028, pants: 0.024, shorts: 0.018, dress: 0.01, socks: 0.022, underwear: 0.01, boxers: 0.013, towel: 0.012, sheet: 0.004 };
const WRINKLE = { sheet: 1.6, towel: 0.85, jacket: 0.9, pants: 1.1, dress: 1.3, shirt: 1.15, uniform: 1.1 };

function ridged(x, y, s) { return 1 - Math.abs(vnoise3(x, y, 0.37, s) * 2 - 1); }

function garmentGeo(typeIndex, typeId, scale, variant, detail) {
  const pts = smoothOutline(typeId);
  // densidad según el tamaño real (~5 cm por celda en alto detalle)
  const spanM = Math.max(...pts.map((q) => Math.abs(q[0]))) * 2 * scale;
  const hiRes = Math.max(10, Math.min(18, Math.round(Math.max(spanM, scale) / 0.055)));
  const res = detail === 'hi' ? hiRes : Math.max(6, Math.round(hiRes / 1.8));
  let geo = clothGrid(pts, res);
  const p = geo.attributes.position, n = p.count;
  const m = typeMapper(typeIndex);
  const uv = new Float32Array(n * 2), col = new Float32Array(n * 3);
  const seed = variant * 31 + typeId.length * 7;
  const puff = PUFF[typeId] ?? 0.025, wk = WRINKLE[typeId] ?? 1;
  const amp = (detail === 'hi' ? 0.06 : 0.04) * wk;
  const fa = seed * 1.7, dir = [Math.cos(fa), Math.sin(fa)];
  const near = [0, 0];
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, span = Math.max(x1 - x0, y1 - y0);
  const hgt = new Float32Array(n);
  let hmin = Infinity, hmax = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = p.getX(i), y = p.getY(i);
    const [u, v] = m.uv(x, y); uv[i * 2] = u; uv[i * 2 + 1] = v;
    const dEdge = insidePoly(pts, x, y) ? nearestOnPoly(pts, x, y, near) : 0;
    // volumen: perfil redondeado desde el borde (las piezas estrechas quedan tubulares)
    const body = puff * Math.sqrt(Math.min(1, dEdge / 0.075));
    // arrugas orgánicas: ruido "ridged" con dominio deformado + pliegues largos de caída
    const nx = (x - cx) / span, ny = (y - cy) / span;
    const wx = nx + (vnoise3(nx * 2.2, ny * 2.2, 5.5, seed) - 0.5) * 0.35, wy = ny + (vnoise3(nx * 2.2, ny * 2.2, 8.5, seed) - 0.5) * 0.35;
    let wr = (ridged(wx * 4.5, wy * 4.5, seed) ** 2 - 0.45) * amp;
    wr += (ridged(wx * 9.5, wy * 9.5, seed + 3) ** 3 - 0.3) * amp * 0.45;
    const fold = Math.sin((wx * dir[0] + wy * dir[1]) * 8 + seed);
    wr += (Math.pow(1 - Math.abs(fold), 3) - 0.25) * amp * 0.9;
    // la tela cae por los bordes y se curva un poco en conjunto
    const r2 = nx * nx + ny * ny;
    const droop = (0.12 + variant * 0.04) * (0.2 - r2) * 0.35;
    const edge = -Math.max(0, 0.02 - dEdge) * 0.6;
    const yv = body + wr * Math.min(1, 0.35 + dEdge * 8) + droop + edge;
    hgt[i] = wr; hmin = Math.min(hmin, wr); hmax = Math.max(hmax, wr);
    // ligero desplazamiento lateral: silueta irregular de tela real
    const jx = (vnoise3(nx * 3, ny * 3, 7.1, seed) - 0.5) * 0.04, jy = (vnoise3(nx * 3, ny * 3, 9.3, seed) - 0.5) * 0.04;
    p.setXYZ(i, (x + jx) * scale, (y + jy) * scale, yv * scale);
    col[i * 3] = dEdge;
  }
  // oclusión: valles de las arrugas y borde que toca el suelo, algo más oscuros
  const span2 = Math.max(1e-6, hmax - hmin);
  for (let i = 0; i < n; i++) {
    const t = Math.min(1, Math.max(0, (hgt[i] - hmin) / span2)), e = Math.min(1, Math.max(0, col[i * 3] / 0.05));
    const ao = (0.7 + 0.3 * Math.pow(t, 0.6)) * (0.8 + 0.2 * e);
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = ao;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // plano XY con relieve en +Z → tumbado (XZ) con relieve hacia +Y
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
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
  const fm = typeMapper(FOLDED_CELL), fu = g.attributes.uv;
  for (let i = 0; i < fu.count; i++) { const [u, v] = fm.uv(fu.getX(i), fu.getY(i)); fu.setXY(i, u, v); }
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
  GARMENT_TYPES.forEach((t, i) => {
    const s = t.size;
    hi.push([garmentGeo(i, t.id, s, 0, 'hi'), garmentGeo(i, t.id, s, 1, 'hi')]);
    lo.push(garmentGeo(i, t.id, s, 2, 'lo'));
  });
  LIB = { hi, lo, folded: foldedGeo() };
  return LIB;
}
