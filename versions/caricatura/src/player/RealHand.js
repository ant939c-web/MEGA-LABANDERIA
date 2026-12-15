// Mano humana realista para la vista en primera persona: palma con eminencias
// (tenar / hipotenar), nudillos, tres falanges por dedo, uñas y piel con
// textura de poros y tonos (palma más clara, nudillos y yemas más rosados).
// Convención: la muñeca está en el origen, los dedos apuntan a -Z y la palma
// mira a -Y. Flexionar un dedo = rotación X negativa de sus articulaciones.
import * as THREE from 'three';

const PI = Math.PI;
let MATS = null;

function noiseCanvas(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  draw(ctx, size);
  return c;
}

/** Materiales compartidos de piel y uña (texturas generadas una sola vez). */
export function skinMaterials() {
  if (MATS) return MATS;
  const S = 256;
  // color: base cálida con manchas suaves rojizas / amarillentas
  const col = noiseCanvas(S, (ctx) => {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, S, S);
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 900; i++) {
      const x = rnd() * S, y = rnd() * S, r = 2 + rnd() * 14, red = rnd() < 0.5;
      ctx.fillStyle = red ? `rgba(205,125,115,${0.02 + rnd() * 0.03})` : `rgba(235,205,170,${0.02 + rnd() * 0.03})`;
      ctx.beginPath(); ctx.arc(x, y, r, 0, PI * 2); ctx.fill();
    }
    for (let i = 0; i < 2500; i++) { // pecas / poros finos
      ctx.fillStyle = `rgba(150,95,80,${0.03 + rnd() * 0.05})`;
      ctx.fillRect(rnd() * S, rnd() * S, 1, 1);
    }
  });
  // relieve: poros y arrugas finas → mapa de normales
  const h = new Float32Array(S * S);
  let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < h.length; i++) h[i] = rnd() * 0.35;
  for (let k = 0; k < 40; k++) { // arrugas suaves
    const y0 = rnd() * S, amp = 0.4 + rnd() * 0.5, ph = rnd() * 6;
    for (let x = 0; x < S; x++) {
      const y = Math.round(y0 + Math.sin(x * 0.05 + ph) * 3);
      for (let d = -1; d <= 1; d++) { const yy = (y + d + S) % S; h[yy * S + x] -= amp * (d === 0 ? 1 : 0.5); }
    }
  }
  const nrm = noiseCanvas(S, (ctx) => {
    const img = ctx.createImageData(S, S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const at = (xx, yy) => h[((yy + S) % S) * S + ((xx + S) % S)];
      const dx = (at(x + 1, y) - at(x - 1, y)) * 1.2, dy = (at(x, y + 1) - at(x, y - 1)) * 1.2;
      const l = Math.hypot(dx, dy, 1), i = (y * S + x) * 4;
      img.data[i] = (-dx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (-dy / l * 0.5 + 0.5) * 255;
      img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  });
  const map = new THREE.CanvasTexture(col); map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = new THREE.CanvasTexture(nrm);
  for (const t of [map, normalMap]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 2); t.anisotropy = 4; }
  MATS = {
    skin: new THREE.MeshPhysicalMaterial({
      color: '#b88a76', map, normalMap, normalScale: new THREE.Vector2(0.35, 0.35), vertexColors: true,
      roughness: 0.58, sheen: 0.3, sheenColor: new THREE.Color('#ffb4a0'), sheenRoughness: 0.45,
      clearcoat: 0.08, clearcoatRoughness: 0.55, emissive: new THREE.Color('#5a1608'), emissiveIntensity: 0.035,
    }),
    nail: new THREE.MeshPhysicalMaterial({ color: '#f1c6b8', roughness: 0.22, clearcoat: 0.7, clearcoatRoughness: 0.15, vertexColors: true }),
  };
  return MATS;
}

/** Tinte por vértice (multiplica el color del material). */
function tint(geo, fn) {
  const p = geo.attributes.position, c = new Float32Array(p.count * 3), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const t = fn(v);
    c[i * 3] = t[0]; c[i * 3 + 1] = t[1]; c[i * 3 + 2] = t[2];
  }
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return geo;
}

/**
 * Falange: tubo cónico con extremos redondeados, ligeramente achatado
 * (sección ovalada como un dedo real). Empieza en z=0 y avanza hacia -Z.
 */
function phalanx(r0, r1, len, { tip = false } = {}) {
  const pts = [];
  for (let k = 0; k <= 6; k++) { const a = -PI / 2 + (k / 6) * PI / 2; pts.push(new THREE.Vector2(Math.max(1e-4, r0 * Math.cos(a)), r0 * 0.6 * Math.sin(a))); }
  for (let k = 1; k < 8; k++) {
    const t = k / 8;
    // ligero ensanche en la articulación (nudillo) y adelgazamiento central
    const bulge = 1 + 0.06 * Math.exp(-(t * t) / 0.02) + 0.04 * Math.exp(-((1 - t) ** 2) / 0.02) - 0.03 * Math.sin(t * PI);
    pts.push(new THREE.Vector2((r0 + (r1 - r0) * t) * bulge, len * t));
  }
  const tipR = tip ? r1 * 1.05 : r1;
  for (let k = 0; k <= 8; k++) { const a = (k / 8) * PI / 2; pts.push(new THREE.Vector2(Math.max(1e-4, tipR * Math.cos(a)), len + tipR * (tip ? 1.1 : 0.6) * Math.sin(a))); }
  const g = new THREE.LatheGeometry(pts, 18);
  g.rotateX(-PI / 2); // +Y → -Z
  g.scale(1, 0.84, 1);
  if (tip) { // yema: cara palmar más llena, dorso más plano bajo la uña
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const z = -p.getZ(i), y = p.getY(i), f = Math.max(0, (z / len - 0.35) / 0.65);
      if (y < 0) p.setY(i, y * (1 + 0.18 * f)); else p.setY(i, y * (1 - 0.12 * f));
    }
  }
  g.computeVertexNormals();
  return tint(g, (v) => {
    const t = Math.min(1, Math.max(0, -v.z / len));
    const end = Math.exp(-(t * t) / 0.03) * 0.5 + Math.exp(-((1 - t) ** 2) / 0.03) * (tip ? 1 : 0.5);
    const palmSide = v.y < 0 ? 1 : 0;
    // nudillos / yemas rosados, cara palmar algo más clara
    return [1 + palmSide * 0.03, 1 - end * 0.1 + palmSide * 0.02, 1 - end * 0.12 + palmSide * 0.01];
  });
}

function nail(r, len) {
  const g = new THREE.SphereGeometry(1, 16, 8, 0, PI * 2, 0, PI / 2);
  g.scale(r * 0.78, r * 0.2, len * 0.5);
  g.computeVertexNormals();
  return tint(g, (v) => { const free = Math.max(0, (-v.z / (len * 0.5) - 0.6) / 0.4); return [1 + free * 0.08, 1 + free * 0.14, 1 + free * 0.18]; }); // borde libre más blanco
}

function palmGeometry(s) {
  const g = new THREE.SphereGeometry(1, 40, 28);
  const p = g.attributes.position, v = new THREE.Vector3();
  const gauss = (x, z, cx, cz, w) => Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / w);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // forma más cuadrada (superelipse) en planta
    let x = Math.sign(v.x) * Math.pow(Math.abs(v.x), 0.72);
    let z = Math.sign(v.z) * Math.pow(Math.abs(v.z), 0.8);
    let y = v.y;
    const xs = x * s; // lado del pulgar = xs negativo
    if (y < 0) { // cara palmar: eminencia tenar (base del pulgar) e hipotenar
      y *= 1 + 0.75 * gauss(xs, z, -0.55, 0.35, 0.18) + 0.35 * gauss(xs, z, 0.6, 0.3, 0.12) - 0.25 * gauss(xs, z, 0.05, 0, 0.2);
    } else { // dorso: tendones y relieve de nudillos
      y *= 0.85 + 0.18 * Math.max(0, -z) ** 3;
      for (let f = 0; f < 4; f++) y += 0.12 * gauss(xs, z, -0.72 + f * 0.48, -0.92, 0.025) * (z < -0.6 ? 1 : 0);
    }
    // la palma se estrecha hacia la muñeca
    x *= 1 - 0.18 * Math.max(0, z);
    p.setXYZ(i, x * 0.044, y * 0.017, z * 0.05 - 0.028);
  }
  g.computeVertexNormals();
  return tint(g, (v) => {
    const palm = v.y < 0 ? Math.min(1, -v.y / 0.01) : 0;
    const knuckle = v.y > 0 ? Math.max(0, (-v.z - 0.06) / 0.02) : 0;
    return [1 + palm * 0.05, 1 + palm * 0.03 - knuckle * 0.08, 1 + palm * 0.02 - knuckle * 0.1];
  });
}

// [longitudes de las 3 falanges], radio en la base, posición z del nudillo
const FINGERS = [
  { L: [0.041, 0.025, 0.02], r: 0.0104, z: -0.074 }, // índice
  { L: [0.046, 0.029, 0.021], r: 0.0107, z: -0.078 }, // corazón
  { L: [0.043, 0.027, 0.02], r: 0.01, z: -0.075 }, // anular
  { L: [0.034, 0.021, 0.018], r: 0.0089, z: -0.067 }, // meñique
];

/**
 * Construye una mano realista. side: 'L' | 'R'.
 * Devuelve { root, fingers:[{joints:[g1,g2,g3], k}], thumb:{root, joints:[g1,g2]} }
 */
export function buildRealHand(side) {
  const s = side === 'L' ? -1 : 1;
  const M = skinMaterials();
  const root = new THREE.Group();
  const add = (parent, geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; };

  // muñeca (sale de la manga)
  const wrist = new THREE.CylinderGeometry(0.026, 0.03, 0.1, 22, 4);
  wrist.rotateX(PI / 2); wrist.scale(1.25, 0.78, 1);
  add(root, tint(wrist, (v) => [1, 1 - (v.y > 0 ? 0.03 : 0), 1 - (v.y > 0 ? 0.04 : 0)]), M.skin, 0, 0, 0.045);
  add(root, palmGeometry(s), M.skin);

  const fingers = [];
  FINGERS.forEach((F, i) => {
    const base = new THREE.Group();
    base.position.set(s * (i - 1.5) * 0.0205 * (i === 3 ? 1.05 : 1), 0.003, F.z);
    base.rotation.y = -s * (i - 1.5) * 0.05;
    root.add(base);
    const j = [base];
    let r = F.r, parent = base;
    for (let k = 0; k < 3; k++) {
      const len = F.L[k], r1 = r * (k === 2 ? 0.86 : 0.93), tip = k === 2;
      add(parent, phalanx(r, r1, len, { tip }), M.skin);
      if (tip) { const n = add(parent, nail(r1, len * 0.62), M.nail, 0, r1 * 0.66, -len * 0.62); n.rotation.x = 0.05; }
      if (k < 2) { const g = new THREE.Group(); g.position.z = -len; parent.add(g); j.push(g); parent = g; }
      r = r1;
    }
    fingers.push({ joints: j, k: [1, 1.02, 1.06, 1.14][i] });
  });

  // pulgar: sale de la eminencia tenar, rotado hacia los dedos y de canto
  const thumb = new THREE.Group();
  thumb.position.set(-s * 0.03, -0.009, -0.02);
  thumb.rotation.set(-0.25, -s * 0.62, -s * 0.85);
  root.add(thumb);
  add(thumb, phalanx(0.0135, 0.0125, 0.034), M.skin);
  const t1 = new THREE.Group(); t1.position.z = -0.034; thumb.add(t1);
  add(t1, phalanx(0.0122, 0.0112, 0.03), M.skin);
  const t2 = new THREE.Group(); t2.position.z = -0.03; t1.add(t2);
  add(t2, phalanx(0.0112, 0.0098, 0.027, { tip: true }), M.skin);
  { const n = add(t2, nail(0.0098, 0.018), M.nail, 0, 0.0098 * 0.66, -0.027 * 0.62); n.rotation.x = 0.05; }

  root.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; } });
  return { root, fingers, thumb: { root: thumb, joints: [t1, t2] } };
}

/** Flexiona la mano: curl 0 = abierta y relajada, 1 = puño. */
export function curlHand(h, curl) {
  for (const f of h.fingers) {
    const c = curl * f.k;
    f.joints[0].rotation.x = -(0.14 + c * 1.25);
    f.joints[1].rotation.x = -(0.2 + c * 1.45);
    f.joints[2].rotation.x = -(0.1 + c * 1.05);
  }
  h.thumb.joints[0].rotation.x = -(0.08 + curl * 0.55);
  h.thumb.joints[1].rotation.x = -(0.12 + curl * 0.8);
  h.thumb.root.rotation.y = -h.side * (0.62 + curl * 0.25);
}
