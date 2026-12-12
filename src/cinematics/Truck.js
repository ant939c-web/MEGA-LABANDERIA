// Camión industrial gigante (modelo procedural).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { M, box, cyl, sphere } from '../world/props.js';
import { label } from '../render/textures.js';

const PI = Math.PI;

export class TruckModel {
  constructor({ color = '#d62828', scale = 1.35 } = {}) {
    this.root = new THREE.Group();
    this.root.scale.setScalar(scale);
    this.scale = scale;
    const body = this.body = new THREE.Group();
    this.root.add(body);
    const paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.4, roughness: 0.45, clearcoat: 0.3, clearcoatRoughness: 0.4 });
    const chrome = M.chrome();
    const dark = M.color('#1b1d21', 0.6, 0.3);
    // Convención: el frente de la cabina mira hacia +z local; la parte trasera del remolque hacia -z.
    // remolque
    const trailerLen = 11, tw = 3.0, th = 3.6;
    const logo = label('MEGA LAVANDERÍA', { w: 2048, h: 512, bg: '#f4f6f8', fg: '#d62828', accent: '#1e88e5', sub: '🚚 CALZONCILLOS EXPRESS 🩲', font: '900 260px Inter, Arial Black, sans-serif' });
    const sideMat = new THREE.MeshStandardMaterial({ map: logo, roughness: 0.4, metalness: 0.2 });
    const white = M.color('#f4f6f8', 0.4, 0.2);
    const trailer = new THREE.Mesh(new THREE.BoxGeometry(tw, th, trailerLen), [sideMat, sideMat, white, dark, white, white]);
    trailer.position.set(0, 1.2 + th / 2, -trailerLen / 2 + 0.2);
    trailer.castShadow = true; trailer.receiveShadow = true;
    body.add(trailer);
    this.trailerBack = -trailerLen + 0.2;
    // bandas laterales y chasis
    for (const s of [-1, 1]) body.add(box(0.05, 0.25, trailerLen, M.color('#ffd23f', 0.4), { x: s * (tw / 2 + 0.03), y: 1.35, z: -trailerLen / 2 + 0.2 }));
    body.add(box(2.4, 0.35, trailerLen + 4, dark, { y: 0.95, z: -trailerLen / 2 + 1.5 }));
    // puertas traseras (bisagras en los laterales)
    this.doors = [];
    const doorMat = M.color('#e4e7ea', 0.35, 0.4);
    for (const s of [-1, 1]) {
      const hinge = new THREE.Group();
      hinge.position.set(s * tw / 2, 1.2 + th / 2, this.trailerBack - 0.02);
      const d = box(tw / 2 - 0.02, th - 0.05, 0.08, doorMat);
      d.position.x = -s * (tw / 4);
      hinge.add(d);
      for (let k = 0; k < 2; k++) hinge.add(cyl(0.03, 0.03, th - 0.4, chrome, { x: -s * (tw / 4 + (k ? 0.3 : -0.3)), z: -0.08 }));
      const lb = label('🩲', { w: 256, h: 256, bg: null, fg: '#d62828', font: '200px serif' });
      const icon = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), new THREE.MeshBasicMaterial({ map: lb, transparent: true }));
      icon.position.set(-s * tw / 4, 0.6, -0.05); icon.rotation.y = PI; hinge.add(icon);
      body.add(hinge);
      this.doors.push({ hinge, s });
    }
    // interior oscuro del remolque (visible al abrir)
    const inner = box(tw - 0.1, th - 0.1, 0.05, M.color('#24262b', 0.9), { y: 1.2 + th / 2, z: this.trailerBack + 0.05, cast: false });
    body.add(inner);
    // pilotos traseros
    this.tailMats = [];
    for (const s of [-1, 1]) {
      const m = new THREE.MeshStandardMaterial({ color: '#400', emissive: '#ff1010', emissiveIntensity: 0.6 });
      body.add(box(0.35, 0.18, 0.06, m, { x: s * (tw / 2 - 0.3), y: 1.05, z: this.trailerBack - 0.08 }));
      this.tailMats.push(m);
    }
    // cabina
    const cab = new THREE.Group(); cab.position.z = 2.2; body.add(cab);
    const cabBody = new THREE.Mesh(new RoundedBoxGeometry(3.0, 2.8, 2.8, 3, 0.25), paint);
    cabBody.position.set(0, 2.6, 0.6); cabBody.castShadow = true; cab.add(cabBody);
    const hood = new THREE.Mesh(new RoundedBoxGeometry(2.8, 1.4, 1.8, 3, 0.2), paint);
    hood.position.set(0, 1.85, 2.6); hood.castShadow = true; cab.add(hood);
    const glass = new THREE.MeshPhysicalMaterial({ color: '#1a2a3a', metalness: 0.2, roughness: 0.15, clearcoat: 0.3 });
    const ws = box(2.6, 1.1, 0.05, glass, { y: 3.2, z: 2.02, cast: false }); ws.rotation.x = -0.15; cab.add(ws);
    for (const s of [-1, 1]) cab.add(box(0.05, 0.9, 1.5, glass, { x: s * 1.51, y: 3.2, z: 0.9, cast: false }));
    // parrilla cromada y parachoques
    cab.add(box(2.2, 1.0, 0.08, chrome, { y: 1.8, z: 3.52 }));
    for (let i = 0; i < 6; i++) cab.add(box(2.1, 0.05, 0.1, dark, { y: 1.4 + i * 0.16, z: 3.56, cast: false }));
    cab.add(box(3.1, 0.35, 0.3, chrome, { y: 1.0, z: 3.6 }));
    // faros
    this.headMats = [];
    for (const s of [-1, 1]) {
      const m = new THREE.MeshStandardMaterial({ color: '#fff', emissive: '#fff6d0', emissiveIntensity: 3 });
      cab.add(box(0.45, 0.25, 0.08, m, { x: s * 1.15, y: 1.85, z: 3.55 }));
      this.headMats.push(m);
      const spot = new THREE.SpotLight('#fff6d0', 60, 40, 0.5, 0.6, 1);
      spot.position.set(s * 1.15, 1.85, 3.6); spot.target.position.set(s * 1.15, 0, 20);
      cab.add(spot, spot.target);
    }
    // tubos de escape y bocina
    for (const s of [-1, 1]) {
      cab.add(cyl(0.12, 0.12, 3.4, chrome, { x: s * 1.6, y: 3.1, z: -0.6 }));
      cab.add(cyl(0.1, 0.12, 0.5, chrome, { x: s * 0.7, y: 4.15, z: 0.9, rx: PI / 2 }));
    }
    this.exhausts = [new THREE.Vector3(-1.6, 4.8, 1.6), new THREE.Vector3(1.6, 4.8, 1.6)];
    // luces de techo de la cabina
    for (let i = 0; i < 5; i++) cab.add(box(0.15, 0.1, 0.12, M.emissive('#ffb400', 3), { x: -0.8 + i * 0.4, y: 4.05, z: 1.9, cast: false }));
    // ruedas
    this.wheels = [];
    const tire = new THREE.CylinderGeometry(0.62, 0.62, 0.5, 24);
    const rim = new THREE.CylinderGeometry(0.35, 0.35, 0.52, 16);
    const axles = [4.7, 2.0, -5.6, -7.1, -8.6];
    for (const z of axles) for (const s of [-1, 1]) {
      const w = new THREE.Group();
      const t = new THREE.Mesh(tire, M.rubber()); t.rotation.z = PI / 2; t.castShadow = true; w.add(t);
      const r = new THREE.Mesh(rim, chrome); r.rotation.z = PI / 2; w.add(r);
      w.position.set(s * 1.35, 0.62, z);
      body.add(w); this.wheels.push(w);
    }
    // guardabarros
    for (const z of axles) for (const s of [-1, 1]) body.add(box(0.55, 0.12, 1.5, dark, { x: s * 1.35, y: 1.32, z }));
    this.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.wheelAngle = 0;
  }

  /** Punto de la parte trasera del remolque (mundo). */
  rearWorld(out = new THREE.Vector3()) {
    return out.set(0, 2.6, this.trailerBack - 0.3).applyMatrix4(this.root.matrixWorld);
  }

  exhaustWorld(i, out = new THREE.Vector3()) { return out.copy(this.exhausts[i]).applyMatrix4(this.root.matrixWorld); }

  setDoors(t) {
    for (const d of this.doors) d.hinge.rotation.y = d.s * t * 1.95;
  }

  roll(dist) {
    this.wheelAngle += dist / (0.62 * this.scale);
    for (const w of this.wheels) w.rotation.x = this.wheelAngle;
  }

  dispose() {
    this.root.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  }
}
