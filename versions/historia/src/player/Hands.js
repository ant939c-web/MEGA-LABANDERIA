// Manos visibles (viewmodel) con animaciones procedurales:
// recoger, cargar, empujar carrito, verter detergente, doblar, clasificar,
// pulsar botones y depositar.
import * as THREE from 'three';
import { garmentLibrary } from '../render/GarmentGeometry.js';
import { garmentMaterial, garmentColor } from '../render/GarmentField.js';
import { workerMaterials } from '../world/Worker.js';

const PI = Math.PI;
const damp = (a, b, k, dt) => a + (b - a) * Math.min(1, k * dt);

// Poses: [x, y, z, rotX, rotY, rotZ, curl]
const POSES = {
  hidden: { L: [-0.35, -0.75, -0.35, 0.3, 0, 0.2, 0.3], R: [0.35, -0.75, -0.35, 0.3, 0, -0.2, 0.3] },
  idle: { L: [-0.32, -0.52, -0.42, 0.25, 0.15, 0.25, 0.35], R: [0.32, -0.52, -0.42, 0.25, -0.15, -0.25, 0.35] },
  carry: { L: [-0.2, -0.3, -0.48, 0.9, 0.5, 0.4, 0.6], R: [0.2, -0.3, -0.48, 0.9, -0.5, -0.4, 0.6] },
  cart: { L: [-0.26, -0.42, -0.62, -0.35, 0, 0.05, 0.95], R: [0.26, -0.42, -0.62, -0.35, 0, -0.05, 0.95] },
  reach: { L: [-0.2, -0.5, -0.78, -0.7, 0.2, 0.3, 0.0], R: [0.2, -0.5, -0.78, -0.7, -0.2, -0.3, 0.0] },
  grab: { L: [-0.16, -0.45, -0.7, -0.5, 0.3, 0.4, 0.9], R: [0.16, -0.45, -0.7, -0.5, -0.3, -0.4, 0.9] },
  push: { L: [-0.2, -0.32, -0.8, -0.1, 0.1, 0.2, 0.0], R: [0.2, -0.32, -0.8, -0.1, -0.1, -0.2, 0.0] },
  pour: { L: [-0.35, -0.7, -0.4, 0.3, 0, 0.2, 0.4], R: [0.12, -0.25, -0.55, 0.1, -0.3, -1.6, 0.85] },
  press: { L: [-0.35, -0.7, -0.4, 0.3, 0, 0.2, 0.4], R: [0.08, -0.25, -0.75, -0.1, 0, 0, 0.5] },
  fold: { L: [-0.25, -0.45, -0.6, -0.9, 0.4, 0.6, 0.7], R: [0.25, -0.45, -0.6, -0.9, -0.4, -0.6, 0.7] },
  sort: { L: [-0.25, -0.45, -0.62, -0.7, 0.3, 0.4, 0.6], R: [0.25, -0.45, -0.62, -0.7, -0.3, -0.4, 0.6] },
};

function buildHand(side, sleeveMat, gloveMat) {
  const s = side === 'L' ? -1 : 1;
  const root = new THREE.Group();
  // antebrazo con manga del uniforme
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.07, 0.42, 14), sleeveMat);
  sleeve.rotation.x = PI / 2; sleeve.position.z = 0.27; root.add(sleeve);
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.05, 14), workerMaterials().gloveCuff);
  cuff.rotation.x = PI / 2; cuff.position.z = 0.06; root.add(cuff);
  // banda reflectante del puño del uniforme
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.066, 0.025, 14, 1, true), workerMaterials().reflective);
  band.rotation.x = PI / 2; band.position.z = 0.16; root.add(band);
  // palma
  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.035, 0.1, 2, 1, 2), gloveMat);
  palm.position.set(0, 0, -0.02); root.add(palm);
  const fingers = [];
  for (let i = 0; i < 4; i++) {
    const base = new THREE.Group();
    base.position.set((i - 1.5) * 0.024, 0, -0.07);
    const len = [0.045, 0.05, 0.048, 0.038][i];
    const seg1 = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, len, 3, 6), gloveMat);
    seg1.rotation.x = PI / 2; seg1.position.z = -len / 2; base.add(seg1);
    const mid = new THREE.Group(); mid.position.z = -len; base.add(mid);
    const seg2 = new THREE.Mesh(new THREE.CapsuleGeometry(0.01, len * 0.8, 3, 6), gloveMat);
    seg2.rotation.x = PI / 2; seg2.position.z = -len * 0.4; mid.add(seg2);
    root.add(base);
    fingers.push({ base, mid });
  }
  const thumb = new THREE.Group(); thumb.position.set(-s * 0.05, -0.005, -0.01); thumb.rotation.y = -s * 0.8;
  const t1 = new THREE.Mesh(new THREE.CapsuleGeometry(0.013, 0.045, 3, 6), gloveMat);
  t1.rotation.x = PI / 2; t1.position.z = -0.03; thumb.add(t1);
  root.add(thumb);
  root.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.frustumCulled = false; } });
  return { root, fingers, thumb, side: s, cur: [...POSES.hidden[side]] };
}

export class Hands {
  constructor(overlayScene) {
    this.group = new THREE.Group();
    overlayScene.add(this.group);
    this.pivot = new THREE.Group();
    this.group.add(this.pivot);
    // mismos materiales que el trabajador en tercera persona (uniforme y guantes)
    const W = workerMaterials();
    this.sleeveMat = W.uniform;
    this.gloveMat = W.glove;
    this.bandMat = W.reflective;
    this.L = buildHand('L', this.sleeveMat, this.gloveMat);
    this.R = buildHand('R', this.sleeveMat, this.gloveMat);
    this.pivot.add(this.L.root, this.R.root);
    // fardo de ropa en brazos
    const lib = garmentLibrary();
    this.bundle = new THREE.Group();
    this.bundleItems = [];
    for (let i = 0; i < 9; i++) {
      const t = i % 11;
      const m = new THREE.Mesh(lib.hi[(i * 3) % 11][i % 2], garmentMaterial().clone());
      m.material.color = new THREE.Color();
      m.scale.setScalar(0.32);
      m.position.set((Math.sin(i * 2.1)) * 0.09, Math.floor(i / 3) * 0.045, (Math.cos(i * 1.7)) * 0.06);
      m.rotation.set(Math.sin(i) * 0.9, i * 1.3, Math.cos(i * 2) * 0.9);
      m.frustumCulled = false;
      this.bundle.add(m); this.bundleItems.push({ m, t: (i * 3) % 11 });
    }
    this.bundle.position.set(0, -0.3, -0.5);
    this.pivot.add(this.bundle);
    this.bundleVis = 0;
    // garrafa de detergente
    this.jug = new THREE.Group();
    const jb = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.17, 0.09), new THREE.MeshStandardMaterial({ color: '#1e88e5', roughness: 0.35 }));
    this.jug.add(jb);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.04, 10), new THREE.MeshStandardMaterial({ color: '#ffffff' }));
    cap.position.set(0.04, 0.1, 0); this.jug.add(cap);
    this.jug.position.set(0, 0.0, -0.05);
    this.jug.visible = false;
    this.R.root.add(this.jug);
    this.state = 'hidden';
    this.action = null; // animación puntual {name, t, dur}
    this.t = 0;
    this.kind = null;
    this.sway = new THREE.Vector2();
  }

  /** Lanza una animación puntual: 'grab' | 'deposit' | 'pour' | 'press' */
  play(name, dur) {
    this.action = { name, t: 0, dur: dur ?? { grab: 0.45, deposit: 0.4, pour: 1.0, press: 0.35 }[name] ?? 0.4 };
  }

  setCarry(kind, count, cap) {
    this.kind = kind;
    this.carryFrac = count > 0 ? Math.max(0.25, Math.min(1, count / cap)) : 0;
    if (kind && kind !== this._lastKind) {
      this._lastKind = kind;
      this.bundleItems.forEach((b, i) => {
        garmentColor(b.t, kind, (i * 0.137) % 1, b.m.material.color);
        if (kind === 'folded') { b.m.scale.set(0.3, 0.12, 0.3); b.m.rotation.set(0, i * 0.1, 0); b.m.position.set(0, i * 0.022, 0); }
        else { b.m.scale.setScalar(0.32); b.m.rotation.set(Math.sin(i) * 0.9, i * 1.3, Math.cos(i * 2) * 0.9); b.m.position.set(Math.sin(i * 2.1) * 0.09, Math.floor(i / 3) * 0.045, Math.cos(i * 1.7) * 0.06); }
      });
    }
  }

  /**
   * mode: 'auto' (según estado), work: 'fold'|'sort'|null mientras se mantiene E.
   */
  update(dt, camera, { carrying, pushing, work, speed, running, look }) {
    this.t += dt;
    this.group.position.copy(camera.position);
    this.group.quaternion.copy(camera.quaternion);
    let base = 'hidden';
    if (pushing) base = 'cart';
    else if (carrying) base = 'carry';
    else if (work) base = work;
    else if (look) base = 'idle';
    let poseL = POSES[base].L, poseR = POSES[base].R;
    let blend = 1;
    const a = this.action;
    if (a) {
      a.t += dt;
      const k = a.t / a.dur;
      if (k >= 1) this.action = null;
      else {
        const bell = Math.sin(k * PI);
        if (a.name === 'grab') { const p = k < 0.5 ? POSES.reach : POSES.grab; poseL = p.L; poseR = p.R; blend = bell; }
        else if (a.name === 'deposit') { poseL = POSES.push.L; poseR = POSES.push.R; blend = bell; }
        else if (a.name === 'pour') { poseL = POSES.pour.L; poseR = POSES.pour.R; blend = Math.min(1, bell * 2); }
        else if (a.name === 'press') { poseL = POSES.press.L; poseR = POSES.press.R; blend = bell; }
      }
    }
    this.jug.visible = !!(a && a.name === 'pour');
    const sp = Math.min(1, speed / 6);
    const walk = Math.sin(this.t * (running ? 13 : 9)) * 0.012 * sp;
    // inercia al mirar
    this.sway.x = damp(this.sway.x, 0, 6, dt);
    this.sway.y = damp(this.sway.y, 0, 6, dt);
    const wobble = work ? Math.sin(this.t * (work === 'sort' ? 16 : 7)) : 0;
    for (const h of [this.L, this.R]) {
      const target = (h === this.L ? poseL : poseR);
      const basePose = h === this.L ? POSES[base].L : POSES[base].R;
      const out = h.cur;
      for (let i = 0; i < 7; i++) {
        const v = basePose[i] + (target[i] - basePose[i]) * (a ? blend : 1);
        out[i] = damp(out[i], v, a ? 18 : 10, dt);
      }
      let [x, y, z, rx, ry, rz, curl] = out;
      if (work === 'fold') { x += h.side * (0.06 + wobble * 0.08); rz += h.side * wobble * 0.6; y += Math.abs(wobble) * 0.04; }
      if (work === 'sort') { const ph = h === this.L ? wobble : -wobble; z -= Math.max(0, ph) * 0.12; x += h.side * Math.max(0, ph) * 0.08; curl = ph > 0 ? 0.1 : 0.85; }
      if (a && a.name === 'pour' && h === this.R) { rz -= Math.sin(a.t / a.dur * PI) * 0.6; }
      h.root.position.set(x + this.sway.x, y + walk * (h === this.L ? 1 : -1) + this.sway.y, z);
      h.root.rotation.set(rx, ry, rz);
      for (const f of h.fingers) { f.base.rotation.x = -curl * 1.2; f.mid.rotation.x = -curl * 1.4; }
      h.thumb.rotation.x = -curl * 0.8;
    }
    // fardo
    const showBundle = carrying && !pushing;
    this.bundleVis = damp(this.bundleVis, showBundle ? 1 : 0, 10, dt);
    this.bundle.visible = this.bundleVis > 0.02;
    const s = (0.6 + 0.4 * (this.carryFrac || 0)) * this.bundleVis;
    this.bundle.scale.setScalar(Math.max(0.001, s));
    this.bundle.position.set(0, -0.3 + walk * 0.5, -0.5);
    const n = Math.ceil((this.carryFrac || 0) * this.bundleItems.length);
    this.bundleItems.forEach((b, i) => (b.m.visible = i < Math.max(3, n)));
  }

  addLookSway(dx, dy) {
    this.sway.x = Math.max(-0.05, Math.min(0.05, this.sway.x - dx * 0.00008));
    this.sway.y = Math.max(-0.05, Math.min(0.05, this.sway.y + dy * 0.00008));
  }
}
