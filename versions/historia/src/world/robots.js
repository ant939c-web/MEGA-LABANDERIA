// Robots trabajadores (visual) + navegación por rejilla A*.
import * as THREE from 'three';
import { M, box, cyl, sphere } from './props.js';
import { StatusBoard, fmtShort } from './StatusBoard.js';
import { garmentColor } from '../render/GarmentField.js';

const PI = Math.PI;

// ------------------------------------------------------------------ A*
export class NavGrid {
  constructor(W, D, cell = 0.5) {
    this.W = W; this.D = D; this.cell = cell;
    this.nx = Math.ceil(W / cell); this.nz = Math.ceil(D / cell);
    this.blocked = new Uint8Array(this.nx * this.nz);
    this.dyn = new Uint8Array(this.nx * this.nz); // montañas demasiado altas (se recalcula)
    this.cache = new Map();
  }
  /**
   * Marca como no transitable lo que supera `thr` de altura (montañas grandes).
   * Sólo se miran las celdas dentro de `regions` ({x, z, r}): el resto es suelo.
   */
  refreshDynamic(heightAt, thr, keep = [], regions = null) {
    const { nx, nz, dyn } = this;
    dyn.fill(0);
    const scan = (i0, i1, j0, j1, fn, g = null) => {
      const rin2 = g && g.rin > 0 ? g.rin * g.rin : -1, rout2 = g ? g.r * g.r : Infinity;
      for (let j = Math.max(0, j0); j <= Math.min(nz - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(nx - 1, i1); i++) {
        const k = j * nx + i; if (dyn[k]) continue;
        const p = this.toWorld(i, j);
        if (g) {
          const d2 = (p.x - g.x) * (p.x - g.x) + (p.z - g.z) * (p.z - g.z);
          if (d2 > rout2) continue;                 // fuera de la montaña
          if (d2 < rin2) { dyn[k] = 1; continue; }  // seguro que es alta: sin calcular
        }
        if (fn(p.x, p.z) > thr) dyn[k] = 1;
      }
    };
    // cada región puede traer su propia función de altura (la de su montaña) y un radio
    // interior que seguro supera el umbral: sólo se calcula el anillo del borde
    if (regions) for (const g of regions) { const [a, b] = this.toCell(g.x - g.r, g.z - g.r), [c, d] = this.toCell(g.x + g.r, g.z + g.r); scan(a, c, b, d, g.h || heightAt, g); }
    else scan(0, nx - 1, 0, nz - 1, heightAt);
    for (const k of keep) {
      const [ci, cj] = this.toCell(k.x, k.z); const rc = Math.ceil(k.r / this.cell);
      for (let j = cj - rc; j <= cj + rc; j++) for (let i = ci - rc; i <= ci + rc; i++) if (this.inside(i, j)) dyn[j * nx + i] = 0;
    }
    this.cache.clear();
  }
  toCell(x, z) { return [Math.floor((x + this.W / 2) / this.cell), Math.floor((z + this.D / 2) / this.cell)]; }
  toWorld(i, j) { return { x: -this.W / 2 + (i + 0.5) * this.cell, z: -this.D / 2 + (j + 0.5) * this.cell }; }
  inside(i, j) { return i >= 0 && j >= 0 && i < this.nx && j < this.nz; }
  isBlocked(i, j) { if (!this.inside(i, j)) return true; const k = j * this.nx + i; return this.blocked[k] === 1 || this.dyn[k] === 1; }
  blockRect(minX, minZ, maxX, maxZ, inflate = 0.55) {
    const [i0, j0] = this.toCell(minX - inflate, minZ - inflate);
    const [i1, j1] = this.toCell(maxX + inflate, maxZ + inflate);
    for (let j = Math.max(0, j0); j <= Math.min(this.nz - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(this.nx - 1, i1); i++) this.blocked[j * this.nx + i] = 1;
  }
  unblockCircle(x, z, r) {
    const [ci, cj] = this.toCell(x, z); const rc = Math.ceil(r / this.cell);
    for (let j = cj - rc; j <= cj + rc; j++) for (let i = ci - rc; i <= ci + rc; i++) if (this.inside(i, j) && Math.hypot(i - ci, j - cj) <= rc) this.blocked[j * this.nx + i] = 0;
  }
  nearestFree(i, j) {
    if (!this.isBlocked(i, j)) return [i, j];
    for (let r = 1; r < 20; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
      if (!this.isBlocked(i + di, j + dj)) return [i + di, j + dj];
    }
    return [i, j];
  }
  lineFree(a, b) {
    const d = Math.hypot(b.x - a.x, b.z - a.z); const n = Math.ceil(d / (this.cell * 0.5));
    for (let k = 1; k < n; k++) {
      const t = k / n; const [i, j] = this.toCell(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
      if (this.isBlocked(i, j)) return false;
    }
    return true;
  }
  path(from, to) {
    const key = `${Math.round(from.x * 2)},${Math.round(from.z * 2)}>${Math.round(to.x * 2)},${Math.round(to.z * 2)}`;
    if (this.cache.has(key)) return this.cache.get(key).map((p) => ({ ...p }));
    const [ti, tj] = this.toCell(to.x, to.z);
    const goalBlocked = this.isBlocked(ti, tj);
    if (!goalBlocked && this.lineFree(from, to)) return [{ x: to.x, z: to.z }];
    const [si, sj] = this.nearestFree(...this.toCell(from.x, from.z));
    const [gi, gj] = this.nearestFree(ti, tj);
    const N = this.nx * this.nz;
    const g = new Float32Array(N).fill(Infinity); const came = new Int32Array(N).fill(-1); const closed = new Uint8Array(N);
    const start = sj * this.nx + si, goal = gj * this.nx + gi;
    g[start] = 0;
    const open = [[Math.hypot(gi - si, gj - sj), start]];
    const push = (f, id) => { open.push([f, id]); let c = open.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (open[p][0] <= open[c][0]) break; [open[p], open[c]] = [open[c], open[p]]; c = p; } };
    const pop = () => { const top = open[0]; const last = open.pop(); if (open.length) { open[0] = last; let c = 0; for (;;) { const l = c * 2 + 1, r = l + 1; let m = c; if (l < open.length && open[l][0] < open[m][0]) m = l; if (r < open.length && open[r][0] < open[m][0]) m = r; if (m === c) break; [open[m], open[c]] = [open[c], open[m]]; c = m; } } return top; };
    let found = false, iter = 0, best = start, bestH = Infinity;
    while (open.length && iter++ < 40000) {
      const [, id] = pop();
      if (closed[id]) continue; closed[id] = 1;
      if (id === goal) { found = true; break; }
      const hh = Math.hypot(gi - id % this.nx, gj - ((id / this.nx) | 0));
      if (hh < bestH) { bestH = hh; best = id; }
      const i = id % this.nx, j = (id / this.nx) | 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ni = i + di, nj = j + dj;
        if (this.isBlocked(ni, nj)) continue;
        if (di && dj && (this.isBlocked(i + di, j) || this.isBlocked(i, j + dj))) continue;
        const nid = nj * this.nx + ni; if (closed[nid]) continue;
        const ng = g[id] + (di && dj ? 1.4142 : 1);
        if (ng < g[nid]) { g[nid] = ng; came[nid] = id; push(ng + Math.hypot(gi - ni, gj - nj), nid); }
      }
    }
    let pts = [];
    // sin camino (rodeado de montañas): llega lo más cerca posible, nunca atraviesa
    const end = found ? goal : best;
    { let c = end; while (c !== -1 && c !== start) { pts.push(this.toWorld(c % this.nx, (c / this.nx) | 0)); c = came[c]; } pts.reverse(); }
    // si el destino quedó dentro de una montaña, el robot se para al pie
    if (found) pts.push(goalBlocked ? this.toWorld(gi, gj) : { x: to.x, z: to.z });
    else if (!pts.length) pts.push(this.toWorld(si, sj));
    // suavizado por línea de visión
    const smooth = []; let cur = from;
    let k = 0;
    while (k < pts.length) {
      let far = k;
      for (let m = pts.length - 1; m > k; m--) if (this.lineFree(cur, pts[m])) { far = m; break; }
      smooth.push(pts[far]); cur = pts[far]; k = far + 1;
    }
    if (this.cache.size > 3000) this.cache.clear();
    this.cache.set(key, smooth);
    return smooth.map((p) => ({ ...p }));
  }
}

// ------------------------------------------------------------- visual robot
function faceTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 160;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return { c, ctx: c.getContext('2d'), t };
}

export class RobotView {
  constructor(ctx, r) {
    this.ctx = ctx; this.id = r.id;
    this.root = new THREE.Group();
    const temp = r.temp;
    const bodyCol = temp ? '#ff5c8a' : '#f2f4f7';
    const bodyMat = new THREE.MeshStandardMaterial({ color: bodyCol, metalness: 0.3, roughness: 0.35 });
    const dark = M.color('#2a2f38', 0.4, 0.6);
    this.body = new THREE.Group(); this.root.add(this.body);
    // base con ruedas
    this.body.add(cyl(0.5, 0.55, 0.35, dark, { y: 0.32, seg: 24 }));
    this.wheels = [];
    for (const s of [-1, 1]) { const w = cyl(0.2, 0.2, 0.12, M.rubber(), { x: s * 0.52, y: 0.2, rz: PI / 2, seg: 16 }); this.root.add(w); this.wheels.push(w); }
    // torso
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 0.55, 6, 20), bodyMat); torso.position.y = 1.05; torso.castShadow = true; this.body.add(torso);
    this.body.add(cyl(0.44, 0.44, 0.08, M.color('#4fc3ff', 0.3, 0.2), { y: 0.95, seg: 24 }));
    // cabeza con pantalla
    this.head = new THREE.Group(); this.head.position.y = 1.78; this.body.add(this.head);
    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.34, 24, 16), bodyMat); headMesh.scale.set(1.15, 0.9, 1); headMesh.castShadow = true; this.head.add(headMesh);
    this.face = faceTexture();
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.31), new THREE.MeshBasicMaterial({ map: this.face.t, toneMapped: false }));
    screen.position.set(0, 0, 0.33); this.head.add(screen);
    const ant = cyl(0.015, 0.015, 0.3, dark, { y: 0.4 }); this.head.add(ant);
    this.antTip = sphere(0.05, new THREE.MeshBasicMaterial({ color: temp ? '#ffd23f' : '#4fc3ff', toneMapped: false }), { y: 0.57 }); this.head.add(this.antTip);
    // brazos
    this.arms = [];
    for (const s of [-1, 1]) {
      const sh = new THREE.Group(); sh.position.set(s * 0.5, 1.35, 0);
      sh.add(sphere(0.11, dark));
      const up = cyl(0.06, 0.06, 0.5, bodyMat, { y: -0.25 }); sh.add(up);
      const el = new THREE.Group(); el.position.y = -0.5; sh.add(el);
      el.add(cyl(0.05, 0.05, 0.45, dark, { y: -0.22 }));
      const hand = sphere(0.08, dark, { y: -0.48 }); el.add(hand);
      sh.userData.elbow = el;
      this.body.add(sh); this.arms.push(sh);
    }
    // cesta de carga delante
    this.basket = new THREE.Group(); this.basket.position.set(0, 0.95, 0.55); this.body.add(this.basket);
    this.basket.add(box(0.7, 0.05, 0.5, dark, { cast: false }));
    this.carryMeshes = [];
    const g = new THREE.BoxGeometry(0.22, 0.1, 0.18);
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ roughness: 0.9 }));
      m.position.set(-0.2 + (i % 3) * 0.2, 0.08 + Math.floor(i / 3) * 0.1, (i % 2) * 0.1 - 0.05);
      m.rotation.y = i; m.visible = false; this.basket.add(m); this.carryMeshes.push(m);
    }
    // placa con nombre
    this.tag = new StatusBoard({ y: 2.75, width: 1.9, height: 0.62 });
    this.root.add(this.tag.sprite);
    this.root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    ctx.group.add(this.root);
    this.t = Math.random() * 10;
    this.blink = 0;
    this.lastFace = '';
    this.prev = new THREE.Vector3(r.x, 0, r.z);
    this.root.position.set(r.x, 0, r.z);
    this.spawnT = 0;
  }

  drawFace(mood) {
    if (mood === this.lastFace) return;
    this.lastFace = mood;
    const { ctx: c, t } = this.face;
    c.fillStyle = '#0a1220'; c.fillRect(0, 0, 256, 160);
    c.fillStyle = mood === 'work' ? '#ffd23f' : mood === 'happy' ? '#5cff8a' : '#4fc3ff';
    c.shadowColor = c.fillStyle; c.shadowBlur = 18;
    if (mood === 'blink') { c.fillRect(50, 75, 50, 10); c.fillRect(156, 75, 50, 10); }
    else if (mood === 'happy') {
      c.lineWidth = 12; c.strokeStyle = c.fillStyle;
      c.beginPath(); c.arc(75, 90, 26, PI, 2 * PI); c.stroke(); c.beginPath(); c.arc(181, 90, 26, PI, 2 * PI); c.stroke();
    } else { c.beginPath(); c.ellipse(75, 75, 24, mood === 'work' ? 18 : 30, 0, 0, PI * 2); c.fill(); c.beginPath(); c.ellipse(181, 75, 24, mood === 'work' ? 18 : 30, 0, 0, PI * 2); c.fill(); }
    c.fillRect(98, 125, 60, 8);
    t.needsUpdate = true;
  }

  update(dt, r, heightAt) {
    this.t += dt;
    this.spawnT = Math.min(1, this.spawnT + dt * 2);
    const s = 0.2 + 0.8 * (1 - Math.pow(1 - this.spawnT, 3));
    this.root.scale.setScalar(s);
    const y = heightAt ? heightAt(r.x, r.z) * 0.92 : 0; // sobre la ropa (un poco hundido en la tela), nunca enterrado
    this.root.position.set(r.x, y, r.z);
    // girar suavemente hacia la dirección de movimiento
    let dy = r.yaw - this.root.rotation.y;
    while (dy > PI) dy -= 2 * PI; while (dy < -PI) dy += 2 * PI;
    this.root.rotation.y += dy * Math.min(1, dt * 8);
    const moved = this.prev.distanceTo(this.root.position);
    this.prev.copy(this.root.position);
    for (const w of this.wheels) w.rotation.x += moved / 0.2;
    const moving = r.state === 'move';
    const working = r.state === 'act';
    this.body.position.y = moving ? Math.abs(Math.sin(this.t * 10)) * 0.04 : 0;
    this.body.rotation.x = moving ? 0.08 : 0;
    this.head.rotation.y = Math.sin(this.t * 0.7) * 0.3;
    this.antTip.scale.setScalar(1 + Math.sin(this.t * 8) * 0.25);
    this.arms.forEach((a, i) => {
      const sgn = i ? 1 : -1;
      if (working) { a.rotation.x = -1.2 + Math.sin(this.t * 9 + i * PI) * 0.5; a.userData.elbow.rotation.x = -0.6; }
      else if (r.holder.count > 0) { a.rotation.x = -1.0; a.userData.elbow.rotation.x = -0.8; a.rotation.z = sgn * -0.2; }
      else { a.rotation.x = moving ? Math.sin(this.t * 8 + i * PI) * 0.4 : 0; a.userData.elbow.rotation.x = -0.2; a.rotation.z = 0; }
    });
    // cesta con prendas
    const n = r.holder.count > 0 ? Math.max(1, Math.min(6, Math.ceil(r.holder.count / r.holder.cap * 6))) : 0;
    this.carryMeshes.forEach((m, i) => {
      m.visible = i < n;
      if (m.visible && m.userData.kind !== 'dirty') { m.userData.kind = 'dirty'; garmentColor(i % 11, 'dirty', i * 0.17, m.material.color); }
    });
    this.blink -= dt;
    let mood = working ? 'work' : r.holder.count ? 'happy' : 'idle';
    if (this.blink < 0) { mood = 'blink'; if (this.blink < -0.12) this.blink = 2 + Math.random() * 3; }
    this.drawFace(mood);
    const left = r.temp ? Math.max(0, Math.ceil(r.expireAt - this.ctx.sim.now)) : null;
    this.tag.draw(r.name, left != null ? `${r.task} · ${left}s` : r.task, null, r.temp ? '#ff5c8a' : '#4fc3ff', '🤖');
  }

  dispose() {
    this.ctx.group.remove(this.root);
    this.tag.dispose();
    this.face.t.dispose();
  }
}
