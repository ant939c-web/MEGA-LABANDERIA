// Ropa regada por TODO el suelo de la lavandería.
//
// La simulación lleva el suelo en celdas de 2×2 m (sim.floor.counts) con el
// número REAL de prendas de cada celda. Aquí se dibuja con dos capas baratas:
//  1. Una "alfombra" de tela: un único plano con la textura de montón de ropa
//     y una máscara de cobertura (DataTexture) con bordes orgánicos por ruido.
//     Donde hay pocas prendas se ve el piso; al llover ropa se va tapando.
//  2. Prendas 3D sueltas encima (BatchedMesh, LOD por distancia a la cámara)
//     para que de cerca tenga relieve real: nunca una prenda por objeto.
import * as THREE from 'three';
import { GarmentBatch, garmentColor, patchTexture, FLOOR_Y, CLOTH_DEFINES } from '../render/GarmentField.js';
import { Noise, rng } from '../render/textures.js';
import { buildMixTable, pickFromMix } from '../sim/garments.js';
import { FLOOR_FULL } from '../sim/levels.js';

const PX = 4;            // píxeles de máscara por celda
const MAX_PER_CELL = 22; // prendas 3D por celda (como máximo, de cerca)
const FAR_PER_CELL = 7;  // prendas 3D por celda lejos de la cámara
const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const _c = new THREE.Color();

/** Cobertura visual de una celda (0..1+) según sus prendas reales. */
export function cellCoverage(n) { return n > 0 ? Math.pow(n / FLOOR_FULL, 0.6) * 1.25 : 0; }

export class FloorCover {
  constructor({ group, sim, level, quality = {}, palette = null }) {
    this.sim = sim; this.group = group;
    const F = sim.floor;
    this.F = F;
    this.N = F.nx * F.nz;
    this.palette = palette;
    this.shown = Float32Array.from(F.counts);
    this.version = F.version;
    this.delay = 0;
    this.sinceDelay = 99;
    this.dirty = true;
    this.texTimer = 0;
    this.lodTimer = 0;
    this.radius = quality.floorR ?? 28;
    this.enabled = this.N > 0;
    if (!this.enabled) return;

    // ---------- capa 1: alfombra de tela con máscara de cobertura
    const W = F.nx * F.C, D = F.nz * F.C;
    this.tw = F.nx * PX; this.th = F.nz * PX;
    this.alpha = new Uint8Array(this.tw * this.th * 4);
    this.mask = new THREE.DataTexture(this.alpha, this.tw, this.th, THREE.RGBAFormat);
    this.mask.magFilter = THREE.LinearFilter;
    this.mask.minFilter = THREE.LinearFilter;
    this.mask.generateMipmaps = false;
    this.mask.needsUpdate = true;
    // ruido fijo por píxel: bordes de mancha irregulares (no cuadrados)
    const nz = new Noise(level.index * 31 + 7);
    this.noise = new Float32Array(this.tw * this.th);
    this.blend = new Uint8Array(this.tw * this.th); // mezcla de 2 escalas de textura: rompe la repetición
    for (let y = 0; y < this.th; y++) for (let x = 0; x < this.tw; x++) {
      this.noise[y * this.tw + x] = nz.fbm(x / 5.3, y / 5.3, 4096, 3) - 0.5;
      const b = nz.fbm(x / 23 + 50, y / 23 + 50, 4096, 3);
      this.blend[y * this.tw + x] = Math.max(0, Math.min(255, (b - 0.3) / 0.4 * 255)) | 0;
    }
    const pt = patchTexture(level.mix, 'dirty', level.index + 2, palette);
    const map = pt.map.clone(), nrm = pt.normalMap.clone();
    map.repeat.set(W / 3.2, D / 3.2); nrm.repeat.set(W / 3.2, D / 3.2);
    this.mat = new THREE.MeshStandardMaterial({
      color: '#9f978c', map, normalMap: nrm, normalScale: new THREE.Vector2(0.45, 0.45),
      alphaMap: this.mask, alphaTest: 0.5, roughness: 1, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.mat.defines = { ...CLOTH_DEFINES };
    // máscara: R = sombreado (bordes finos más oscuros, variación), G = cobertura (alphaMap), B = mezcla
    this.mat.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `
        #ifdef USE_MAP
          vec4 fcMask = texture2D( alphaMap, vAlphaMapUv );
          // de cerca la alfombra pasa a ser la capa de fondo, en sombra y sin detalle
          // (encima van prendas 3D reales); de lejos tapa todo el piso
          float fcNear = 1.0 - smoothstep( 3.5, 13.0, length( vViewPosition ) );
          vec4 fcA = texture2D( map, vMapUv, fcNear * 2.5 );
          vec4 fcB = texture2D( map, mat2( 0.8, -0.6, 0.6, 0.8 ) * vMapUv * 0.61 + vec2( 0.37, 0.11 ), fcNear * 2.5 );
          vec4 sampledDiffuseColor = mix( fcA, fcB, fcMask.b );
          sampledDiffuseColor.rgb *= fcMask.r * mix( 1.0, 0.5, fcNear );
          diffuseColor *= sampledDiffuseColor;
        #endif
      `);
    };
    const geo = new THREE.PlaneGeometry(W, D, 1, 1);
    geo.rotateX(-Math.PI / 2);
    this.plane = new THREE.Mesh(geo, this.mat);
    this.plane.name = 'floorCloth';
    this.plane.position.set(F.x0 + W / 2, 0.035, F.z0 + D / 2);
    this.plane.receiveShadow = true;
    group.add(this.plane);

    // ---------- capa 2: prendas 3D sueltas (sólo cerca de la cámara)
    this.batch = new GarmentBatch(quality.floor ?? 6000, { name: 'floorGarments' });
    group.add(this.batch.mesh);
    this.table = buildMixTable(level.mix);
    this.cells = new Map(); // celda → { items, n, hi }
    this.seed = level.index * 1013 + 17;
    this._rebuildMask();
  }

  /** Retrasa la aparición de ropa nueva en el suelo (mientras cae del techo). */
  delayReveal(sec) {
    // en avalanchas no se retrasa sin fin: como mucho una espera cada pocos segundos
    if (this.delay <= 0 && this.sinceDelay > 1.5) { this.delay = sec; this.sinceDelay = 0; }
  }

  // --------------------------------------------------------------- máscara
  _rebuildMask() {
    const F = this.F, tw = this.tw, th = this.th, a = this.alpha, cov = this._cov || (this._cov = new Float32Array(this.N));
    for (let c = 0; c < this.N; c++) cov[c] = F.mask[c] ? Math.min(1.6, cellCoverage(this.shown[c])) : 0;
    const nx = F.nx, nzc = F.nz;
    for (let py = 0; py < th; py++) {
      // la fila 0 de la textura es el borde +Z del plano
      const fz = (th - 1 - py + 0.5) / PX - 0.5;
      const j0 = Math.max(0, Math.min(nzc - 1, Math.floor(fz))), j1 = Math.min(nzc - 1, j0 + 1);
      const tz = Math.max(0, Math.min(1, fz - j0));
      for (let px = 0; px < tw; px++) {
        const fx = (px + 0.5) / PX - 0.5;
        const i0 = Math.max(0, Math.min(nx - 1, Math.floor(fx))), i1 = Math.min(nx - 1, i0 + 1);
        const tx = Math.max(0, Math.min(1, fx - i0));
        const v = (cov[j0 * nx + i0] * (1 - tx) + cov[j0 * nx + i1] * tx) * (1 - tz)
                + (cov[j1 * nx + i0] * (1 - tx) + cov[j1 * nx + i1] * tx) * tz;
        // umbral con ruido: manchas orgánicas que crecen hasta taparlo todo
        const k = v + this.noise[py * tw + px] * 0.9;
        const t = Math.max(0, Math.min(1, (k - 0.32) / 0.12));
        const o = (py * tw + px) * 4, q = py * tw + px;
        const sh = Math.max(0, Math.min(1, (k - 0.32) / 0.45));
        a[o] = (255 * (0.62 + sh * 0.3 + this.noise[q] * 0.25)) | 0;
        a[o + 1] = (t * 255) | 0;
        a[o + 2] = this.blend[q]; a[o + 3] = 255;
      }
    }
    this.mask.needsUpdate = true;
  }

  // --------------------------------------------------------------- prendas 3D
  _cellItems(c) {
    const F = this.F;
    const rand = rng(this.seed + c * 7919);
    const cx = F.x0 + ((c % F.nx) + 0.5) * F.C, cz = F.z0 + (Math.floor(c / F.nx) + 0.5) * F.C;
    const items = [];
    for (let k = 0; k < MAX_PER_CELL; k++) {
      const type = pickFromMix(this.table, rand());
      items.push({
        type, variant: rand() < 0.5 ? 0 : 1, r: rand(), id: -1,
        x: cx + (rand() - 0.5) * F.C * 1.05, z: cz + (rand() - 0.5) * F.C * 1.05,
        // casi planas (tela tirada en el suelo): un giro leve, y se apoyan por su punto más bajo
        yaw: rand() * Math.PI * 2, tx: (rand() - 0.5) * 0.12, tz: (rand() - 0.5) * 0.12,
        s: 0.7 + rand() * 0.35, lift: rand(),
      });
    }
    return { items, n: 0, hi: -1, h: -1 };
  }

  _target(c, near) {
    const n = this.shown[c];
    if (n < 1 || !this.F.mask[c]) return 0;
    const cap = near ? MAX_PER_CELL : FAR_PER_CELL;
    return Math.max(1, Math.min(cap, Math.round(cap * Math.min(1, cellCoverage(n)))));
  }

  _applyCell(c, rec, want, hi) {
    const b = this.batch;
    // altura extra cuando la celda pasa de "tapada": la ropa se amontona
    const over = Math.max(0, this.shown[c] / FLOOR_FULL - 1);
    const h = Math.min(0.5, over * 0.12);
    const relayout = hi !== rec.hi || Math.abs(h - rec.h) > 0.01;
    for (let k = 0; k < rec.items.length; k++) {
      const it = rec.items[k];
      if (k < want) {
        const geo = b.geoId(it.type, it.variant, hi ? 0 : 1);
        let fresh = false;
        if (it.id < 0) { it.id = b.alloc(geo); fresh = true; if (it.id < 0) continue; }
        if (fresh || relayout) {
          _e.set(it.tx, it.yaw, it.tz); _q.setFromEuler(_e);
          // el punto más bajo de la prenda toca el suelo: ni flota ni se hunde en el piso
          _p.set(it.x, FLOOR_Y + b.sink(geo, _q, it.s) + k * 0.006 + h * (0.4 + it.lift * 0.6), it.z);
          _s.setScalar(it.s);
          _m.compose(_p, _q, _s);
          b.set(it.id, geo, _m, garmentColor(it.type, 'dirty', it.r, _c, this.palette));
        }
      } else if (it.id >= 0) { b.release(it.id); it.id = -1; }
    }
    rec.n = want; rec.hi = hi; rec.h = h;
  }

  _lod(cam) {
    const F = this.F, R = this.radius, R2 = R * R, HI2 = 14 * 14;
    const i0 = Math.max(0, Math.floor((cam.x - R - F.x0) / F.C)), i1 = Math.min(F.nx - 1, Math.floor((cam.x + R - F.x0) / F.C));
    const j0 = Math.max(0, Math.floor((cam.z - R - F.z0) / F.C)), j1 = Math.min(F.nz - 1, Math.floor((cam.z + R - F.z0) / F.C));
    const seen = new Set();
    // primero las celdas más cercanas: si se acaba el presupuesto, faltan las lejanas
    const list = [];
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const c = j * F.nx + i;
      const dx = F.x0 + (i + 0.5) * F.C - cam.x, dz = F.z0 + (j + 0.5) * F.C - cam.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > R2) continue;
      list.push(c, d2);
    }
    const order = [];
    for (let k = 0; k < list.length; k += 2) order.push(k);
    order.sort((a, b) => list[a + 1] - list[b + 1]);
    for (const k of order) {
      const c = list[k], near = list[k + 1] < HI2, want = this._target(c, near);
      let rec = this.cells.get(c);
      if (!want && !rec) continue;
      if (!rec) { rec = this._cellItems(c); this.cells.set(c, rec); }
      seen.add(c);
      this._applyCell(c, rec, want, near ? 1 : 0);
    }
    for (const [c, rec] of this.cells) if (!seen.has(c)) { this._applyCell(c, rec, 0, rec.hi); this.cells.delete(c); }
  }

  // --------------------------------------------------------------- bucle
  update(dt, cam) {
    if (!this.enabled) return;
    const F = this.F;
    this.delay = Math.max(0, this.delay - dt);
    this.sinceDelay += dt;
    if (F.version !== this.version) { this.version = F.version; this.dirty = true; }
    if (this.dirty) {
      // bajar es instantáneo (recoger); subir se anima (la ropa va cayendo)
      const k = 1 - Math.exp(-dt * 2.2);
      let moving = false;
      for (let c = 0; c < this.N; c++) {
        const t = F.counts[c], s = this.shown[c];
        if (t === s) continue;
        if (t < s) this.shown[c] = t;
        else if (this.delay <= 0) { const v = s + (t - s) * k + 0.5; this.shown[c] = v >= t ? t : v; }
        if (this.shown[c] !== t) moving = true;
      }
      this.texTimer -= dt;
      if (this.texTimer <= 0) { this.texTimer = 1 / 12; this._rebuildMask(); this.lodTimer = 0; }
      if (!moving && this.delay <= 0) { this.dirty = false; this._rebuildMask(); this.lodTimer = 0; }
    }
    this.lodTimer -= dt;
    if (this.lodTimer <= 0) { this.lodTimer = 0.35; this._lod(cam); }
  }

  /** Prendas mostradas (aprox.) en la celda de (x, z): para depuración/tests. */
  shownAt(x, z) { const c = this.sim.floorCell(x, z); return c < 0 ? 0 : this.shown[c]; }

  dispose() {
    if (!this.enabled) return;
    this.group.remove(this.plane); this.group.remove(this.batch.mesh);
    this.plane.geometry.dispose(); this.mat.map.dispose(); this.mat.normalMap.dispose(); this.mask.dispose(); this.mat.dispose();
    this.batch.dispose();
  }
}
