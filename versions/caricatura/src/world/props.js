// Fábrica de props y utilidades de construcción de escenarios.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { label } from '../render/textures.js';

const matCache = new Map();

/** Material estándar cacheado por clave. */
export function mat(key, params) {
  if (matCache.has(key)) return matCache.get(key);
  const m = params.physical ? new THREE.MeshPhysicalMaterial(params.physical) : new THREE.MeshStandardMaterial(params);
  m.name = key;
  matCache.set(key, m);
  if (SHINY[key] != null) applyShine(m, SHINY[key]);
  return m;
}

// Reflejos: los metales y superficies pintadas usan el mapa de entorno a
// intensidad completa (el resto de la escena lo atenúa para no lavar el color).
let ENV = null;
const ENV_K = 0.28;
const SHINY = { steel: 0.7, darkSteel: 0.7, chrome: 1.0, gold: 1.1, brass: 1.0, copper: 1.0, glass: 1.2, whitePlastic: 0.6 };
const PENDING = new Map(); // materiales creados antes de conocer el entorno
export function setEnvMap(tex) {
  ENV = tex;
  for (const [m, k] of PENDING) applyShine(m, k);
  PENDING.clear();
  for (const [k, m] of matCache) if (SHINY[k] != null) applyShine(m, SHINY[k]);
}
export function applyShine(m, k = 1) {
  if (!m) return m;
  if (!ENV) { PENDING.set(m, k); return m; }
  // el entorno de estudio (RoomEnvironment) tiene paneles de luz muy intensos:
  // se atenúa para que el barniz y el cromo brillen sin quemar la imagen
  m.envMap = ENV; m.envMapIntensity = k * ENV_K; m.needsUpdate = true;
  return m;
}

export function clearMaterialCache() {
  for (const m of matCache.values()) m.dispose();
  matCache.clear();
}

export const M = {
  steel: () => mat('steel', { color: '#cfd5dc', metalness: 0.95, roughness: 0.24 }),
  darkSteel: () => mat('darkSteel', { color: '#4a4f57', metalness: 0.8, roughness: 0.4 }),
  chrome: () => mat('chrome', { color: '#ffffff', metalness: 1, roughness: 0.08 }),
  rubber: () => mat('rubber', { color: '#1a1a1c', metalness: 0, roughness: 0.85 }),
  black: () => mat('black', { color: '#111215', metalness: 0.2, roughness: 0.6 }),
  white: () => mat('whitePlastic', { color: '#f2f2f0', metalness: 0, roughness: 0.4 }),
  gold: () => mat('gold', { color: '#e8b64c', metalness: 1, roughness: 0.22 }),
  brass: () => mat('brass', { color: '#b5853a', metalness: 0.9, roughness: 0.35 }),
  copper: () => mat('copper', { color: '#c0703a', metalness: 0.9, roughness: 0.35 }),
  woodDark: () => mat('woodDark', { color: '#4a2f1c', metalness: 0, roughness: 0.7 }),
  wood: () => mat('woodMid', { color: '#8a5a35', metalness: 0, roughness: 0.65 }),
  leaf: () => mat('leaf', { color: '#2f7a35', metalness: 0, roughness: 0.75, side: THREE.DoubleSide }),
  trunk: () => mat('trunk', { color: '#6b4a2b', metalness: 0, roughness: 0.9 }),
  pot: () => mat('pot', { color: '#b0603a', metalness: 0, roughness: 0.8 }),
  glass: () => mat('glass', { physical: { color: '#cfe9ff', metalness: 0, roughness: 0.1, transparent: true, opacity: 0.28, depthWrite: false, clearcoat: 0.3, clearcoatRoughness: 0.2 } }),
  emissive: (color, intensity = 2) => mat(`emis:${color}:${intensity}`, { color: '#000000', emissive: color, emissiveIntensity: intensity, toneMapped: true }),
  color: (color, rough = 0.6, metal = 0) => mat(`c:${color}:${rough}:${metal}`, { color, roughness: rough, metalness: metal }),
  hazard: () => {
    if (matCache.has('hazard')) return matCache.get('hazard');
    const c = document.createElement('canvas'); c.width = 128; c.height = 128;
    const x = c.getContext('2d'); x.fillStyle = '#f2c200'; x.fillRect(0, 0, 128, 128);
    x.fillStyle = '#111'; for (let i = -128; i < 256; i += 64) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 32, 0); x.lineTo(i + 160, 128); x.lineTo(i + 128, 128); x.fill(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return mat('hazard', { map: t, roughness: 0.6 });
  },
};

export function box(w, h, d, material, { x = 0, y = 0, z = 0, ry = 0, cast = true, receive = true, round = 0 } = {}) {
  const g = round > 0 ? new RoundedBoxGeometry(w, h, d, 2, round) : new THREE.BoxGeometry(w, h, d);
  const m = new THREE.Mesh(g, material);
  m.position.set(x, y, z); m.rotation.y = ry;
  m.castShadow = cast; m.receiveShadow = receive;
  return m;
}

export function cyl(rt, rb, h, material, { x = 0, y = 0, z = 0, seg = 20, rx = 0, rz = 0, ry = 0, cast = true, open = false } = {}) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg, 1, open), material);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
  m.castShadow = cast; m.receiveShadow = true;
  return m;
}

export function sphere(r, material, { x = 0, y = 0, z = 0, seg = 16 } = {}) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.max(8, seg / 2)), material);
  m.position.set(x, y, z); m.castShadow = true;
  return m;
}

/** Cartel con texto. */
export function sign(text, { w = 4, h = 1, bg = '#1b1f2a', fg = '#ffffff', accent = null, glow = 0, sub = null, font } = {}) {
  const tex = label(text, { w: 1024, h: Math.round(1024 * h / w), bg, fg, accent, sub, font: font || `900 ${Math.round(1024 * h / w * 0.55)}px Inter, Arial Black, sans-serif` });
  const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, emissive: glow ? '#ffffff' : '#000000', emissiveMap: glow ? tex : null, emissiveIntensity: glow });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
  return mesh;
}

/** Texto de neón (transparente, emisivo). */
export function neonText(text, color, { w = 6, h = 1.2, intensity = 3 } = {}) {
  const tex = label(text, { w: 1024, h: Math.round(1024 * h / w), bg: null, fg: '#ffffff', font: `italic 900 ${Math.round(1024 * h / w * 0.6)}px Inter, Arial Black, sans-serif` });
  const m = new THREE.MeshBasicMaterial({ map: tex, color, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  m.color.multiplyScalar(intensity);
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
}

export function plant(scale = 1, potMat = M.pot()) {
  const g = new THREE.Group();
  g.add(cyl(0.35 * scale, 0.26 * scale, 0.6 * scale, potMat, { y: 0.3 * scale }));
  const leafGeo = new THREE.SphereGeometry(0.5, 7, 5);
  for (let i = 0; i < 6; i++) {
    const l = new THREE.Mesh(leafGeo, M.leaf());
    const a = i / 6 * Math.PI * 2;
    l.scale.set(0.35 * scale, 0.9 * scale, 0.12 * scale);
    l.position.set(Math.cos(a) * 0.25 * scale, 1.05 * scale, Math.sin(a) * 0.25 * scale);
    l.rotation.set(Math.sin(a) * 0.6, -a, Math.cos(a) * 0.6);
    l.castShadow = true;
    g.add(l);
  }
  return g;
}

export function palm(height = 7, seed = 0) {
  const g = new THREE.Group();
  const segs = 7;
  let x = 0, y = 0;
  const lean = 0.08 + (seed % 3) * 0.04;
  for (let i = 0; i < segs; i++) {
    const h = height / segs;
    const s = cyl(0.22 - i * 0.012, 0.25 - i * 0.012, h, M.trunk(), { x, y: y + h / 2, seg: 8 });
    s.rotation.z = -lean * 0.5;
    g.add(s);
    y += h * 0.98; x += lean * h * 0.5;
  }
  const leafShape = new THREE.Shape();
  leafShape.moveTo(0, 0); leafShape.quadraticCurveTo(0.6, 0.35, 3.2, 0); leafShape.quadraticCurveTo(0.6, -0.35, 0, 0);
  const leafGeo = new THREE.ShapeGeometry(leafShape, 6);
  for (let i = 0; i < 9; i++) {
    const l = new THREE.Mesh(leafGeo, M.leaf());
    l.position.set(x, y, 0);
    l.rotation.set(-Math.PI / 2 + 0.5, i / 9 * Math.PI * 2 + seed, 0, 'YXZ');
    l.rotation.order = 'YXZ';
    l.rotation.y = i / 9 * Math.PI * 2 + seed;
    l.rotation.x = 0.45;
    l.castShadow = true;
    g.add(l);
  }
  for (let i = 0; i < 3; i++) g.add(sphere(0.16, M.color('#5a3d1e', 0.7), { x: x + Math.cos(i * 2) * 0.2, y: y - 0.25, z: Math.sin(i * 2) * 0.2, seg: 8 }));
  return g;
}

export function barrel(color = '#2c5aa0') {
  const g = new THREE.Group();
  g.add(cyl(0.42, 0.42, 1.2, M.color(color, 0.5, 0.4), { y: 0.6, seg: 18 }));
  for (const yy of [0.2, 0.6, 1.0]) g.add(cyl(0.435, 0.435, 0.05, M.darkSteel(), { y: yy, seg: 18 }));
  return g;
}

export function crate(size = 1, color = '#9a6b3d') {
  const g = new THREE.Group();
  g.add(box(size, size, size, M.color(color, 0.8), { y: size / 2 }));
  const t = M.color('#6b4523', 0.8);
  for (const s of [-1, 1]) {
    g.add(box(size * 1.01, size * 0.12, size * 0.12, t, { y: size * 0.06, z: s * size * 0.45 }));
    g.add(box(size * 1.01, size * 0.12, size * 0.12, t, { y: size * 0.94, z: s * size * 0.45 }));
  }
  return g;
}

export function fluorescent(length = 2.4) {
  const g = new THREE.Group();
  g.add(box(length + 0.1, 0.08, 0.3, M.color('#d9dce0', 0.5, 0.5), { cast: false }));
  const tube = cyl(0.04, 0.04, length, M.emissive('#f4fbff', 3), { rz: Math.PI / 2, y: -0.07, cast: false, seg: 8 });
  g.add(tube);
  const tube2 = tube.clone(); tube2.position.z = 0.09; g.add(tube2);
  return g;
}

export function chandelier(color = '#ffd28a') {
  const g = new THREE.Group();
  g.add(cyl(0.02, 0.02, 2, M.gold(), { y: 1 }));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.05, 8, 32), M.gold());
  ring.rotation.x = Math.PI / 2; g.add(ring);
  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.04, 8, 24), M.gold());
  ring2.rotation.x = Math.PI / 2; ring2.position.y = 0.45; g.add(ring2);
  const bulb = new THREE.SphereGeometry(0.07, 8, 6);
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * Math.PI * 2;
    const b = new THREE.Mesh(bulb, M.emissive(color, 4));
    b.position.set(Math.cos(a) * 0.9, 0.12, Math.sin(a) * 0.9); g.add(b);
  }
  const crystal = new THREE.OctahedronGeometry(0.06);
  for (let i = 0; i < 24; i++) {
    const a = i / 24 * Math.PI * 2;
    const c = new THREE.Mesh(crystal, M.glass());
    c.position.set(Math.cos(a) * 0.75, -0.15 - (i % 3) * 0.1, Math.sin(a) * 0.75); g.add(c);
  }
  return g;
}

export function torch() {
  const g = new THREE.Group();
  g.add(box(0.12, 0.5, 0.12, M.woodDark(), { y: 0 }));
  g.add(cyl(0.12, 0.08, 0.18, M.darkSteel(), { y: 0.3 }));
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.35, 8), M.emissive('#ff8a2a', 6));
  flame.position.y = 0.52; flame.name = 'flame';
  g.add(flame);
  return g;
}

export function fan(radius = 1.6) {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.08, 8, 32), M.darkSteel());
  g.add(ring);
  const rotor = new THREE.Group(); rotor.name = 'rotor';
  for (let i = 0; i < 5; i++) {
    const b = box(radius * 0.9, 0.04, 0.4, M.steel(), { cast: false });
    b.position.x = radius * 0.45;
    const piv = new THREE.Group(); piv.rotation.z = i / 5 * Math.PI * 2; b.rotation.x = 0.35;
    piv.add(b); rotor.add(piv);
  }
  rotor.add(cyl(0.18, 0.18, 0.2, M.darkSteel(), { rx: Math.PI / 2 }));
  g.add(rotor);
  return g;
}

export function pipeRun(points, radius = 0.15, material = M.steel()) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', 0.05);
  const m = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(8, points.length * 8), radius, 10, false), material);
  m.castShadow = true;
  return m;
}

export function banner(color = '#8b1a1a', emblem = '#e8b64c') {
  const g = new THREE.Group();
  const c = document.createElement('canvas'); c.width = 128; c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = color; x.fillRect(0, 0, 128, 256);
  x.beginPath(); x.moveTo(0, 220); x.lineTo(64, 256); x.lineTo(128, 220); x.lineTo(128, 256); x.lineTo(0, 256); x.fillStyle = '#000'; x.globalCompositeOperation = 'destination-out'; x.fill();
  x.globalCompositeOperation = 'source-over';
  x.fillStyle = emblem; x.font = 'bold 80px serif'; x.textAlign = 'center'; x.fillText('⚜', 64, 130);
  x.strokeStyle = emblem; x.lineWidth = 6; x.strokeRect(8, 8, 112, 200);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 3.2, 1, 6), new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 }));
  cloth.position.y = -1.6;
  g.add(cloth);
  g.add(cyl(0.04, 0.04, 1.9, M.brass(), { rz: Math.PI / 2 }));
  return g;
}

export function vending(color = '#c0392b', glow = '#9be7ff') {
  const g = new THREE.Group();
  g.add(box(1.2, 2.2, 0.9, M.color(color, 0.4, 0.3), { y: 1.1, round: 0.05 }));
  const p = box(0.8, 1.5, 0.02, M.emissive(glow, 1.2), { y: 1.3, z: 0.46, cast: false });
  g.add(p);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) g.add(box(0.14, 0.24, 0.05, M.color(['#ff5e57', '#ffd32a', '#0be881', '#575fcf'][(i + j) % 4], 0.4), { x: -0.25 + j * 0.25, y: 0.75 + i * 0.35, z: 0.48, cast: false }));
  return g;
}

export function clock() {
  const g = new THREE.Group();
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.45, 32), M.white());
  g.add(face);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.04, 8, 32), M.black()); g.add(rim);
  const hh = box(0.04, 0.25, 0.02, M.black(), { y: 0.1, z: 0.02, cast: false }); hh.name = 'hour'; g.add(hh);
  const mh = box(0.025, 0.38, 0.02, M.black(), { y: 0.16, z: 0.03, cast: false }); mh.name = 'min'; g.add(mh);
  return g;
}

export function poster(text, colors = ['#2f80ed', '#ffffff']) {
  const s = sign(text, { w: 1.6, h: 2.2, bg: colors[0], fg: colors[1], accent: '#ffd23f' });
  return s;
}

/**
 * Fusiona las mallas estáticas de un grupo por material para reducir las
 * llamadas de dibujo. Las mallas con userData.dynamic se dejan intactas.
 */
export function batchStatic(root) {
  root.updateMatrixWorld(true);
  const groups = new Map();
  const remove = [];
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isBatchedMesh || o.userData.dynamic) return;
    let p = o.parent; let dyn = false;
    while (p && p !== root) { if (p.userData.dynamic) { dyn = true; break; } p = p.parent; }
    if (dyn) return;
    if (Array.isArray(o.material)) return;
    const key = o.material.uuid + (o.castShadow ? 'c' : '') + (o.receiveShadow ? 'r' : '');
    if (!groups.has(key)) groups.set(key, { material: o.material, cast: o.castShadow, receive: o.receiveShadow, geos: [] });
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!g.attributes.normal) g.computeVertexNormals();
    g.applyMatrix4(o.matrixWorld);
    groups.get(key).geos.push(g);
    remove.push(o);
  });
  for (const o of remove) o.parent.remove(o);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  let merged = 0;
  for (const { material, cast, receive, geos } of groups.values()) {
    const g = mergeGeometries(geos, false);
    for (const x of geos) x.dispose();
    if (!g) continue;
    g.applyMatrix4(inv);
    const m = new THREE.Mesh(g, material);
    m.castShadow = cast; m.receiveShadow = receive;
    m.matrixAutoUpdate = false; m.updateMatrix();
    root.add(m);
    merged++;
  }
  return { meshes: remove.length, merged };
}
