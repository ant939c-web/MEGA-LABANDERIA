// Espuma gigante: cientos de burbujas instanciadas que salen disparadas de la
// lavadora, se extienden por el suelo y por encima de los montones, tiemblan y
// se deshacen poco a poco. Sigue a sim.foamZones (temporal: nunca bloquea).
import * as THREE from 'three';
import { rng } from '../render/textures.js';

const MAX = 1400;
const PER_ZONE = 420;
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

function foamGeometry() {
  const g = new THREE.IcosahedronGeometry(1, 3);
  const p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = 1 + Math.sin(v.x * 5.1) * Math.cos(v.z * 4.3) * 0.06 + Math.sin(v.y * 7.7 + v.x * 3) * 0.04;
    v.multiplyScalar(n);
    if (v.y < -0.2) v.y = -0.2 + (v.y + 0.2) * 0.25; // base aplastada
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

export class FoamField {
  constructor(group, sim, heightAt) {
    this.sim = sim; this.heightAt = heightAt;
    this.mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.42, metalness: 0, emissive: '#cfe6ff', emissiveIntensity: 0.18, transparent: true, opacity: 0.96 });
    this.mesh = new THREE.InstancedMesh(foamGeometry(), this.mat, MAX);
    this.mesh.name = 'foam';
    this.mesh.count = 0;
    this.mesh.castShadow = false; this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(this.mesh);
    this.zones = new Map(); // zone.id → { blobs }
    this.time = 0;
    this.burst = []; // zonas recién creadas para efectos externos
  }

  _make(z) {
    const w = this.sim.washers[z.washer] || { x: z.x, z: z.z, rot: 0 };
    const rand = rng(z.id * 7919 + 3);
    const blobs = [];
    const fx = Math.sin(w.rot || 0), fz = Math.cos(w.rot || 0);
    const ox = w.x + fx * 2.2, oz = w.z + fz * 2.2;
    for (let i = 0; i < PER_ZONE; i++) {
      // destino: disco irregular centrado en la zona, más denso hacia la lavadora
      const a = rand() * Math.PI * 2, rr = Math.pow(rand(), 0.7) * z.r * (0.75 + 0.35 * Math.sin(a * 3 + z.id));
      const tx = z.x + Math.cos(a) * rr, tz = z.z + Math.sin(a) * rr;
      blobs.push({
        ox, oz, oy: 1.6 + rand() * 1.2, tx, tz,
        delay: rand() * 2.2 * (rr / z.r), // los cercanos salen antes
        size: 0.45 + rand() * 0.9 * (1 - rr / z.r * 0.5), arc: 1.5 + rand() * 3.5,
        ph: rand() * 6.28, sp: 1 + rand() * 2, stack: rand() < 0.35 ? 0.4 + rand() * 0.8 : 0,
        tint: 0.9 + rand() * 0.1,
      });
    }
    return { blobs, zone: z };
  }

  update(dt) {
    this.time += dt;
    const sim = this.sim, now = sim.now;
    const seen = new Set();
    for (const z of sim.foamZones) {
      seen.add(z.id);
      if (!this.zones.has(z.id)) { this.zones.set(z.id, this._make(z)); this.burst.push(z); }
    }
    for (const id of [...this.zones.keys()]) if (!seen.has(id)) this.zones.delete(id);
    let n = 0;
    for (const { blobs, zone: z } of this.zones.values()) {
      const age = now - z.t0, life = z.until - z.t0;
      const fade = Math.min(1, Math.max(0, (z.until - now) / Math.min(8, life * 0.35))); // se deshace al final
      for (const b of blobs) {
        if (n >= MAX) break;
        const t = (age - b.delay) / 1.4; // vuelo desde la puerta
        if (t <= 0) continue;
        let x, y, zz, s;
        if (t < 1) {
          const e = 1 - Math.pow(1 - t, 2);
          x = b.ox + (b.tx - b.ox) * e; zz = b.oz + (b.tz - b.oz) * e;
          y = b.oy * (1 - t) + Math.sin(t * Math.PI) * b.arc;
          s = b.size * (0.3 + 0.7 * t);
        } else {
          x = b.tx; zz = b.tz;
          const ground = this.heightAt(x, zz);
          const settle = Math.min(1, (t - 1) * 2);
          y = ground + b.size * 0.35 + b.stack * settle + Math.sin(this.time * b.sp + b.ph) * 0.05;
          const wob = 1 + Math.sin(this.time * b.sp * 1.7 + b.ph) * 0.06;
          s = b.size * wob * (0.85 + 0.25 * Math.min(1, (t - 1) * 0.4));
        }
        s *= fade;
        if (s < 0.02) continue;
        _p.set(x, y, zz);
        _s.set(s, s * 0.8, s);
        _m.compose(_p, _q, _s);
        this.mesh.setMatrixAt(n, _m);
        _c.setScalar(b.tint);
        this.mesh.setColorAt(n, _c);
        n++;
      }
    }
    this.mesh.count = n;
    if (n) {
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
    this.mesh.visible = n > 0;
  }

  /** Cobertura de espuma (0..1) en (x, z) — para efectos de pasos/partículas. */
  coverAt(x, z) {
    let k = 0;
    for (const f of this.sim.foamZones) {
      const d = Math.hypot(x - f.x, z - f.z);
      if (d < f.r) k = Math.max(k, 1 - d / f.r);
    }
    return k;
  }

  dispose() { this.mesh.geometry.dispose(); this.mat.dispose(); this.mesh.dispose(); }
}
