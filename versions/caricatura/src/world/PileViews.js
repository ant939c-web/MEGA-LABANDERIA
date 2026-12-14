// Representación de TODAS las montañas y montones de ropa del nivel.
//  - Montañas grandes → MoundPile (instancias en la superficie + núcleo, LOD).
//  - Montoncitos de pasillo / ropa soltada → HeapField (un único BatchedMesh).
// Se sincroniza cada fotograma con la simulación: crecen, encogen, aparecen y
// desaparecen siguiendo el contador REAL de cada montón.
import * as THREE from 'three';
import { MoundPile, HeapField } from '../render/GarmentField.js';
import { pileRadius } from '../sim/LaundrySim.js';

const BOXERS_MIX = { boxers: 1 };
const FOAM_PALETTE = ['#e9f3ff', '#cfe4ff', '#9fc8ff', '#ffffff', '#b8d8ff'];

export class PileViews {
  constructor({ group, sim, level, quality, castShadow }) {
    this.group = group; this.sim = sim; this.level = level; this.q = quality;
    this.castShadow = castShadow;
    this.heaps = new HeapField(quality.heaps || 3000);
    group.add(this.heaps.mesh);
    this.views = new Map(); // pileId → { pile, type:'mound'|'heap', mound?, box }
    this.offsets = new Map(); // pileId → prendas "en camino" (aún no visibles: camión descargando)
    this.camPos = new THREE.Vector3();
    // interior del edificio: las montañas se recortan contra las paredes
    const [W, D] = level.size;
    this.bounds = { minX: -W / 2 + 0.12, maxX: W / 2 - 0.12, minZ: -D / 2 + 0.12, maxZ: D / 2 - 0.12 };
    this.ceilFn = null; // (x, z) → altura libre (techo, lámparas, vigas)
    this.ceilMinFn = null;
    // presupuesto de instancias para las montañas iniciales ∝ superficie VISIBLE
    const big = sim.piles.filter((p) => this._isBig(p));
    const area = big.reduce((a, p) => a + p.R * p.R * this._visFrac(p), 0) || 1;
    this.budget = quality.mound;
    this.perArea = this.budget / area;
  }

  /** Fracción de la base de la montaña que queda dentro del edificio (0..1). */
  _visFrac(p) {
    const b = this.bounds, R = p.R * 1.2;
    let inside = 0, n = 0;
    for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) {
      const u = i / 6, v = j / 6;
      if (u * u + v * v > 1) continue;
      n++;
      const x = p.x + u * R, z = p.z + v * R;
      if (x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ) inside++;
    }
    return n ? Math.max(0.2, inside / n) : 1;
  }

  /** Altura libre mínima sobre la base de un montón (con su crecimiento máximo). */
  _ceilMin(p) { return this.ceilMinFn ? this.ceilMinFn(p.x, p.z, p.R * 2) : Infinity; }

  /** Instala la altura libre (por punto y mínima en un círculo) y la aplica a las montañas ya creadas. */
  setCeilFn(atFn, minFn) {
    this.ceilFn = atFn; this.ceilMinFn = minFn;
    for (const v of this.views.values()) if (v.type === 'mound') v.mound.setCeil(atFn, this._ceilMin(v.pile));
  }

  _isBig(p) { return p.base >= 5000 && p.R >= 2.2 && p.role !== 'scatter' && p.role !== 'drop'; }

  _mix(p) { return p.kind === 'boxers' ? BOXERS_MIX : this.level.mix; }

  _create(p) {
    const box = new THREE.Box3();
    if (this._isBig(p)) {
      const vf = this._visFrac(p); // las prendas que quedarían tras el muro no se dibujan
      const inst = Math.round(Math.min(3200 / vf, Math.max(160 / vf, p.R * p.R * this.perArea)));
      const mound = new MoundPile({
        x: p.x, z: p.z, r: p.R, mix: this._mix(p), maxInstances: inst, castShadow: this.castShadow,
        seed: p.seed % 10000, baseCount: p.base, heightScale: p.H / p.R, maxH: this.level.height - 1.2,
        bounds: this.bounds, ceilAt: this.ceilFn, ceilMin: this._ceilMin(p),
        kind: p.kind === 'foam' ? 'wet' : 'dirty', palette: p.kind === 'foam' ? FOAM_PALETTE : null,
      });
      mound.setCount(p.count);
      mound.f = mound.targetF * (this._fresh ? 0 : 1);
      this.group.add(mound.group);
      const v = { pile: p, type: 'mound', mound, box };
      this.views.set(p.id, v);
      return v;
    }
    const H = Math.max(0.35, Math.min(1.1, p.R * 0.55));
    this.heaps.add({ id: p.id, x: p.x, z: p.z, R: p.R, H, base: p.base, mix: this._mix(p), kind: p.kind === 'foam' ? 'wet' : 'dirty', palette: p.kind === 'foam' ? FOAM_PALETTE : null, seed: p.seed % 10000, slots: Math.round(Math.min(40, 14 + p.R * 14)), scale: Math.min(1.15, 0.7 + p.R * 0.25) });
    const v = { pile: p, type: 'heap', box };
    this.views.set(p.id, v);
    return v;
  }

  _dispose(v) {
    if (v.type === 'mound') { this.group.remove(v.mound.group); v.mound.dispose(); }
    else this.heaps.remove(v.pile.id);
    this.views.delete(v.pile.id);
  }

  sync(dt, camPos, fresh = true) {
    this._fresh = fresh;
    const seen = new Set();
    for (const p of this.sim.piles) {
      seen.add(p.id);
      let v = this.views.get(p.id);
      if (!v) v = this._create(p);
      const shown = Math.max(0, p.count - (this.offsets.get(p.id) || 0));
      if (v.type === 'mound') {
        v.mound.setCount(shown);
        v.mound.update(dt, camPos);
        const R = v.mound.radius(), Hm = v.mound.peak();
        v.box.min.set(p.x - R, 0, p.z - R); v.box.max.set(p.x + R, Math.max(0.6, Hm), p.z + R);
        v.mound.group.visible = v.mound.f > 0.001;
      } else {
        this.heaps.set(p.id, shown);
        const R = pileRadius(p) + 0.2;
        v.box.min.set(p.x - R, 0, p.z - R); v.box.max.set(p.x + R, 1.0, p.z + R);
      }
    }
    for (const v of [...this.views.values()]) if (!seen.has(v.pile.id)) this._dispose(v);
    this._buildGrid();
  }

  /**
   * Rejilla espacial (celdas de 4 m) con los montones que tocan cada celda:
   * heightAt() la consulta miles de veces por fotograma (física, robots,
   * espuma) y así no recorre los 140 montones cada vez.
   */
  _buildGrid() {
    const [W, D] = this.level.size;
    const C = 4, nx = Math.ceil((W + 8) / C), nz = Math.ceil((D + 8) / C);
    const x0 = -(W + 8) / 2, z0 = -(D + 8) / 2;
    if (!this.grid || this.grid.cells.length !== nx * nz) this.grid = { C, nx, nz, x0, z0, cells: Array.from({ length: nx * nz }, () => []) };
    const g = this.grid;
    for (const c of g.cells) c.length = 0;
    for (const v of this.views.values()) {
      const p = v.pile;
      let R;
      if (v.type === 'mound') { if (v.mound.f <= 0) continue; R = v.mound.radius() * 1.35; }
      else { const h = this.heaps.heaps.get(p.id); if (!h || h.f <= 0) continue; R = h.R * (0.35 + 0.65 * Math.min(1, h.f)) * (h.f > 1 ? Math.pow(h.f, 0.5) : 1) + 0.1; }
      const i0 = Math.max(0, Math.floor((p.x - R - x0) / C)), i1 = Math.min(nx - 1, Math.floor((p.x + R - x0) / C));
      const j0 = Math.max(0, Math.floor((p.z - R - z0) / C)), j1 = Math.min(nz - 1, Math.floor((p.z + R - z0) / C));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) g.cells[j * nx + i].push(v);
    }
  }

  /** Altura del terreno de ropa en (x, z) (para escalar montañas y para la física). */
  heightAt(x, z) {
    let h = 0;
    const g = this.grid;
    let list = this.views.values();
    if (g) {
      const i = Math.floor((x - g.x0) / g.C), j = Math.floor((z - g.z0) / g.C);
      if (i < 0 || j < 0 || i >= g.nx || j >= g.nz) return 0;
      list = g.cells[j * g.nx + i];
    }
    for (const v of list) {
      const p = v.pile;
      const k = v.type === 'mound' ? v.mound.heightAt(x, z) : this.heaps.heightAt(this.heaps.heaps.get(p.id), x, z);
      if (k > h) h = k;
    }
    return h;
  }

  /** Montaña (vista) más alta en (x, z), para normales de la física. */
  moundAt(x, z) {
    let best = null, bh = 0;
    const g = this.grid;
    let list = this.views.values();
    if (g) {
      const i = Math.floor((x - g.x0) / g.C), j = Math.floor((z - g.z0) / g.C);
      if (i < 0 || j < 0 || i >= g.nx || j >= g.nz) return null;
      list = g.cells[j * g.nx + i];
    }
    for (const v of list) {
      if (v.type !== 'mound') continue;
      const k = v.mound.heightAt(x, z);
      if (k > bh) { bh = k; best = v.mound; }
    }
    return best;
  }

  view(id) { return this.views.get(id); }

  /**
   * Se han recogido n prendas del montón p desde `from` ({x, z}): en una montaña se abre un hueco por ese
   * lado, que crece mientras se sigue cavando. Devuelve el punto del hueco (para que salgan de ahí las
   * prendas que vuelan a las manos) o null.
   */
  dig(p, from, n, out = new THREE.Vector3()) {
    const v = this.views.get(p.id);
    if (v?.type !== 'mound') return null;
    const d = v.mound.dig(from.x, from.z, n);
    if (!d) return null;
    const a = Math.random() * Math.PI * 2, rr = Math.random() * d.r * 0.45;
    const x = p.x + d.x + Math.cos(a) * rr, z = p.z + d.z + Math.sin(a) * rr;
    return out.set(x, this.heightAt(x, z) + 0.1, z);
  }

  /** Punto de la superficie de un montón (para efectos). */
  surfacePoint(p, out = new THREE.Vector3(), towards = null) {
    const v = this.views.get(p.id);
    const R = v?.type === 'mound' ? v.mound.radius() : pileRadius(p);
    let a = Math.random() * Math.PI * 2;
    if (towards) a = Math.atan2(towards.z - p.z, towards.x - p.x) + (Math.random() - 0.5) * 1.2;
    const rr = R * (0.45 + Math.random() * 0.45);
    const x = p.x + Math.cos(a) * rr, z = p.z + Math.sin(a) * rr;
    return out.set(x, this.heightAt(x, z) + 0.15, z);
  }

  topPoint(p, out = new THREE.Vector3()) {
    const v = this.views.get(p.id);
    const h = v?.type === 'mound' ? v.mound.peak() : 0.8;
    return out.set(p.x, h, p.z);
  }

  dispose() {
    for (const v of [...this.views.values()]) this._dispose(v);
    this.heaps.dispose();
  }
}
