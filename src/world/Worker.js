// Personaje trabajador de MEGA LAVANDERÍA 3D (dirección artística común).
//
// Modelo 3D procedural con jerarquía de articulaciones (caderas → columna →
// pecho → cuello → cabeza; hombros → codos → muñecas; caderas → rodillas →
// tobillos) y equipamiento industrial:
//   - uniforme azul marino de tela (sheen) con costuras y bolsillos
//   - chaleco de alta visibilidad con bandas reflectantes
//   - guantes de trabajo con puño, botas de seguridad con puntera y suela
//   - casco amarillo barnizado, identificación con el logo en el pecho
// Animaciones procedurales fluidas: reposo (respiración, balanceo de peso),
// caminar/correr, cargar un fardo de ropa, empujar el carrito y saludar.
// Los materiales se comparten con las manos en primera persona (Hands.js)
// para que el personaje sea coherente en todas las vistas.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { cloth, fabric, cloneSet } from '../render/textures.js';
import { applyShine } from './props.js';
import { garmentLibrary } from '../render/GarmentGeometry.js';
import { garmentMaterial, garmentColor } from '../render/GarmentField.js';
import { GARMENT_TYPES } from '../sim/garments.js';

const PI = Math.PI;
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

// ------------------------------------------------------------ materiales
let MATS = null;
/** Paleta y materiales del uniforme (compartidos con la vista en primera persona). */
export function workerMaterials() {
  if (MATS) return MATS;
  const c = cloneSet(cloth(33), 3, 3);
  const f = cloneSet(fabric(13), 6, 6);
  const tela = (color, sheenColor, extra = {}) => new THREE.MeshPhysicalMaterial({
    color, map: c.map, normalMap: c.normalMap, normalScale: new THREE.Vector2(0.6, 0.6),
    roughness: 0.82, metalness: 0, sheen: 0.8, sheenRoughness: 0.5, sheenColor: new THREE.Color(sheenColor), ...extra,
  });
  MATS = {
    uniform: tela('#2a4472', '#7f9fd8'),
    trousers: tela('#1d2e4f', '#6c86b8'),
    seam: new THREE.MeshStandardMaterial({ color: '#16233d', roughness: 0.9 }),
    vest: tela('#d4ef1c', '#f6ff9a', { emissive: new THREE.Color('#4d5a00'), emissiveIntensity: 0.35, roughness: 0.7 }),
    vestTrim: tela('#ff7a1a', '#ffc08a', { roughness: 0.75 }),
    reflective: applyShine(new THREE.MeshPhysicalMaterial({ color: '#e3e7ec', roughness: 0.22, metalness: 0.75, clearcoat: 0.6, emissive: new THREE.Color('#5b6068'), emissiveIntensity: 0.35 }), 1.2),
    glove: new THREE.MeshPhysicalMaterial({ color: '#e3a12a', map: f.map, normalMap: f.normalMap, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.62, sheen: 0.4, sheenColor: new THREE.Color('#ffe0a0') }),
    gloveCuff: new THREE.MeshStandardMaterial({ color: '#3a3f47', roughness: 0.75 }),
    boot: new THREE.MeshPhysicalMaterial({ color: '#3a271a', roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.35 }),
    sole: new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.9 }),
    toe: applyShine(new THREE.MeshPhysicalMaterial({ color: '#4a3020', roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.15 }), 0.8),
    lace: new THREE.MeshStandardMaterial({ color: '#d9c49a', roughness: 0.8 }),
    helmet: applyShine(new THREE.MeshPhysicalMaterial({ color: '#ffc21a', roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.08 }), 0.9),
    skin: new THREE.MeshPhysicalMaterial({ color: '#c98d68', roughness: 0.55, sheen: 0.35, sheenColor: new THREE.Color('#ffb59a'), sheenRoughness: 0.6 }),
    lip: new THREE.MeshStandardMaterial({ color: '#9c5a48', roughness: 0.5 }),
    hair: new THREE.MeshStandardMaterial({ color: '#2a1c13', roughness: 0.7 }),
    eyeW: new THREE.MeshStandardMaterial({ color: '#f3efe6', roughness: 0.25 }),
    eye: new THREE.MeshStandardMaterial({ color: '#2a1a10', roughness: 0.15 }),
    badge: badgeMaterial(),
  };
  return MATS;
}

function badgeMaterial() {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
  const g = cv.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, 128); grd.addColorStop(0, '#1d74d8'); grd.addColorStop(1, '#0f3f8a');
  g.fillStyle = grd; g.beginPath(); g.roundRect(4, 4, 248, 120, 22); g.fill();
  g.strokeStyle = '#ffffff'; g.lineWidth = 6; g.stroke();
  // burbujas del logo
  for (const [x, y, r] of [[52, 64, 30], [82, 44, 16], [86, 86, 12]]) {
    g.beginPath(); g.arc(x, y, r, 0, PI * 2); g.fillStyle = 'rgba(255,255,255,0.9)'; g.fill();
    g.beginPath(); g.arc(x - r * 0.35, y - r * 0.35, r * 0.25, 0, PI * 2); g.fillStyle = '#9fd8ff'; g.fill();
  }
  g.fillStyle = '#fff'; g.font = '900 34px Inter, Arial Black, sans-serif'; g.textBaseline = 'middle';
  g.fillText('MEGA', 112, 48);
  g.font = '800 22px Inter, Arial, sans-serif'; g.fillText('LAVANDERÍA', 112, 84);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.45 });
}

function backPrint() {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 160;
  const g = cv.getContext('2d');
  g.fillStyle = '#1a1a1a'; g.font = '900 70px Inter, Arial Black, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('LAVANDERÍA', 256, 60);
  g.font = '800 40px Inter, Arial, sans-serif'; g.fillText('EQUIPO DE LIMPIEZA', 256, 125);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
}

// ------------------------------------------------------------ geometría
function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
/** Cápsula colgando desde el origen hacia -Y (para extremidades). */
function limb(r1, r2, len, mat) {
  const g = new THREE.CylinderGeometry(r1, r2, len, 16, 4);
  g.translate(0, -len / 2, 0);
  const m = mesh(g, mat);
  const capTop = mesh(new THREE.SphereGeometry(r1, 16, 10), mat);
  const capBot = mesh(new THREE.SphereGeometry(r2, 16, 10), mat, 0, -len, 0);
  const grp = new THREE.Group(); grp.add(m, capTop, capBot);
  return grp;
}
/** Torso por revolución, aplanado de delante a atrás. */
function lathe(profile, mat, flat = 0.66, seg = 28, phiStart = 0, phiLen = PI * 2) {
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg, phiStart, phiLen);
  g.scale(1, 1, flat);
  return mesh(g, mat);
}

const TORSO = [[0.0, 0.0], [0.16, 0.0], [0.168, 0.07], [0.17, 0.18], [0.182, 0.3], [0.19, 0.4], [0.178, 0.47], [0.13, 0.52], [0.06, 0.55], [0.0, 0.555]];

function buildGlove(side, M) {
  const s = side;
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.05, 0.046, 0.07, 14), M.gloveCuff, 0, -0.01, 0));
  const palm = mesh(new RoundedBoxGeometry(0.085, 0.1, 0.04, 2, 0.015), M.glove, 0, -0.08, 0.005);
  g.add(palm);
  const fingers = [];
  for (let i = 0; i < 4; i++) {
    const base = new THREE.Group();
    base.position.set((i - 1.5) * 0.021, -0.13, 0.004);
    const len = [0.042, 0.048, 0.046, 0.036][i];
    const f1 = limb(0.0105, 0.0095, len, M.glove); base.add(f1);
    const mid = new THREE.Group(); mid.position.y = -len; base.add(mid);
    mid.add(limb(0.0095, 0.009, len * 0.75, M.glove));
    g.add(base);
    fingers.push({ base, mid });
  }
  const thumb = new THREE.Group(); thumb.position.set(s * 0.045, -0.07, 0.02); thumb.rotation.z = s * 0.7; thumb.rotation.x = -0.4;
  thumb.add(limb(0.012, 0.011, 0.05, M.glove));
  g.add(thumb);
  return { g, fingers, thumb };
}

function buildBoot(M) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.068, 0.072, 0.13, 16), M.boot, 0, -0.03, 0));
  g.add(mesh(new RoundedBoxGeometry(0.115, 0.08, 0.25, 3, 0.03), M.boot, 0, -0.07, 0.05));
  const toe = mesh(new THREE.SphereGeometry(0.06, 16, 10, 0, PI * 2, 0, PI / 2), M.toe, 0, -0.105, 0.135);
  toe.scale.set(0.95, 0.75, 1.0); g.add(toe);
  g.add(mesh(new RoundedBoxGeometry(0.125, 0.03, 0.28, 2, 0.012), M.sole, 0, -0.115, 0.055));
  for (let i = 0; i < 3; i++) g.add(mesh(new THREE.BoxGeometry(0.06, 0.008, 0.01), M.lace, 0, -0.025 - i * 0.02 + 0.02, 0.07 + i * 0.022));
  return g;
}

// ------------------------------------------------------------ personaje
export class Worker {
  /**
   * opts: { scale, carryColorSeed }
   * Modos de animación: 'idle' | 'walk' | 'carry' | 'push' | 'wave'
   */
  constructor({ scale = 1 } = {}) {
    const M = workerMaterials();
    this.root = new THREE.Group(); this.root.name = 'worker';
    this.body = new THREE.Group(); this.body.scale.setScalar(scale);
    this.root.add(this.body);
    this.time = Math.random() * 10; this.phase = 0; this.speed = 0;
    this.mode = 'idle'; this.w = { walk: 0, carry: 0, push: 0, wave: 0 };

    // caderas y pantalón
    const hips = this.hips = new THREE.Group(); hips.position.y = 0.98; this.body.add(hips);
    const pelvis = lathe([[0.0, -0.12], [0.13, -0.12], [0.165, -0.06], [0.165, 0.04], [0.158, 0.08], [0.0, 0.08]], M.trousers, 0.7);
    hips.add(pelvis);
    // cinturón con hebilla
    const belt = mesh(new THREE.CylinderGeometry(0.168, 0.168, 0.045, 28, 1, true), M.seam, 0, 0.06, 0); belt.scale.z = 0.7; hips.add(belt);
    hips.add(mesh(new RoundedBoxGeometry(0.06, 0.04, 0.012, 2, 0.006), M.reflective, 0, 0.06, 0.118));

    // columna y pecho
    const spine = this.spine = new THREE.Group(); spine.position.y = 0.06; hips.add(spine);
    const chest = this.chest = new THREE.Group(); spine.add(chest);
    chest.add(lathe(TORSO, M.uniform));
    // chaleco: misma silueta, algo mayor, del abdomen a los hombros
    const vestProfile = TORSO.slice(1, 8).map(([r, y]) => [r * 1.055 + 0.004, y]);
    const vest = lathe(vestProfile, M.vest, 0.68, 28, PI * 0.06, PI * 2 - PI * 0.12);
    // abertura delantera (cremallera) mirando a +Z
    chest.add(vest);
    chest.add(mesh(new THREE.BoxGeometry(0.012, 0.42, 0.012), M.seam, 0, 0.26, 0.128));
    // bandas reflectantes horizontales con ribete
    for (const y of [0.12, 0.22]) {
      const r = 0.172 * 1.07 + 0.006;
      const band = mesh(new THREE.CylinderGeometry(r, r, 0.035, 28, 1, true), M.reflective, 0, y, 0); band.scale.z = 0.69; chest.add(band);
      for (const dy of [-0.022, 0.022]) { const t = mesh(new THREE.CylinderGeometry(r - 0.001, r - 0.001, 0.008, 28, 1, true), M.vestTrim, 0, y + dy, 0); t.scale.z = 0.69; chest.add(t); }
    }
    // tirantes reflectantes por encima de los hombros
    for (const sx of [-1, 1]) {
      const strap = mesh(new THREE.TorusGeometry(0.135, 0.016, 6, 20, PI), M.reflective, sx * 0.095, 0.4, 0);
      strap.rotation.y = PI / 2; strap.scale.set(1, 1, 1); strap.scale.x = 1; chest.add(strap);
    }
    // identificación con el logo y bolsillo
    const badge = mesh(new THREE.PlaneGeometry(0.11, 0.055), M.badge, -0.085, 0.36, 0.127); badge.rotation.y = -0.2; chest.add(badge);
    chest.add(mesh(new RoundedBoxGeometry(0.08, 0.07, 0.012, 2, 0.006), M.vestTrim, 0.09, 0.33, 0.124));
    const back = mesh(new THREE.PlaneGeometry(0.26, 0.08), backPrint(), 0, 0.33, -0.128); back.rotation.y = PI; chest.add(back);
    // cuello de la camisa
    const collar = mesh(new THREE.TorusGeometry(0.065, 0.02, 8, 20), M.uniform, 0, 0.53, 0); collar.rotation.x = PI / 2; chest.add(collar);

    // cuello y cabeza
    const neck = this.neck = new THREE.Group(); neck.position.y = 0.53; chest.add(neck);
    neck.add(mesh(new THREE.CylinderGeometry(0.048, 0.055, 0.1, 14), M.skin, 0, 0.04, 0));
    const head = this.head = new THREE.Group(); head.position.y = 0.1; neck.add(head);
    const skull = mesh(new THREE.SphereGeometry(0.1, 28, 20), M.skin, 0, 0.11, 0.005); skull.scale.set(0.95, 1.18, 1.05); head.add(skull);
    const jaw = mesh(new THREE.SphereGeometry(0.075, 20, 14), M.skin, 0, 0.055, 0.03); jaw.scale.set(1, 0.8, 1.05); head.add(jaw);
    for (const sx of [-1, 1]) {
      const ear = mesh(new THREE.SphereGeometry(0.022, 10, 8), M.skin, sx * 0.095, 0.11, 0); ear.scale.set(0.5, 1, 0.8); head.add(ear);
      head.add(mesh(new THREE.SphereGeometry(0.017, 12, 10), M.eyeW, sx * 0.035, 0.125, 0.092));
      head.add(mesh(new THREE.SphereGeometry(0.009, 10, 8), M.eye, sx * 0.035, 0.125, 0.106));
      const brow = mesh(new RoundedBoxGeometry(0.04, 0.01, 0.012, 1, 0.004), M.hair, sx * 0.036, 0.152, 0.098); brow.rotation.z = -sx * 0.12; head.add(brow);
    }
    const nose = mesh(new THREE.ConeGeometry(0.016, 0.045, 10), M.skin, 0, 0.1, 0.112); nose.rotation.x = PI / 2 + 0.25; head.add(nose);
    const mouth = mesh(new RoundedBoxGeometry(0.04, 0.008, 0.01, 1, 0.003), M.lip, 0, 0.062, 0.1); head.add(mouth);
    const hair = mesh(new THREE.SphereGeometry(0.104, 24, 14, 0, PI * 2, 0, PI * 0.55), M.hair, 0, 0.12, -0.006); hair.scale.set(0.97, 1.15, 1.06); head.add(hair);
    // casco con visera y nervio central
    const helmet = new THREE.Group(); helmet.position.set(0, 0.165, -0.004); head.add(helmet);
    const shell = mesh(new THREE.SphereGeometry(0.122, 28, 14, 0, PI * 2, 0, PI / 2), M.helmet); shell.scale.set(1, 0.95, 1.1); helmet.add(shell);
    const brim = mesh(new THREE.CylinderGeometry(0.14, 0.145, 0.012, 28), M.helmet, 0, 0.003, 0.012); brim.scale.z = 1.15; helmet.add(brim);
    const peak = mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.01, 20, 1, false, -PI / 2, PI), M.helmet, 0, 0.0, 0.13); peak.rotation.y = PI / 2; peak.scale.set(1, 1, 0.9); helmet.add(peak);
    const ridge = mesh(new THREE.TorusGeometry(0.115, 0.012, 6, 24, PI), M.helmet, 0, 0.0, 0); ridge.rotation.y = PI / 2; ridge.scale.set(1, 1, 1.1); helmet.add(ridge);
    helmet.add(mesh(new THREE.CircleGeometry(0.022, 16), M.badge, 0, 0.07, 0.126));

    // brazos
    this.arms = [-1, 1].map((sx) => {
      const sh = new THREE.Group(); sh.position.set(sx * 0.215, 0.47, 0); chest.add(sh);
      sh.add(mesh(new THREE.SphereGeometry(0.065, 16, 12), M.uniform));
      const upper = limb(0.058, 0.05, 0.27, M.uniform); sh.add(upper);
      const elbow = new THREE.Group(); elbow.position.y = -0.28; sh.add(elbow);
      elbow.add(limb(0.049, 0.042, 0.23, M.uniform));
      const cuffBand = mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.025, 14, 1, true), M.reflective, 0, -0.17, 0); elbow.add(cuffBand);
      const wrist = new THREE.Group(); wrist.position.y = -0.25; elbow.add(wrist);
      const glove = buildGlove(sx, M);
      glove.g.rotation.y = sx * PI / 2 * 0.0;
      wrist.add(glove.g);
      return { sx, sh, elbow, wrist, glove, cur: { sx: 0.1, sz: sx * 0.08, ex: -0.15, wx: 0, curl: 0.35 } };
    });

    // piernas
    this.legs = [-1, 1].map((sx) => {
      const hip = new THREE.Group(); hip.position.set(sx * 0.088, -0.06, 0); hips.add(hip);
      hip.add(limb(0.078, 0.062, 0.4, M.trousers));
      // bolsillo lateral (pantalón cargo)
      hip.add(mesh(new RoundedBoxGeometry(0.03, 0.11, 0.09, 2, 0.01), M.trousers, sx * 0.075, -0.2, 0));
      const knee = new THREE.Group(); knee.position.y = -0.42; hip.add(knee);
      knee.add(mesh(new THREE.SphereGeometry(0.066, 14, 10), M.trousers, 0, 0, 0.005));
      knee.add(limb(0.062, 0.054, 0.36, M.trousers));
      const band = mesh(new THREE.CylinderGeometry(0.061, 0.058, 0.03, 14, 1, true), M.reflective, 0, -0.27, 0); knee.add(band);
      const ankle = new THREE.Group(); ankle.position.y = -0.43; knee.add(ankle);
      ankle.add(buildBoot(M));
      return { sx, hip, knee, ankle };
    });

    // fardo de ropa para el modo "cargar"
    this.bundle = new THREE.Group(); this.bundle.visible = false;
    this.bundle.position.set(0, 0.2, 0.32);
    chest.add(this.bundle);
    const lib = garmentLibrary();
    const c = new THREE.Color();
    for (let i = 0; i < 6; i++) {
      const t = (i * 3 + 1) % GARMENT_TYPES.length;
      const m = garmentMaterial().clone();
      garmentColor(t, 'dirty', (i * 0.37) % 1, c); m.color.copy(c);
      const gm = new THREE.Mesh(lib.hi[t][i % 2], m);
      gm.scale.setScalar(0.42 / Math.max(0.4, GARMENT_TYPES[t].size));
      gm.position.set((i % 3 - 1) * 0.08, Math.floor(i / 3) * 0.06, (i % 2) * 0.04);
      gm.rotation.set(0.3 * (i % 2 ? 1 : -1), i * 1.3, 0.25);
      gm.castShadow = true;
      this.bundle.add(gm);
    }
    this.root.traverse((o) => { if (o.isMesh) o.userData.worker = true; });
  }

  setMode(mode) { this.mode = mode; }

  /** speed en m/s (para la cadencia del paso). */
  update(dt, speed = 0) {
    this.time += dt;
    const t = this.time;
    this.speed = damp(this.speed, speed, 8, dt);
    const sp = this.speed;
    const wTarget = { walk: Math.min(1, sp / 1.6), carry: this.mode === 'carry' ? 1 : 0, push: this.mode === 'push' ? 1 : 0, wave: this.mode === 'wave' ? 1 : 0 };
    for (const k in this.w) this.w[k] = damp(this.w[k], wTarget[k], 6, dt);
    const W = this.w;
    // fase del paso: zancada de ~1.4 m
    this.phase += dt * (sp / 1.4) * PI * 2 * (sp > 3 ? 1.1 : 1);
    const ph = this.phase, k = W.walk, run = Math.min(1, Math.max(0, (sp - 3) / 2));
    const breath = Math.sin(t * 1.6);

    // cuerpo: rebote, balanceo y respiración
    this.hips.position.y = 0.98 - k * (0.02 + run * 0.03) + Math.abs(Math.cos(ph)) * k * (0.035 + run * 0.03) + breath * 0.003 * (1 - k);
    this.hips.rotation.y = Math.sin(ph) * 0.12 * k;
    this.hips.rotation.z = Math.sin(ph) * 0.035 * k + Math.sin(t * 0.5) * 0.02 * (1 - k);
    this.hips.position.x = Math.sin(t * 0.5) * 0.012 * (1 - k);
    this.spine.rotation.x = 0.04 + k * (0.06 + run * 0.12) + W.push * 0.22 + W.carry * -0.06;
    this.spine.rotation.y = -Math.sin(ph) * 0.16 * k;
    this.chest.scale.set(1 + breath * 0.01, 1 + breath * 0.006, 1 + breath * 0.012);
    this.head.rotation.x = -this.spine.rotation.x * 0.6 + Math.sin(t * 0.7) * 0.03;
    this.head.rotation.y = Math.sin(t * 0.33) * 0.25 * (1 - k) * (1 - W.wave * 0.5) + Math.sin(ph) * 0.06 * k;

    // piernas (adelante = rotación X negativa; la rodilla flexiona en positivo)
    for (const L of this.legs) {
      const p = ph + (L.sx > 0 ? PI : 0);
      const swing = Math.sin(p);
      L.hip.rotation.x = -swing * (0.45 + run * 0.25) * k;
      L.knee.rotation.x = Math.max(0, Math.sin(p - 1.2)) * (0.9 + run * 0.5) * k + 0.05;
      L.ankle.rotation.x = -L.hip.rotation.x * 0.3 - L.knee.rotation.x * 0.35 + Math.max(0, -Math.cos(p)) * 0.2 * k;
      L.hip.rotation.z = -L.sx * 0.03;
    }

    // brazos: mezcla de poses
    for (const A of this.arms) {
      const p = ph + (A.sx > 0 ? 0 : PI);
      const swing = Math.sin(p) * (0.4 + run * 0.4) * k;
      // reposo + caminar
      let sx = 0.06 + swing, sz = A.sx * (0.1 + 0.02 * breath), ex = -0.18 - k * (0.2 + run * 0.8) - Math.max(0, Math.sin(p)) * 0.2 * k, curl = 0.35 + run * 0.4;
      // cargar: brazos por delante abrazando el fardo
      sx = sx * (1 - W.carry) + -0.75 * W.carry; sz = sz * (1 - W.carry) + A.sx * 0.28 * W.carry; ex = ex * (1 - W.carry) + -1.25 * W.carry; curl = curl * (1 - W.carry) + 0.8 * W.carry;
      // empujar: brazos extendidos hacia el asa
      sx = sx * (1 - W.push) + -1.2 * W.push; sz = sz * (1 - W.push) + A.sx * 0.08 * W.push; ex = ex * (1 - W.push) + -0.25 * W.push; curl = curl * (1 - W.push) + 0.95 * W.push;
      if (A.sx < 0 && W.wave > 0.01) {
        // saludo con la mano izquierda (lado derecho en pantalla mirando al personaje)
        const wv = Math.sin(t * 9) * 0.35;
        sx = sx * (1 - W.wave) + -0.2 * W.wave; sz = sz * (1 - W.wave) + -2.5 * W.wave; ex = ex * (1 - W.wave) + (-0.5 + wv) * W.wave; curl = curl * (1 - W.wave) + 0.05 * W.wave;
      }
      const c = A.cur;
      c.sx = damp(c.sx, sx, 14, dt); c.sz = damp(c.sz, sz, 14, dt); c.ex = damp(c.ex, ex, 14, dt); c.curl = damp(c.curl, curl, 10, dt);
      A.sh.rotation.set(c.sx, 0, c.sz);
      A.elbow.rotation.set(c.ex, A.sx * W.carry * 0.5, 0);
      A.wrist.rotation.set(-0.1 + W.push * 0.5, A.sx * 0.3 * (1 - W.wave) + W.wave * -A.sx * 1.4, 0);
      for (const f of A.glove.fingers) { f.base.rotation.x = -c.curl * 1.1; f.mid.rotation.x = -c.curl * 1.3; }
    }
    this.bundle.visible = W.carry > 0.4;
    this.bundle.position.y = 0.18 + Math.abs(Math.cos(ph)) * 0.01 * k;
  }

  dispose() {
    this.root.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    this.root.removeFromParent();
  }
}
