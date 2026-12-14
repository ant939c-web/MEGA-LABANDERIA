// Cinta transportadora industrial gigante: banda animada, rodillos, tolva de
// entrada (donde caen los regalos), rampa de salida hacia el montón final y
// prendas reales que avanzan, se atascan y se acumulan.
import * as THREE from 'three';
import { M, box, cyl, sign, neonText } from './props.js';
import { GarmentBatch, garmentColor } from '../render/GarmentField.js';
import { buildMixTable, pickFromMix } from '../sim/garments.js';
import { beltPoint } from '../sim/levels.js';
import { rng } from '../render/textures.js';

const PI = Math.PI;
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _bp = { x: 0, z: 0, dx: 0, dz: 0 };

function beltTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#26282c'; g.fillRect(0, 0, 256, 64);
  for (let x = 0; x < 256; x += 16) {
    g.fillStyle = '#34373c'; g.fillRect(x, 0, 7, 64);
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x + 7, 0, 2, 64);
  }
  g.fillStyle = '#f2c200'; g.fillRect(0, 0, 256, 3); g.fillRect(0, 61, 256, 3);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

export class ConveyorModel {
  constructor(ctx, sim, style) {
    this.ctx = ctx; this.sim = sim;
    const geo = this.geo = sim.beltGeo;
    this.root = new THREE.Group(); this.root.name = 'conveyor';
    this.root.userData.dynamic = true;
    ctx.group.add(this.root);
    const Y = geo.height, Wb = geo.width;
    this.tex = beltTexture();
    this.beltMat = new THREE.MeshStandardMaterial({ map: this.tex, roughness: 0.75, metalness: 0.1 });
    const frame = style.accent;
    this.boxes = [];
    this.colliders = [];
    for (const sg of geo.segs) {
      const g = new THREE.Group();
      const ang = Math.atan2(sg.dx, sg.dz);
      g.position.set((sg.a.x + sg.b.x) / 2, 0, (sg.a.z + sg.b.z) / 2);
      g.rotation.y = ang;
      const L = sg.len + Wb * 0.5;
      // banda (UV u a lo largo del recorrido)
      const pg = new THREE.PlaneGeometry(Wb, L, 1, 1);
      const uv = pg.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * L / 3, uv.getX(i));
      const belt = new THREE.Mesh(pg, this.beltMat);
      belt.rotation.x = -PI / 2; belt.position.y = Y; belt.receiveShadow = true;
      g.add(belt);
      // bastidor, faldones y barandillas
      g.add(box(Wb + 0.3, 0.32, L, frame, { y: Y - 0.2 }));
      for (const s of [-1, 1]) {
        g.add(box(0.12, 0.42, L, M.hazard(), { x: s * (Wb / 2 + 0.12), y: Y + 0.12 }));
        g.add(box(0.08, 0.08, L, M.steel(), { x: s * (Wb / 2 + 0.12), y: Y + 0.55 }));
      }
      for (let k = -L / 2 + 0.6; k < L / 2; k += 2.4) {
        for (const s of [-1, 1]) g.add(box(0.14, Y - 0.35, 0.14, M.darkSteel(), { x: s * (Wb / 2 - 0.1), y: (Y - 0.35) / 2, z: k }));
        g.add(box(Wb, 0.08, 0.1, M.darkSteel(), { y: 0.35, z: k }));
        for (const s of [-1, 1]) g.add(box(0.03, 0.42, 0.03, M.steel(), { x: s * (Wb / 2 + 0.12), y: Y + 0.33, z: k }));
      }
      // rodillos visibles bajo la banda
      for (let k = -L / 2 + 0.4; k < L / 2; k += 0.9) g.add(cyl(0.09, 0.09, Wb, M.steel(), { y: Y - 0.12, z: k, rz: PI / 2, seg: 10, cast: false }));
      this.root.add(g);
      const hw = Wb / 2 + 0.3;
      const minX = Math.min(sg.a.x, sg.b.x) - hw, maxX = Math.max(sg.a.x, sg.b.x) + hw;
      const minZ = Math.min(sg.a.z, sg.b.z) - hw, maxZ = Math.max(sg.a.z, sg.b.z) + hw;
      this.colliders.push({ minX, maxX, minZ, maxZ, maxY: Y + 0.6, kind: 'belt' });
      this.boxes.push(new THREE.Box3(new THREE.Vector3(minX - 0.6, 0, minZ - 0.6), new THREE.Vector3(maxX + 0.6, Y + 1.2, maxZ + 0.6)));
    }
    // esquinas (discos de giro)
    for (let i = 1; i < geo.pts.length - 1; i++) {
      const p = geo.pts[i];
      const d = cyl(Wb * 0.62, Wb * 0.62, 0.3, frame, { x: p.x, y: Y - 0.18, z: p.z, seg: 28 }); this.root.add(d);
      const top = new THREE.Mesh(new THREE.CircleGeometry(Wb * 0.55, 28), this.beltMat); top.rotation.x = -PI / 2; top.position.set(p.x, Y + 0.005, p.z); this.root.add(top);
    }
    // tolva de entrada gigante (aquí caen los regalos)
    const a = geo.pts[0], s0 = geo.segs[0];
    const chute = this.chute = new THREE.Group();
    chute.position.set(a.x, 0, a.z);
    chute.rotation.y = Math.atan2(s0.dx, s0.dz);
    const topY = Math.min(ctx.H - 1.2, 7.5);
    this.chuteTop = topY;
    const funnel = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 1.0, 2.6, 24, 1, true), new THREE.MeshStandardMaterial({ color: style.raw.accent, metalness: 0.6, roughness: 0.4, side: THREE.DoubleSide }));
    funnel.position.y = topY - 1.3; funnel.castShadow = true; chute.add(funnel);
    chute.add(cyl(1.0, 1.0, topY - 2.6 - Y - 0.6, M.steel(), { y: Y + 0.6 + (topY - 2.6 - Y - 0.6) / 2, seg: 20, open: true }));
    chute.add(cyl(2.7, 2.7, 0.25, M.darkSteel(), { y: topY, seg: 24, open: true }));
    for (const [x, z] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) chute.add(box(0.18, topY, 0.18, M.darkSteel(), { x, y: topY / 2, z }));
    const sg1 = sign('CINTA INFINITA', { w: 4.6, h: 1.1, bg: '#111', fg: '#ffd23f', sub: 'los regalos caen aquí', glow: 0.7 });
    sg1.position.set(0, topY + 1.0, 0); chute.add(sg1);
    const sg2 = sg1.clone(); sg2.rotation.y = PI; chute.add(sg2);
    this.lampMat = new THREE.MeshBasicMaterial({ color: '#ff9a00', toneMapped: false });
    this.lamps = [];
    for (const s of [-1, 1]) { const l = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 8), this.lampMat); l.position.set(s * 2.3, topY + 0.3, 0); chute.add(l); this.lamps.push(l); }
    this.root.add(chute);
    this.colliders.push({ minX: a.x - 2.3, maxX: a.x + 2.3, minZ: a.z - 2.3, maxZ: a.z + 2.3, maxY: 99, kind: 'chute' });
    // rampa de salida
    const e = geo.pts[geo.pts.length - 1], sl = geo.segs[geo.segs.length - 1];
    const ramp = new THREE.Group();
    ramp.position.set(e.x + sl.dx * 1.3, 0, e.z + sl.dz * 1.3);
    ramp.rotation.y = Math.atan2(sl.dx, sl.dz);
    const rp = box(Wb, 0.12, 2.8, M.steel(), { y: Y * 0.55, z: 0.2 }); rp.rotation.x = 0.36; ramp.add(rp);
    for (const s of [-1, 1]) { const w = box(0.1, 0.4, 2.8, M.hazard(), { x: s * Wb / 2, y: Y * 0.55 + 0.2, z: 0.2 }); w.rotation.x = 0.36; ramp.add(w); }
    this.root.add(ramp);
    // cartel de neón sobre la cinta
    const mid = beltPoint(geo, geo.length * 0.5, {});
    const neon = neonText('CINTA INFINITA', style.raw.glow || '#25f4ee', { w: 7, h: 1.2, intensity: 2.5 });
    neon.position.set(mid.x, Math.min(ctx.H - 1, 4.6), mid.z); neon.rotation.y = Math.atan2(mid.dx, mid.dz) + PI / 2;
    this.root.add(neon);
    // prendas sobre la cinta
    this.batch = new GarmentBatch(1100, { castShadow: false, name: 'belt-garments' });
    this.root.add(this.batch.mesh);
    this.table = buildMixTable(ctx.mix);
    this.vis = new Map(); // item.id → [{id,type,...}]
    this.time = 0;
  }

  _garmentsFor(it, k) {
    let g = this.vis.get(it.id);
    if (!g) { g = []; this.vis.set(it.id, g); }
    const rand = rng(Math.floor(it.seed * 1e6) + g.length * 7);
    while (g.length < k) {
      const type = pickFromMix(this.table, rand());
      const geo = this.batch.geoId(type, rand() < 0.5 ? 0 : 1, 0);
      const iid = this.batch.alloc(geo);
      if (iid < 0) break;
      this.batch.set(iid, null, null, garmentColor(type, 'dirty', rand()));
      const o = { iid, type, ox: (rand() - 0.5) * 1.4, oz: (rand() - 0.5) * 0.45, yaw: rand() * 6.28, tilt: (rand() - 0.5) * 0.6, lift: rand() };
      // cuánto baja la prenda bajo su origen: va apoyada sobre la banda, no metida dentro
      o.low = this.batch.sink(geo, _q.setFromEuler(_e.set(o.tilt, o.yaw, o.tilt * 0.5)), 0.85);
      g.push(o);
    }
    while (g.length > k) this.batch.release(g.pop().iid);
    return g;
  }

  update(dt, sim, near) {
    this.time += dt;
    const items = sim.belt.items;
    const moving = items.length > 0;
    // la banda siempre gira (más rápido con carga)
    this.tex.offset.x -= dt * sim.belt.speed / 3;
    const full = sim.beltCount / sim.beltCap;
    const blink = full > 0.85 ? (Math.sin(this.time * 10) > 0 ? 3 : 0.2) : moving ? 1.6 : 0.5;
    this.lampMat.color.set(full > 0.85 ? '#ff2020' : '#ff9a00').multiplyScalar(blink);
    // prendas: cuántas por bulto según su tamaño (log), apiladas si la cinta va llena
    const Y = this.geo.height;
    const seen = new Set();
    const overload = Math.min(1, Math.max(0, (full - 0.5) * 2));
    let queued = 0;
    for (const it of items) {
      seen.add(it.id);
      const k = Math.min(10, Math.max(1, Math.round(Math.log2(it.n + 1) * 0.9 + overload * 3)));
      const g = this._garmentsFor(it, k);
      let x, z, y0, dirA;
      if (it.s >= 0) {
        beltPoint(this.geo, it.s, _bp);
        x = _bp.x; z = _bp.z; y0 = Y + 0.05; dirA = Math.atan2(_bp.dx, _bp.dz);
      } else {
        // en la tolva, esperando turno: se apilan en la columna
        queued++;
        const a = this.geo.pts[0];
        x = a.x; z = a.z; y0 = Y + 0.3 + Math.min(this.chuteTop - Y - 1, -it.s * 0.35); dirA = 0;
      }
      const cs = Math.cos(dirA), sn = Math.sin(dirA);
      for (let j = 0; j < g.length; j++) {
        const o = g[j];
        const lx = o.oz, lz = o.ox * 0.35;
        const wx = x + lx * cs + lz * sn, wz = z - lx * sn + lz * cs;
        _e.set(o.tilt, o.yaw + dirA, o.tilt * 0.5);
        _q.setFromEuler(_e);
        _s.setScalar(0.85);
        _p.set(wx, y0 + o.low + j * 0.04 + o.lift * 0.06 * (1 + overload * 4), wz);
        _m.compose(_p, _q, _s);
        this.batch.mesh.setMatrixAt(o.iid, _m);
      }
    }
    for (const [id, g] of this.vis) if (!seen.has(id)) { for (const o of g) this.batch.release(o.iid); this.vis.delete(id); }
    this.queued = queued;
    this.overflowing = full > 0.92;
    void near;
  }

  /** Punto de la tolva (para efectos de caída). */
  chuteWorld(out = new THREE.Vector3()) { const a = this.geo.pts[0]; return out.set(a.x, this.chuteTop + 0.5, a.z); }

  dispose() { this.batch.dispose(); this.tex.dispose(); this.beltMat.dispose(); }
}
