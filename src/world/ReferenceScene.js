// ESCENA DE REFERENCIA · Dirección artística "3D animado realista".
//
// Plató independiente que reúne todos los elementos del juego con el estilo
// definitivo, para validar el aspecto antes de aplicarlo a los 10 niveles:
//   - iluminación cinematográfica (luz clave cálida, contraluz frío, relleno,
//     sombras suaves, IBL para reflejos, gradación de color común)
//   - lavadoras industriales (una lavando, otra cargando) con pantalla digital,
//     luces animadas, cristal con reflejos, agua y espuma
//   - montaña de ropa real con prendas cayendo y rebotando (física)
//   - cinta transportadora en marcha, carro industrial y vehículo de carga
//   - trabajadores con uniforme, chaleco, guantes, botas y casco, animados
//   - muestrario de las 11 prendas (limpias y sucias) y carta de color
// Cámara cinematográfica con planos encadenados (o libre, arrastrando).
import * as THREE from 'three';
import * as T from '../render/textures.js';
import { cloneSet } from '../render/textures.js';
import { M, box, cyl, sign, neonText, pipeRun, applyShine, setEnvMap } from './props.js';
import { WasherModel, makeStyle } from './machines.js';
import { ConveyorModel } from './Conveyor.js';
import { buildTier } from './Carrier.js';
import { Worker } from './Worker.js';
import { MoundPile, MiniPiles, ClothPhysics, garmentMaterial, garmentColor } from '../render/GarmentField.js';
import { garmentLibrary } from '../render/GarmentGeometry.js';
import { GARMENT_TYPES } from '../sim/garments.js';
import { beltGeometry, getLevel } from '../sim/levels.js';

const PI = Math.PI;
const ease = (t) => t * t * (3 - 2 * t);

// Paleta oficial (también documentada en docs/DIRECCION_ARTISTICA.md)
export const ART_PALETTE = [
  ['Uniforme', '#2a4472'], ['Pantalón', '#1d2e4f'], ['Chaleco A.V.', '#d4ef1c'], ['Ribete', '#ff7a1a'],
  ['Acento marca', '#1d74d8'], ['Cian TikTok', '#25f4ee'], ['Rosa TikTok', '#ff3b6b'], ['Oro', '#ffd23f'],
  ['Acero', '#cfd5dc'], ['Pintura máquina', '#e4e4e4'], ['Agua', '#3fa4ff'], ['Espuma', '#f4fbff'],
  ['Luz clave', '#ffe0b8'], ['Contraluz', '#8fb8ff'], ['Sombra (split)', '#2b3f66'], ['Luz (split)', '#ffd9a8'],
];

const SHOTS = [
  { name: 'Plano general · iluminación cinematográfica', dur: 9, from: [[-15, 7.5, 15], [-3, 1.5, -3]], to: [[12, 6.5, 15], [0, 1.5, -4]] },
  { name: 'Lavadoras industriales · metal, cristal y agua', dur: 8, from: [[0.5, 2.6, -3.2], [4.5, 2.2, -10]], to: [[9.5, 3.2, -3.5], [5.5, 2.4, -10]] },
  { name: 'Montaña de ropa · caída y rebote de prendas', dur: 8, from: [[-3.5, 2.4, 2.5], [-10, 2.2, -5]], to: [[-15.5, 3.4, 3.5], [-10, 2, -5]] },
  { name: 'Trabajador · uniforme, chaleco, guantes y botas', dur: 9, follow: 'carrier' },
  { name: 'Muestrario de prendas · limpias y sucias', dur: 8, from: [[-8.5, 3.1, 10], [-6.5, 0.9, 6.9]], to: [[4.5, 3.1, 10], [2.5, 0.9, 6.9]] },
  { name: 'Cinta infinita y transporte', dur: 8, from: [[6, 3.2, 10], [14, 1.2, 2]], to: [[3, 4.5, 2], [10, 1.2, 4]] },
  { name: 'Carta de color y saludo', dur: 7, from: [[-9, 2.4, 9], [-17.5, 3.2, 3]], to: [[-11, 2.0, 7.5], [-14.5, 1.6, 6.5]] },
];

export class ReferenceScene {
  constructor({ renderer, fx, quality, onExit }) {
    this.r = renderer; this.fx = fx; this.q = quality; this.onExit = onExit;
    this.group = new THREE.Group(); this.group.name = 'reference-scene';
    this.time = 0; this.shot = 0; this.shotT = 0; this.auto = true;
    this.orbit = null; // cámara libre {yaw, pitch, dist, target}
    this.level = getLevel(0);
    this._atmosphere();
    this._stage();
    this._lights();
    this._content();
    this.r.scene.add(this.group);
    this._overlay();
  }

  // ------------------------------------------------------------ ambiente
  _atmosphere() {
    const s = this.r.scene;
    s.background = new THREE.Color('#1a1f2b');
    s.fog = new THREE.Fog('#1a1f2b', 40, 90);
    s.environmentIntensity = 0.42;
    setEnvMap(this.r.envMap);
    this.r.renderer.toneMappingExposure = 0.98;
    this.r.setBloom(0.3, 0.96);
    this.r.setGrade({ sat: 1.14, contrast: 1.06, vignette: 0.3, split: 0.07 });
  }

  _stage() {
    const g = this.group;
    const W = 36, D = 26, H = 9;
    this.H = H;
    // suelo de hormigón pulido con reflejos suaves
    const conc = cloneSet(T.concrete('#8c8c88', 3), 6, 4.5);
    const floorMat = applyShine(new THREE.MeshPhysicalMaterial({ map: conc.map, normalMap: conc.normalMap, normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.55, clearcoat: 0.45, clearcoatRoughness: 0.35 }), 0.6);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), floorMat);
    floor.rotation.x = -PI / 2; floor.receiveShadow = true; g.add(floor);
    // pasillo de seguridad pintado
    const yellow = M.color('#f2c200', 0.5);
    for (const [x, z, w, d] of [[0, 4.6, 30, 0.12], [0, -0.6, 30, 0.12], [-13.2, 2, 0.12, 5.2]]) g.add(box(w, 0.01, d, yellow, { x, y: 0.006, z, cast: false }));
    g.add(box(4, 0.012, 2.6, M.hazard(), { x: 5.3, y: 0.007, z: -6.6, cast: false }));
    // paredes: zócalo pintado + chapa industrial + ladrillo al fondo
    const bricks = cloneSet(T.brick('#8e3b2a', '#b8ab98', 4), 9, 2.4);
    const brickMat = new THREE.MeshStandardMaterial({ map: bricks.map, normalMap: bricks.normalMap, roughness: 0.85 });
    const back = new THREE.Mesh(new THREE.PlaneGeometry(W, H), brickMat); back.position.set(0, H / 2, -D / 2); back.receiveShadow = true; g.add(back);
    const pm = cloneSet(T.paintedMetal('#b9c2cc', 7, 0.25), 6, 2);
    const metalWall = new THREE.MeshStandardMaterial({ map: pm.map, normalMap: pm.normalMap, roughness: 0.55, metalness: 0.35 });
    const left = new THREE.Mesh(new THREE.PlaneGeometry(D, H), metalWall); left.rotation.y = PI / 2; left.position.set(-W / 2, H / 2, 0); left.receiveShadow = true; g.add(left);
    const right = new THREE.Mesh(new THREE.PlaneGeometry(D, H), metalWall); right.rotation.y = -PI / 2; right.position.set(W / 2, H / 2, 0); right.receiveShadow = true; g.add(right);
    const skirt = M.color('#26324a', 0.6, 0.2);
    g.add(box(W, 1.2, 0.1, skirt, { y: 0.6, z: -D / 2 + 0.05 }));
    g.add(box(0.1, 1.2, D, skirt, { x: -W / 2 + 0.05, y: 0.6 }));
    g.add(box(0.1, 1.2, D, skirt, { x: W / 2 - 0.05, y: 0.6 }));
    g.add(box(W, 0.1, 0.12, M.color('#1d74d8', 0.4), { y: 1.25, z: -D / 2 + 0.08 }));
    // ventanales luminosos (fuente de luz motivada + bloom)
    const winMat = M.emissive('#fff2dc', 1.5);
    for (let i = 0; i < 4; i++) {
      const z = -9 + i * 5.5;
      g.add(box(0.05, 2.6, 3.6, winMat, { x: -W / 2 + 0.06, y: 5.4, z, cast: false }));
      for (const dz of [-0.9, 0, 0.9]) g.add(box(0.08, 2.7, 0.08, M.darkSteel(), { x: -W / 2 + 0.1, y: 5.4, z: z + dz * 2, cast: false }));
      g.add(box(0.08, 0.08, 3.7, M.darkSteel(), { x: -W / 2 + 0.1, y: 5.4, z, cast: false }));
    }
    // techo con cerchas y claraboyas
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), M.color('#2a2f3a', 0.8)); ceil.rotation.x = PI / 2; ceil.position.y = H; g.add(ceil);
    for (let x = -15; x <= 15; x += 6) {
      g.add(box(0.25, 0.5, D, M.color('#3a4252', 0.5, 0.6), { x, y: H - 0.3, cast: false }));
    }
    for (let z = -10; z <= 10; z += 5) g.add(box(W, 0.2, 0.2, M.color('#3a4252', 0.5, 0.6), { y: H - 0.6, z, cast: false }));
    // tuberías industriales por el techo y las paredes
    g.add(pipeRun([[-17.6, 0.5, -12.6], [-17.6, 7.6, -12.6], [17.6, 7.6, -12.6]], 0.16, M.copper()));
    g.add(pipeRun([[17.4, 0.5, -11.8], [17.4, 8.0, -11.8], [-17.4, 8.0, -11.8]], 0.1, M.steel()));
    // lámparas colgantes (emisivas) — sus luces van en _lights
    this.lampPos = [[-9, 7.4, -4], [5.5, 7.4, 1.5], [-2, 7.4, 6], [12, 7.4, 6]];
    for (const [x, y, z] of this.lampPos) {
      g.add(cyl(0.015, 0.015, H - y, M.black(), { x, y: (H + y) / 2, z, cast: false }));
      g.add(cyl(0.15, 0.55, 0.4, M.color('#2b313c', 0.4, 0.7), { x, y: y + 0.1, z, open: true, cast: false }));
      g.add(cyl(0.42, 0.42, 0.04, M.emissive('#ffd9a0', 2.2), { x, y: y - 0.08, z, cast: false }));
    }
    // carteles
    const title = neonText('MEGA LAVANDERÍA 3D', '#25f4ee', { w: 13, h: 1.6, intensity: 2.6 });
    title.position.set(-2, 7.0, -12.9); g.add(title);
    const sub = sign('ESCENA DE REFERENCIA · DIRECCIÓN ARTÍSTICA', { w: 9, h: 0.7, bg: '#141a26', fg: '#ffd23f' });
    sub.position.set(-2, 5.75, -12.92); g.add(sub);
    // carta de color en la pared izquierda
    const palTex = paletteTexture();
    const pal = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 3.6), new THREE.MeshStandardMaterial({ color: '#000000', emissive: '#ffffff', emissiveMap: palTex, emissiveIntensity: 0.85, roughness: 0.4 }));
    pal.rotation.y = PI / 2; pal.position.set(-W / 2 + 0.08, 3.2, 4.5); g.add(pal);
    g.add(box(0.12, 3.8, 6.6, M.color('#1b2130', 0.5, 0.3), { x: -W / 2 + 0.03, y: 3.2, z: 4.5, cast: false }));
    // estantería con detergentes al fondo (profundidad y detalle)
    for (let i = 0; i < 3; i++) {
      const x = -4.5 + i * 2.6;
      g.add(box(2.4, 0.06, 0.7, M.darkSteel(), { x, y: 1.0, z: -12.4 }));
      g.add(box(2.4, 0.06, 0.7, M.darkSteel(), { x, y: 2.0, z: -12.4 }));
      for (let j = 0; j < 5; j++) {
        const col = ['#1d74d8', '#ff3b6b', '#2fbf71', '#ffd23f', '#ffffff'][(i + j) % 5];
        g.add(box(0.32, 0.5, 0.3, M.color(col, 0.35), { x: x - 0.9 + j * 0.45, y: 1.28, z: -12.4 }));
        g.add(cyl(0.12, 0.14, 0.45, M.color(['#25f4ee', '#f08a5d', '#8a5bc2'][(i + j) % 3], 0.3), { x: x - 0.9 + j * 0.45, y: 2.26, z: -12.4 }));
      }
    }
    for (const x of [-6, 2.6]) g.add(box(0.08, 2.3, 0.7, M.darkSteel(), { x, y: 1.15, z: -12.4 }));
  }

  _lights() {
    const g = this.group;
    g.add(new THREE.HemisphereLight('#fff1dc', '#3a3530', 0.4));
    g.add(new THREE.AmbientLight('#ffd9b0', 0.08));
    // luz clave cálida (entra por los ventanales, desde la izquierda/arriba)
    const key = new THREE.DirectionalLight('#ffe0b8', 1.25);
    key.position.set(-16, 17, 9);
    key.castShadow = this.q.shadows;
    Object.assign(key.shadow.camera, { left: -22, right: 22, top: 18, bottom: -18, near: 1, far: 70 });
    key.shadow.mapSize.set(this.q.shadowMap, this.q.shadowMap);
    key.shadow.bias = -0.0004; key.shadow.normalBias = 0.035; key.shadow.radius = this.q.shadowRadius || 3;
    g.add(key, key.target);
    // contraluz frío: separa siluetas del fondo
    const rim = new THREE.DirectionalLight('#8fb8ff', 0.65);
    rim.position.set(12, 7, -15); g.add(rim);
    // relleno cálido de las lámparas
    for (const [x, y, z] of this.lampPos) {
      const l = new THREE.PointLight('#ffcf8f', 14, 18, 2);
      l.position.set(x, y - 0.4, z); g.add(l);
    }
    // acento cian sobre las máquinas (marca)
    const acc = new THREE.SpotLight('#5fd6ff', 18, 16, 0.45, 0.7, 2);
    acc.position.set(6, 7.5, -3); acc.target.position.set(5.5, 1.5, -10); g.add(acc, acc.target);
  }

  // ------------------------------------------------------------ contenido
  _content() {
    const g = this.group;
    const mix = this.level.mix;
    this.minis = new MiniPiles(2500);
    g.add(this.minis.mesh);
    // simulación mínima (sólo lo que leen los modelos)
    const beltGeo = beltGeometry({ path: [[15, 9], [15, -2], [11.2, -2]] });
    this.fsim = {
      now: 0, boosts: { washMul: 1 }, washerCap: 1200,
      beltGeo, belt: { items: [], speed: 1.6 }, beltCount: 0, beltCap: 20000,
      carrier: { tier: 0, x: 0, z: 0, yaw: 0, holder: { count: 0, cap: 1 } }, carrierCap: 1,
    };
    const style = this.style = makeStyle({ machine: { body: '#dfe3e8', panel: '#2b3442', accent: '#1d74d8', trim: 'steel', glow: '#4fc3ff' } });
    const mctx = { group: g, sim: this.fsim, minis: this.minis, mix, H: this.H, fx: this.fx, waterColor: '#3fa4ff', level: this.level };
    // lavadoras: una lavando y otra con ciclo completo (carga → lavado → lista)
    this.wA = { x: 3, z: -10, rot: 0, active: true, state: 'running', load: 1100, t: 6, cycle: 45, fillT: 0, foamStart: 0, foamUntil: 0 };
    this.wB = { x: 7.8, z: -10, rot: 0, active: true, state: 'filling', load: 200, t: 0, cycle: 30, fillT: 6, foamStart: 0, foamUntil: 0 };
    this.washers = [new WasherModel(mctx, this.wA, style, 0), new WasherModel(mctx, this.wB, style, 1)];
    // cinta
    this.conveyor = new ConveyorModel(mctx, this.fsim, style);
    this.nextItem = 0; this.itemId = 1;
    // montaña de ropa (con núcleo, lóbulos y prendas de superficie)
    this.mound = new MoundPile({ x: -10, z: -5, r: 5.2, mix, maxInstances: this.q.mound, castShadow: true, kind: 'dirty', seed: 7, baseCount: 150000, heightScale: 0.72, maxH: this.H - 1 });
    this.mound.setCount(150000);
    this.mound.f = this.mound.targetF;
    g.add(this.mound.group);
    this.physics = new ClothPhysics({
      maxBodies: 260, maxLoose: 400,
      bounds: { minX: -17.5, maxX: 17.5, minZ: -12.5, maxZ: 12.5, maxY: this.H - 0.3 },
      heightAt: (x, z) => this.mound.heightAt(x, z),
    });
    g.add(this.physics.mesh);
    this.rainT = 0;
    // transporte: carro industrial con ropa y vehículo de carga
    this.carts = [];
    for (const [tier, x, z, yaw, fill] of [[2, -2.8, 0.8, 0.5, 0.8], [4, 9.5, 5, -0.7, 0.6]]) {
      const m = buildTier(tier, style);
      m.root.position.set(x, 0, z); m.root.rotation.y = yaw;
      g.add(m.root);
      const b = m.bed;
      const disp = this.minis.create({ slots: m.slots, layout: 'heap', w: b.w, d: b.d, h: b.h, mix, kind: 'dirty', seed: 1100 + tier, full: 100 });
      m.root.updateMatrixWorld(true);
      const mm = new THREE.Matrix4().multiplyMatrices(m.root.matrixWorld, new THREE.Matrix4().makeTranslation(0, b.y, b.z || 0));
      disp.setTransform(mm); disp.set(Math.round(fill * 100));
      this.carts.push({ m, disp });
    }
    // trabajadores
    this.workers = [];
    const wk1 = new Worker(); wk1.setMode('carry'); g.add(wk1.root); this.workers.push({ w: wk1, path: 'loop' });
    const wk2 = new Worker(); wk2.setMode('push'); g.add(wk2.root);
    wk2.root.position.set(-2.8 - Math.sin(0.5) * 1.75, 0, 0.8 - Math.cos(0.5) * 1.75); wk2.root.rotation.y = 0.5;
    this.workers.push({ w: wk2, path: 'static' });
    const wk3 = new Worker(); wk3.setMode('wave'); g.add(wk3.root); wk3.root.position.set(-13.2, 0, 7); wk3.root.rotation.y = 0.9;
    this.workers.push({ w: wk3, path: 'static' });
    const wk4 = new Worker(); wk4.setMode('idle'); g.add(wk4.root); wk4.root.position.set(1, 0, -6.3); wk4.root.rotation.y = 0.4;
    this.workers.push({ w: wk4, path: 'static' });
    this.carrierWorker = wk1;
    // muestrario de prendas: fila limpia (delante) y fila sucia (detrás)
    this._lineup(g);
  }

  _lineup(g) {
    const lib = garmentLibrary();
    const n = GARMENT_TYPES.length;
    const x0 = -8, dx = 1.25, z0 = 7;
    g.add(box(n * dx + 0.8, 0.08, 2.6, M.color('#bdb6aa', 0.6), { x: x0 + (n - 1) * dx / 2, y: 0.88, z: z0 }));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(0.08, 0.88, 0.08, M.darkSteel(), { x: x0 + (n - 1) * dx / 2 + sx * (n * dx / 2), y: 0.44, z: z0 + sz * 1.2 }));
    const c = new THREE.Color();
    GARMENT_TYPES.forEach((t, i) => {
      for (const [row, kind] of [[0.55, 'dry'], [-0.55, 'dirty']]) {
        const m = garmentMaterial().clone();
        garmentColor(i, kind, 0.13 + (i * 0.29) % 0.7, c); m.color.copy(c);
        const gm = new THREE.Mesh(lib.hi[i][0], m);
        const s = Math.min(2.6, 0.95 / t.size);
        gm.scale.setScalar(s);
        gm.position.set(x0 + i * dx, 0.99, z0 + row);
        gm.rotation.y = 0.15 * (i % 2 ? 1 : -1);
        gm.castShadow = true; gm.receiveShadow = true;
        g.add(gm);
      }
      const lab = sign(t.name.toUpperCase(), { w: 1.15, h: 0.2, bg: '#1b2130', fg: '#ffffff' });
      lab.position.set(x0 + i * dx, 0.75, z0 + 1.32); g.add(lab);
    });
    const a = sign('LIMPIA', { w: 1.2, h: 0.3, bg: '#2fbf71', fg: '#fff' }); a.position.set(x0 - 1.4, 1.0, z0 + 0.55); a.rotation.y = 0.5; g.add(a);
    const b = sign('SUCIA', { w: 1.2, h: 0.3, bg: '#8a5a35', fg: '#fff' }); b.position.set(x0 - 1.4, 1.0, z0 - 0.55); b.rotation.y = 0.5; g.add(b);
  }

  // ------------------------------------------------------------ interfaz
  _overlay() {
    const el = this.el = document.createElement('div');
    el.className = 'ref-overlay';
    el.innerHTML = `
      <div class="ref-top"><b>🎨 ESCENA DE REFERENCIA</b><span>Estilo 3D animado realista · estándar visual de los 10 niveles</span></div>
      <div class="ref-bottom">
        <button data-a="prev">◀</button>
        <div class="ref-shot"><small>PLANO <span class="n"></span></small><b class="t"></b><div class="bar"><i></i></div></div>
        <button data-a="next">▶</button>
        <button data-a="auto" class="sec">⏸ Pausa</button>
        <button data-a="exit" class="exit">✕ Volver</button>
      </div>
      <div class="ref-hint">Arrastra para girar la cámara · rueda para acercar · ←/→ cambiar de plano · Esc volver</div>`;
    document.body.appendChild(el);
    el.addEventListener('click', (e) => {
      const a = e.target.closest('button')?.dataset.a;
      if (a === 'prev') this.go(this.shot - 1);
      if (a === 'next') this.go(this.shot + 1);
      if (a === 'auto') { this.auto = !this.auto; this.orbit = null; e.target.textContent = this.auto ? '⏸ Pausa' : '▶ Auto'; }
      if (a === 'exit') this.onExit?.();
    });
    const cv = this.r.renderer.domElement;
    this._down = (e) => { this.drag = { x: e.clientX, y: e.clientY }; if (!this.orbit) this._startOrbit(); };
    this._move = (e) => {
      if (!this.drag || !this.orbit) return;
      this.orbit.yaw -= (e.clientX - this.drag.x) * 0.006; this.orbit.pitch = Math.max(-0.1, Math.min(1.2, this.orbit.pitch + (e.clientY - this.drag.y) * 0.004));
      this.drag = { x: e.clientX, y: e.clientY };
    };
    this._up = () => { this.drag = null; };
    this._wheel = (e) => { if (!this.orbit) this._startOrbit(); this.orbit.dist = Math.max(2.5, Math.min(30, this.orbit.dist * (1 + Math.sign(e.deltaY) * 0.1))); };
    this._key = (e) => {
      if (e.code === 'ArrowRight') this.go(this.shot + 1);
      if (e.code === 'ArrowLeft') this.go(this.shot - 1);
      if (e.code === 'Escape') this.onExit?.();
    };
    cv.addEventListener('pointerdown', this._down);
    window.addEventListener('pointermove', this._move);
    window.addEventListener('pointerup', this._up);
    cv.addEventListener('wheel', this._wheel, { passive: true });
    window.addEventListener('keydown', this._key);
    this._label();
  }

  _startOrbit() {
    const cam = this.r.camera;
    const dir = new THREE.Vector3(); cam.getWorldDirection(dir);
    const target = cam.position.clone().addScaledVector(dir, 8);
    const off = cam.position.clone().sub(target);
    this.orbit = { target, dist: off.length(), yaw: Math.atan2(off.x, off.z), pitch: Math.asin(Math.max(-1, Math.min(1, off.y / off.length()))) };
    this.auto = false;
    const b = this.el.querySelector('[data-a=auto]'); if (b) b.textContent = '▶ Auto';
  }

  go(i) {
    this.shot = (i + SHOTS.length) % SHOTS.length; this.shotT = 0; this.orbit = null;
    this._label();
  }

  _label() {
    if (!this.el) return;
    this.el.querySelector('.n').textContent = `${this.shot + 1}/${SHOTS.length}`;
    this.el.querySelector('.t').textContent = SHOTS[this.shot].name;
  }

  // ------------------------------------------------------------ bucle
  update(dt, camera) {
    this.time += dt;
    const fs = this.fsim;
    fs.now += dt;
    // ciclo de las lavadoras
    const A = this.wA; A.t += dt; if (A.t > A.cycle) A.t = 0;
    const B = this.wB;
    if (B.state === 'filling') { B.load = Math.min(1200, B.load + dt * 160); B.fillT -= dt; if (B.fillT <= 0) { B.state = 'running'; B.t = 0; } if (Math.random() < dt * 3) this.washers[1].feed(); }
    else if (B.state === 'running') { B.t += dt; if (B.t >= B.cycle) { B.state = 'idle'; B.load = 0; B.idleT = 3; } }
    else { B.idleT -= dt; if (B.idleT <= 0) { B.state = 'filling'; B.fillT = 6; B.load = 0; this.washers[1].openDrawer(); } }
    this.washers[0].update(dt, A, true);
    this.washers[1].update(dt, B, true);
    // cinta: bultos que avanzan sin fin
    this.nextItem -= dt;
    if (this.nextItem <= 0) { this.nextItem = 0.7 + Math.random() * 0.6; fs.belt.items.push({ id: this.itemId++, s: 0, n: 20 + Math.floor(Math.random() * 400), seed: Math.random() }); }
    for (const it of fs.belt.items) it.s += dt * fs.belt.speed;
    fs.belt.items = fs.belt.items.filter((it) => it.s < fs.beltGeo.length - 0.5);
    fs.beltCount = fs.belt.items.reduce((a, it) => a + it.n, 0);
    this.conveyor.update(dt, fs, true);
    // lluvia de ropa sobre la montaña: caen, rebotan y se asientan
    this.rainT -= dt;
    if (this.rainT <= 0) {
      this.rainT = 0.12;
      const a = Math.random() * PI * 2, r = Math.random() * 1.5;
      const type = Math.floor(Math.random() * GARMENT_TYPES.length);
      this.physics.spawn({ x: -10 + Math.cos(a) * r, y: this.H - 0.6, z: -5 + Math.sin(a) * r, vx: (Math.random() - 0.5) * 1.5, vz: (Math.random() - 0.5) * 1.5, type, kind: 'dirty', life: 12 });
    }
    this.physics.update(dt);
    this.mound.update(dt, camera.position);
    // trabajador que camina en bucle entre la montaña y las lavadoras con un fardo
    const wk = this.carrierWorker;
    const ang = this.time * 0.16;
    const px = -3 + Math.cos(ang) * 6.5, pz = -3.2 + Math.sin(ang) * 2.8;
    const nx = -3 + Math.cos(ang + 0.01) * 6.5, nz = -3.2 + Math.sin(ang + 0.01) * 2.8;
    wk.root.position.set(px, 0, pz);
    wk.root.rotation.y = Math.atan2(nx - px, nz - pz);
    for (const o of this.workers) o.w.update(dt, o.w === wk ? 1.25 : 0);
    // cámara
    this._camera(dt, camera);
  }

  _camera(dt, cam) {
    if (this.orbit) {
      const o = this.orbit;
      cam.position.set(o.target.x + Math.sin(o.yaw) * Math.cos(o.pitch) * o.dist, Math.max(0.4, o.target.y + Math.sin(o.pitch) * o.dist), o.target.z + Math.cos(o.yaw) * Math.cos(o.pitch) * o.dist);
      cam.lookAt(o.target);
      return;
    }
    const S = SHOTS[this.shot];
    if (this.auto) this.shotT += dt;
    if (this.shotT > S.dur) { this.go(this.shot + 1); return this._camera(0, cam); }
    const k = ease(Math.min(1, this.shotT / S.dur));
    if (S.follow) {
      const w = this.carrierWorker.root;
      const yaw = w.rotation.y + 0.9 + Math.sin(this.time * 0.3) * 0.25;
      const dist = 3.2 - k * 0.8;
      cam.position.set(w.position.x + Math.sin(yaw) * dist, 1.6 + k * 0.2, w.position.z + Math.cos(yaw) * dist);
      cam.lookAt(w.position.x, 1.2, w.position.z);
    } else {
      const [p0, t0] = S.from, [p1, t1] = S.to;
      cam.position.set(p0[0] + (p1[0] - p0[0]) * k, p0[1] + (p1[1] - p0[1]) * k, p0[2] + (p1[2] - p0[2]) * k);
      cam.lookAt(t0[0] + (t1[0] - t0[0]) * k, t0[1] + (t1[1] - t0[1]) * k, t0[2] + (t1[2] - t0[2]) * k);
    }
    const bar = this.el?.querySelector('.bar i'); if (bar) bar.style.width = `${(this.shotT / S.dur) * 100}%`;
  }

  dispose() {
    const cv = this.r.renderer.domElement;
    cv.removeEventListener('pointerdown', this._down);
    window.removeEventListener('pointermove', this._move);
    window.removeEventListener('pointerup', this._up);
    cv.removeEventListener('wheel', this._wheel);
    window.removeEventListener('keydown', this._key);
    this.el?.remove();
    this.conveyor.dispose();
    this.mound.dispose();
    this.physics.clear?.();
    for (const w of this.workers) w.w.dispose();
    this.r.scene.remove(this.group);
    this.group.traverse((o) => { if (o.isMesh && !o.isBatchedMesh && !o.userData.worker) o.geometry?.dispose(); });
  }
}

function paletteTexture() {
  const cv = document.createElement('canvas'); cv.width = 1280; cv.height = 720;
  const g = cv.getContext('2d');
  g.fillStyle = '#121722'; g.fillRect(0, 0, 1280, 720);
  g.fillStyle = '#ffd23f'; g.font = '900 54px Inter, Arial Black, sans-serif'; g.textBaseline = 'middle';
  g.fillText('CARTA DE COLOR', 50, 60);
  g.fillStyle = '#9fb0c8'; g.font = '700 28px Inter, Arial, sans-serif';
  g.fillText('Estilo 3D animado realista · común a los 10 niveles', 50, 108);
  ART_PALETTE.forEach(([name, col], i) => {
    const x = 50 + (i % 4) * 300, y = 160 + Math.floor(i / 4) * 135;
    g.fillStyle = col; g.beginPath(); g.roundRect(x, y, 90, 90, 16); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 3; g.stroke();
    g.fillStyle = '#ffffff'; g.font = '800 26px Inter, Arial, sans-serif'; g.fillText(name, x + 105, y + 32);
    g.fillStyle = '#8b9ab0'; g.font = '700 22px monospace'; g.fillText(col.toUpperCase(), x + 105, y + 66);
  });
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
