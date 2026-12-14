// Sistemas de partículas con pools fijos (sin asignaciones por frame).
import * as THREE from 'three';
import { softSprite } from './textures.js';

const VERT = /* glsl */`
  attribute float aSize;
  attribute vec4 aColor;
  attribute float aRot;
  varying vec4 vColor;
  varying float vRot;
  uniform float uScreenH;
  void main() {
    vColor = aColor;
    vRot = aRot;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uScreenH * projectionMatrix[1][1] * 0.5 / max(0.1, -mv.z);
  }
`;
const FRAG = /* glsl */`
  uniform sampler2D uMap;
  varying vec4 vColor;
  varying float vRot;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float c = cos(vRot), s = sin(vRot);
    uv = mat2(c, -s, s, c) * uv + 0.5;
    vec4 t = texture2D(uMap, uv);
    gl_FragColor = vec4(vColor.rgb * t.rgb, vColor.a * t.a);
    if (gl_FragColor.a < 0.004) discard;
    #include <colorspace_fragment>
  }
`;

export class ParticleSystem {
  constructor(max, { sprite = 'soft', additive = false, name = 'particles' } = {}) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.size = new Float32Array(max);
    this.rot = new Float32Array(max);
    // estado CPU
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.age = new Float32Array(max);
    this.s0 = new Float32Array(max);
    this.s1 = new Float32Array(max);
    this.a0 = new Float32Array(max);
    this.rgb = new Float32Array(max * 3);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.spin = new Float32Array(max);
    this.alive = 0;
    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    this.aRot = new THREE.BufferAttribute(this.rot, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos);
    g.setAttribute('aColor', this.aCol);
    g.setAttribute('aSize', this.aSize);
    g.setAttribute('aRot', this.aRot);
    g.setDrawRange(0, 0);
    this.material = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: softSprite(sprite) }, uScreenH: { value: 1080 } },
      vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.name = name;
    this.points.renderOrder = 10;
    this._c = new THREE.Color();
  }

  setScreenHeight(h) { this.material.uniforms.uScreenH.value = h; }

  /**
   * Emite partículas.
   * o: { x,y,z, count, spread:[sx,sy,sz], vel:[vx,vy,vz], velSpread, life, size, sizeEnd,
   *      color, alpha, gravity, drag, spin }
   */
  emit(o) {
    const n = o.count || 1;
    const c = this._c.set(o.color ?? '#ffffff');
    const sp = o.spread || [0, 0, 0];
    const v = o.vel || [0, 0, 0];
    const vs = o.velSpread ?? 0.5;
    for (let k = 0; k < n; k++) {
      if (this.alive >= this.max) return;
      const i = this.alive++;
      this.pos[i * 3] = o.x + (Math.random() - 0.5) * 2 * sp[0];
      this.pos[i * 3 + 1] = o.y + (Math.random() - 0.5) * 2 * sp[1];
      this.pos[i * 3 + 2] = o.z + (Math.random() - 0.5) * 2 * sp[2];
      this.vel[i * 3] = v[0] + (Math.random() - 0.5) * 2 * vs;
      this.vel[i * 3 + 1] = v[1] + (Math.random() - 0.5) * 2 * vs;
      this.vel[i * 3 + 2] = v[2] + (Math.random() - 0.5) * 2 * vs;
      this.life[i] = (o.life ?? 1.5) * (0.7 + Math.random() * 0.6);
      this.age[i] = 0;
      this.s0[i] = (o.size ?? 0.2) * (0.7 + Math.random() * 0.6);
      this.s1[i] = (o.sizeEnd ?? o.size ?? 0.2) * (0.7 + Math.random() * 0.6);
      this.a0[i] = o.alpha ?? 1;
      let cr = c.r, cg = c.g, cb = c.b;
      if (o.colorJitter) { cr *= 1 - Math.random() * o.colorJitter; cg *= 1 - Math.random() * o.colorJitter; cb *= 1 - Math.random() * o.colorJitter; }
      if (o.palette) { this._c.set(o.palette[Math.floor(Math.random() * o.palette.length)]); cr = this._c.r; cg = this._c.g; cb = this._c.b; c.set(o.color ?? '#ffffff'); }
      this.rgb[i * 3] = cr; this.rgb[i * 3 + 1] = cg; this.rgb[i * 3 + 2] = cb;
      this.grav[i] = o.gravity ?? 0;
      this.drag[i] = o.drag ?? 0.5;
      this.spin[i] = (Math.random() - 0.5) * (o.spin ?? 1);
      this.rot[i] = Math.random() * 6.28;
    }
  }

  update(dt) {
    let i = 0;
    while (i < this.alive) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) {
        // compactar: mover el último a esta posición
        const last = --this.alive;
        if (i !== last) this._copy(last, i);
        continue;
      }
      const t = this.age[i] / this.life[i];
      const d = 1 / (1 + this.drag[i] * dt);
      this.vel[i * 3] *= d; this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * d - this.grav[i] * dt; this.vel[i * 3 + 2] *= d;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      if (this.grav[i] > 0 && this.pos[i * 3 + 1] < 0.02) { this.pos[i * 3 + 1] = 0.02; this.vel[i * 3 + 1] *= -0.3; }
      this.size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * t;
      const fade = t < 0.1 ? t / 0.1 : 1 - Math.pow((t - 0.1) / 0.9, 2);
      this.col[i * 4] = this.rgb[i * 3]; this.col[i * 4 + 1] = this.rgb[i * 3 + 1]; this.col[i * 4 + 2] = this.rgb[i * 3 + 2];
      this.col[i * 4 + 3] = this.a0[i] * fade;
      this.rot[i] += this.spin[i] * dt;
      i++;
    }
    const g = this.points.geometry;
    g.setDrawRange(0, this.alive);
    if (this.alive) {
      for (const a of [this.aPos, this.aCol, this.aSize, this.aRot]) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, this.alive * a.itemSize);
        a.needsUpdate = true;
      }
    }
  }

  _copy(from, to) {
    for (let k = 0; k < 3; k++) {
      this.pos[to * 3 + k] = this.pos[from * 3 + k];
      this.vel[to * 3 + k] = this.vel[from * 3 + k];
      this.rgb[to * 3 + k] = this.rgb[from * 3 + k];
    }
    for (let k = 0; k < 4; k++) this.col[to * 4 + k] = this.col[from * 4 + k];
    this.life[to] = this.life[from]; this.age[to] = this.age[from];
    this.s0[to] = this.s0[from]; this.s1[to] = this.s1[from]; this.a0[to] = this.a0[from];
    this.grav[to] = this.grav[from]; this.drag[to] = this.drag[from]; this.spin[to] = this.spin[from];
    this.size[to] = this.size[from]; this.rot[to] = this.rot[from];
  }

  clear() { this.alive = 0; this.points.geometry.setDrawRange(0, 0); }
  dispose() { this.points.geometry.dispose(); this.material.dispose(); }
}

/** Confeti 3D: pequeños rectángulos instanciados que giran y caen. */
export class Confetti {
  constructor(max = 1500) {
    this.max = max;
    const geo = new THREE.PlaneGeometry(0.09, 0.14);
    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.p = []; // {pos, vel, rot, w, life}
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._s = new THREE.Vector3(1, 1, 1);
    this._c = new THREE.Color();
    this.palette = ['#ff3b6b', '#ffd23f', '#3bf0ff', '#7cff6b', '#b46bff', '#ff8a3b', '#ffffff'];
  }

  burst(x, y, z, count = 200, power = 6) {
    for (let i = 0; i < count; i++) {
      if (this.p.length >= this.max) this.p.shift();
      const a = Math.random() * Math.PI * 2, e = Math.random() * 0.9 + 0.3;
      this.p.push({
        pos: new THREE.Vector3(x, y, z),
        vel: new THREE.Vector3(Math.cos(a) * Math.cos(e) * power * Math.random(), Math.sin(e) * power * (0.6 + Math.random()), Math.sin(a) * Math.cos(e) * power * Math.random()),
        rot: new THREE.Vector3(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        w: new THREE.Vector3(Math.random() * 10, Math.random() * 10, Math.random() * 10),
        life: 4 + Math.random() * 3, age: 0,
        color: this.palette[Math.floor(Math.random() * this.palette.length)],
      });
    }
  }

  rain(cx, cz, w, d, y, count) {
    for (let i = 0; i < count; i++) {
      if (this.p.length >= this.max) this.p.shift();
      this.p.push({
        pos: new THREE.Vector3(cx + (Math.random() - 0.5) * w, y + Math.random() * 3, cz + (Math.random() - 0.5) * d),
        vel: new THREE.Vector3((Math.random() - 0.5), -1 - Math.random(), (Math.random() - 0.5)),
        rot: new THREE.Vector3(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        w: new THREE.Vector3(Math.random() * 8, Math.random() * 8, Math.random() * 8),
        life: 6 + Math.random() * 3, age: 0,
        color: this.palette[Math.floor(Math.random() * this.palette.length)],
      });
    }
  }

  update(dt) {
    let n = 0;
    for (let i = this.p.length - 1; i >= 0; i--) {
      const c = this.p[i];
      c.age += dt;
      if (c.age > c.life) { this.p.splice(i, 1); continue; }
      c.vel.y -= 4.5 * dt;
      c.vel.multiplyScalar(1 / (1 + 1.8 * dt));
      c.vel.x += Math.sin(c.age * 5 + i) * dt * 2;
      c.pos.addScaledVector(c.vel, dt);
      if (c.pos.y < 0.02) { c.pos.y = 0.02; c.vel.set(0, 0, 0); c.w.multiplyScalar(0.9); }
      c.rot.addScaledVector(c.w, dt);
    }
    for (const c of this.p) {
      this._q.setFromEuler(this._e.set(c.rot.x, c.rot.y, c.rot.z));
      const fade = Math.min(1, (c.life - c.age) * 2);
      this._s.setScalar(fade);
      this._m.compose(c.pos, this._q, this._s);
      this.mesh.setMatrixAt(n, this._m);
      this.mesh.setColorAt(n, this._c.set(c.color));
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  clear() { this.p = []; this.mesh.count = 0; }
}

/** Agrupa todos los efectos de partículas del juego. */
export class FX {
  constructor(scene, quality = 'high') {
    const mul = quality === 'low' ? 0.4 : quality === 'medium' ? 0.7 : 1;
    this.foam = new ParticleSystem(Math.floor(2500 * mul), { sprite: 'bubble', name: 'foam' });
    this.steam = new ParticleSystem(Math.floor(1500 * mul), { sprite: 'smoke', name: 'steam' });
    this.water = new ParticleSystem(Math.floor(1500 * mul), { sprite: 'soft', name: 'water' });
    this.spark = new ParticleSystem(Math.floor(3000 * mul), { sprite: 'spark', additive: true, name: 'spark' });
    this.smoke = new ParticleSystem(Math.floor(800 * mul), { sprite: 'smoke', name: 'smoke' });
    this.dust = new ParticleSystem(Math.floor(1500 * mul), { sprite: 'smoke', name: 'dust' });
    this.confetti = new Confetti(Math.floor(1800 * mul));
    this.all = [this.foam, this.steam, this.water, this.spark, this.smoke, this.dust];
    for (const s of this.all) scene.add(s.points);
    scene.add(this.confetti.mesh);
  }
  setScreenHeight(h) { for (const s of this.all) s.setScreenHeight(h); }
  update(dt) { for (const s of this.all) s.update(dt); this.confetti.update(dt); }
  clear() { for (const s of this.all) s.clear(); this.confetti.clear(); }
  get count() { return this.all.reduce((a, s) => a + s.alive, 0) + this.confetti.p.length; }
}
