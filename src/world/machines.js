// Modelos 3D de las estaciones, con piezas móviles y estados animados.
// Cada modelo lee el estado de la simulación en update() — nunca lo modifica.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { M, box, cyl, sphere, sign } from './props.js';
import { paintedMetal, metalPlate } from '../render/textures.js';
import { StatusBoard, fmt, fmtShort } from './StatusBoard.js';
import { FOOTPRINTS } from '../sim/levels.js';

const PI = Math.PI;
const _v = new THREE.Vector3();
const _m = new THREE.Matrix4();

const STATE_COLORS = {
  empty: '#8fa3b8', loaded: '#ffb347', ready: '#4fc3ff', running: '#4fc3ff', done: '#5cff8a', locked: '#666',
};

export function makeStyle(theme) {
  const s = theme.machine;
  const pm = paintedMetal(s.body, 70, 0.15);
  const trim = { steel: M.steel, gold: M.gold, brass: M.brass, chrome: M.chrome, darkSteel: M.darkSteel }[s.trim] || M.steel;
  return {
    body: new THREE.MeshStandardMaterial({ color: '#ffffff', map: pm.map, normalMap: pm.normalMap, roughness: 0.42, metalness: 0.25 }),
    panel: M.color(s.panel, 0.4, 0.3),
    accent: M.color(s.accent, 0.35, 0.3),
    trim: trim(),
    glow: s.glow,
    raw: s,
  };
}

/** Placa de expansión para huecos aún no comprados. */
function expansionPad(kind) {
  const g = new THREE.Group();
  const [w, d] = FOOTPRINTS[kind];
  g.add(box(w, 0.04, d, M.hazard(), { y: 0.02, cast: false }));
  const s = sign('HUECO LIBRE', { w: 1.8, h: 0.5, bg: '#111', fg: '#f2c200', sub: 'Cómpralo en la tienda (B)' });
  s.position.set(0, 1.1, 0); s.rotation.x = -0.3;
  g.add(s);
  g.add(cyl(0.03, 0.03, 0.9, M.darkSteel(), { y: 0.45 }));
  return g;
}

/** Placa frontal con agujero circular (para ver el tambor). */
function frontPlate(w, h, holeR, holeY, material) {
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2, -h / 2); shape.lineTo(w / 2, -h / 2); shape.lineTo(w / 2, h / 2); shape.lineTo(-w / 2, h / 2); shape.closePath();
  const hole = new THREE.Path(); hole.absarc(0, holeY, holeR, 0, PI * 2, true);
  shape.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.025, bevelSegments: 2, curveSegments: 40 });
  const m = new THREE.Mesh(g, material);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

// ----------------------------------------------------------------- agua
const WATER_VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const WATER_FRAG = `
  uniform float uLevel; uniform float uTime; uniform float uAgit; uniform float uFoam; uniform vec3 uColor;
  varying vec2 vUv;
  float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
  float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
    return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
  void main(){
    vec2 p = vUv * 2.0 - 1.0;
    if (length(p) > 1.0) discard;
    float surf = uLevel * 2.0 - 1.0
      + sin(p.x * 5.0 + uTime * 3.1) * 0.06 * uAgit
      + sin(p.x * 11.0 - uTime * 5.3) * 0.03 * uAgit
      + (n(vec2(p.x * 4.0, uTime * 2.0)) - 0.5) * 0.08 * uAgit;
    if (p.y > surf + 0.12 * uFoam) discard;
    float depth = clamp((surf - p.y) * 0.8, 0.0, 1.0);
    vec3 col = mix(uColor * 1.4, uColor * 0.55, depth);
    float a = 0.55 + depth * 0.25;
    // espuma en la superficie y burbujas
    float band = smoothstep(0.14 * uFoam + 0.02, 0.0, abs(p.y - surf));
    float bub = step(0.78, n(p * 18.0 + vec2(0.0, -uTime * 2.5))) * uFoam * smoothstep(0.6, 0.0, surf - p.y);
    float foam = clamp(band * uFoam * (0.7 + n(p * 9.0 + uTime) * 0.6) + bub, 0.0, 1.0);
    col = mix(col, vec3(1.0), foam);
    a = max(a, foam * 0.95);
    gl_FragColor = vec4(col, a);
    #include <colorspace_fragment>
  }`;

function waterMaterial(color = '#3fa4ff') {
  return new THREE.ShaderMaterial({
    uniforms: { uLevel: { value: 0 }, uTime: { value: 0 }, uAgit: { value: 0 }, uFoam: { value: 0 }, uColor: { value: new THREE.Color(color) } },
    vertexShader: WATER_VERT, fragmentShader: WATER_FRAG, transparent: true, depthWrite: false,
  });
}

// ================================================================ LAVADORA
export class WasherModel {
  constructor(ctx, w, style, index) {
    this.ctx = ctx; this.index = index; this.kind = 'washer';
    this.root = new THREE.Group();
    this.root.position.set(w.x, 0, w.z);
    this.root.rotation.y = w.rot;
    this.root.userData.dynamic = true;
    ctx.group.add(this.root);
    this.body = new THREE.Group();
    this.root.add(this.body);
    const b = this.body;
    const H = 2.55;
    // estructura
    b.add(box(2.3, 0.28, 2.3, M.darkSteel(), { y: 0.14 }));
    const back = new THREE.Mesh(new RoundedBoxGeometry(2.4, 2.3, 1.2, 3, 0.08), style.body);
    back.position.set(0, 1.43, -0.6); back.castShadow = back.receiveShadow = true; b.add(back);
    for (const s of [-1, 1]) b.add(box(0.1, 2.3, 1.15, style.body, { x: s * 1.15, y: 1.43, z: 0.57 }));
    b.add(box(2.4, 0.14, 1.15, style.body, { y: H + 0.07 + 0.08, z: 0.57 }));
    const fp = frontPlate(2.3, 2.3, 0.74, -0.12, style.trim);
    fp.position.set(0, 1.43, 1.08); b.add(fp);
    // panel de control inclinado
    const panel = box(2.3, 0.42, 0.5, style.panel, { y: H + 0.35, z: 0.85 });
    panel.rotation.x = -0.5; b.add(panel);
    this.screenMat = new THREE.MeshStandardMaterial({ color: '#000', emissive: style.glow, emissiveIntensity: 1.2 });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.22), this.screenMat);
    screen.position.set(0.3, H + 0.43, 1.1); screen.rotation.x = -0.5; b.add(screen);
    this.btnMat = new THREE.MeshStandardMaterial({ color: '#2b2', emissive: '#2f2', emissiveIntensity: 0.5 });
    const btn = sphere(0.09, this.btnMat, { x: -0.6, y: H + 0.41, z: 1.12 }); b.add(btn);
    const nameplate = sign(`LAVADORA ${String(index + 1).padStart(2, '0')}`, { w: 1.1, h: 0.2, bg: style.raw.accent, fg: '#fff' });
    nameplate.position.set(0, 0.45, 1.2); b.add(nameplate);
    // cajetín de detergente
    this.drawer = new THREE.Group();
    this.drawer.add(box(0.55, 0.16, 0.45, M.white(), { cast: false }));
    this.drawer.add(box(0.3, 0.05, 0.05, style.trim, { y: 0, z: 0.24, cast: false }));
    this.drawer.position.set(-0.75, H - 0.02, 1.0);
    b.add(this.drawer);
    this.drawerT = 0;
    // tambor perforado
    const dm = metalPlate('#c7ccd1', 6);
    this.drumMat = new THREE.MeshStandardMaterial({ color: '#d0d4d8', map: dm.map, normalMap: dm.normalMap, metalness: 0.85, roughness: 0.35, side: THREE.DoubleSide, emissive: '#223', emissiveIntensity: 0.0 });
    this.drum = new THREE.Group();
    this.drum.position.set(0, 1.31, 0.45);
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 1.15, 32, 1, true), this.drumMat);
    shell.rotation.x = PI / 2; this.drum.add(shell);
    const bottom = new THREE.Mesh(new THREE.CircleGeometry(0.7, 32), this.drumMat); bottom.position.z = -0.57; this.drum.add(bottom);
    for (let i = 0; i < 3; i++) {
      const paddle = box(0.12, 0.16, 1.1, M.steel(), { cast: false });
      const a = i / 3 * PI * 2; paddle.position.set(Math.cos(a) * 0.62, Math.sin(a) * 0.62, 0); paddle.rotation.z = a;
      this.drum.add(paddle);
    }
    b.add(this.drum);
    // ropa dentro del tambor
    this.contents = ctx.minis.create({ slots: 26, layout: 'drum', w: 1.15, d: 1.0, mix: ctx.mix, kind: 'dirty', seed: 100 + index, full: ctx.sim.washerCap, scale: 0.55 });
    // agua
    this.waterMat = waterMaterial(ctx.waterColor || '#3fa4ff');
    this.water = new THREE.Mesh(new THREE.CircleGeometry(0.69, 48), this.waterMat);
    this.water.position.set(0, 1.31, 1.02);
    this.water.renderOrder = 2;
    b.add(this.water);
    // puerta con bisagra
    this.hinge = new THREE.Group();
    this.hinge.position.set(-0.86, 1.31, 1.2);
    const door = new THREE.Group(); door.position.x = 0.86; this.hinge.add(door);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.11, 16, 48), style.trim); ring.castShadow = true; door.add(ring);
    const glass = new THREE.Mesh(new THREE.SphereGeometry(1.3, 40, 8, 0, PI * 2, 0, 0.545), new THREE.MeshPhysicalMaterial({ color: '#cfe8ff', transparent: true, opacity: 0.28, roughness: 0.04, metalness: 0, clearcoat: 1, depthWrite: false }));
    glass.rotation.x = PI / 2; glass.position.z = -1.3 + 0.24; glass.renderOrder = 3; door.add(glass);
    door.add(box(0.12, 0.3, 0.12, M.black(), { x: 0.82, z: 0.06 }));
    this.ledMat = new THREE.MeshBasicMaterial({ color: '#4fc3ff', toneMapped: false });
    const led = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.02, 6, 64), this.ledMat);
    led.position.set(0, 1.31, 1.2); b.add(led);
    b.add(this.hinge);
    // tuberías traseras
    b.add(cyl(0.07, 0.07, ctx.H - 2.6, M.steel(), { x: 0.7, y: 2.6 + (ctx.H - 2.6) / 2, z: -1.0, seg: 10 }));
    b.add(cyl(0.1, 0.1, ctx.H - 2.6, M.copper(), { x: -0.7, y: 2.6 + (ctx.H - 2.6) / 2, z: -1.0, seg: 10 }));
    // panel de estado flotante
    this.board = new StatusBoard({ y: 3.75 });
    this.root.add(this.board.sprite);
    this.pad = expansionPad('washer');
    this.pad.position.copy(this.root.position); this.pad.rotation.y = w.rot;
    ctx.group.add(this.pad);
    this.doorOpen = 0; this.angle = 0; this.angVel = 0; this.appear = w.active ? 1 : 0;
    this.time = Math.random() * 10;
    this.wasActive = w.active;
    this.front = new THREE.Vector3(Math.sin(w.rot), 0, Math.cos(w.rot));
    this.box = new THREE.Box3();
    this._setBox(w);
    this._contentsXf = new THREE.Matrix4();
  }

  _setBox(w) {
    const [fw, fd] = FOOTPRINTS.washer;
    const c = Math.abs(Math.cos(w.rot)), s = Math.abs(Math.sin(w.rot));
    const hx = (fw * c + fd * s) / 2, hz = (fw * s + fd * c) / 2;
    this.box.min.set(w.x - hx, 0, w.z - hz); this.box.max.set(w.x + hx, 3, w.z + hz);
  }

  worldPoint(lx, ly, lz, out = new THREE.Vector3()) {
    return out.set(lx, ly, lz).applyMatrix4(this.root.matrixWorld);
  }

  openDrawer() { this.drawerT = 1.6; }

  update(dt, w, near) {
    this.time += dt;
    const active = w.active;
    this.root.visible = active || this.appear > 0.01;
    this.pad.visible = !active;
    if (active && !this.wasActive) { this.appear = 0; this.ctx.onMachineAppear?.(this); }
    this.wasActive = active;
    if (!active) { this.contents.set(0); return; }
    if (this.appear < 1) { this.appear = Math.min(1, this.appear + dt * 1.2); const e = 1 - Math.pow(1 - this.appear, 3); this.root.scale.setScalar(0.01 + e * 0.99); }
    const p = w.state === 'running' ? w.t / w.cycle : 0;
    // fases: llenado, lavado, aclarado, centrifugado
    let level = 0, agit = 0, foam = 0, targetVel = 0, phase = '';
    if (w.state === 'running') {
      if (p < 0.12) { phase = 'Llenando'; level = p / 0.12 * 0.42; agit = 0.4; foam = p / 0.12 * 0.5; targetVel = 0.6; }
      else if (p < 0.55) { phase = 'Lavando'; level = 0.42; agit = 1; foam = 1; targetVel = Math.sin(this.time * 1.3) > 0 ? 2.4 : -2.4; }
      else if (p < 0.75) { const q = (p - 0.55) / 0.2; phase = 'Aclarando'; level = 0.42 * (q < 0.4 ? 1 - q / 0.4 : (q - 0.4) / 0.6) + 0.02; agit = 0.7; foam = 0.25; targetVel = Math.sin(this.time * 1.1) > 0 ? 2 : -2; }
      else { const q = (p - 0.75) / 0.25; phase = 'Centrifugando'; level = Math.max(0, 0.1 - q); agit = 0.3; foam = 0; targetVel = 6 + q * 22; }
    }
    this.phase = phase;
    this.angVel += (targetVel - this.angVel) * Math.min(1, dt * 2);
    this.angle += this.angVel * dt;
    this.drum.rotation.z = this.angle;
    const u = this.waterMat.uniforms;
    u.uLevel.value += (level - u.uLevel.value) * Math.min(1, dt * 3);
    u.uTime.value = this.time; u.uAgit.value = agit; u.uFoam.value += (foam - u.uFoam.value) * Math.min(1, dt * 2);
    this.water.visible = u.uLevel.value > 0.005;
    // vibración en centrifugado
    const vib = phase === 'Centrifugando' ? Math.min(1, (p - 0.75) * 6) * 0.018 : 0;
    this.body.position.set((Math.random() - 0.5) * vib, Math.abs(Math.random() - 0.5) * vib, (Math.random() - 0.5) * vib);
    // puerta: se abre si hay alguien cerca y no está lavando
    const wantOpen = near && w.state !== 'running' ? 1 : 0;
    this.doorOpen += (wantOpen - this.doorOpen) * Math.min(1, dt * 4);
    this.hinge.rotation.y = -this.doorOpen * 1.9;
    // cajetín
    if (this.drawerT > 0) this.drawerT -= dt;
    const dz = this.drawerT > 0 ? Math.min(1, Math.min(this.drawerT, 1.6 - this.drawerT) * 4) * 0.35 : 0;
    this.drawer.position.z = 1.0 + dz;
    // contenido
    this.contents.set(w.load, w.state === 'done' ? 'wet' : (w.sortedLoad > w.load / 2 ? 'sorted' : 'dirty'));
    this.root.updateMatrixWorld();
    this._contentsXf.copy(this.drum.matrixWorld);
    this.contents.setTransform(this._contentsXf);
    // colores de estado
    let col, title, line, prog = null, icon = '🌀';
    const name = `Lavadora ${this.index + 1}`;
    if (w.state === 'empty') { col = STATE_COLORS.empty; title = name; line = 'Vacía · carga ropa sucia'; }
    else if (w.state === 'loaded') {
      const det = w.detergent || this.ctx.sim.mods.autoDetergent;
      col = det ? STATE_COLORS.ready : STATE_COLORS.loaded;
      title = name; line = det ? `${fmtShort(w.load)} · ¡Lista! (E)` : `${fmtShort(w.load)} · falta detergente`;
      prog = w.load / this.ctx.sim.washerCap; icon = det ? '✅' : '🧴';
    } else if (w.state === 'running') { col = STATE_COLORS.running; title = `${phase}…`; line = `${fmtShort(w.load)} · ${Math.ceil((w.cycle - w.t) / (this.ctx.sim.boosts.washMul || 1))} s`; prog = p; icon = '🫧'; }
    else { col = STATE_COLORS.done; title = '¡Lavado listo!'; line = `${fmtShort(w.load)} mojadas → secadora`; icon = '✨'; }
    const blink = w.state === 'done' ? (Math.sin(this.time * 6) > 0 ? 1 : 0.25) : 1;
    this.ledMat.color.set(col).multiplyScalar(2.2 * blink);
    this.screenMat.emissive.set(col);
    this.btnMat.emissive.set(w.state === 'running' ? '#ff3030' : '#30ff60');
    this.drumMat.emissiveIntensity = w.state === 'running' ? 0.35 : 0.05;
    this.board.draw(title, line, prog, col, icon);
    this.board.sprite.visible = true;
    // efectos: espuma y salpicaduras visibles en la ventana
    const fx = this.ctx.fx;
    if (fx && w.state === 'running' && foam > 0.3 && Math.random() < dt * 12) {
      const wp = this.worldPoint((Math.random() - 0.5) * 0.9, 1.0 + Math.random() * 0.3, 1.3);
      fx.foam.emit({ x: wp.x, y: wp.y, z: wp.z, count: 2, vel: [this.front.x * 0.2, 0.25, this.front.z * 0.2], velSpread: 0.15, life: 1.6, size: 0.07, sizeEnd: 0.12, alpha: 0.85, drag: 2 });
    }
    if (fx && phase === 'Centrifugando' && Math.random() < dt * 8) {
      const wp = this.worldPoint(0, 0.1, -1.2);
      fx.water.emit({ x: wp.x, y: 0.05, z: wp.z, count: 3, vel: [0, 0.5, 0], velSpread: 0.6, life: 0.8, size: 0.05, color: '#8fd3ff', gravity: 4, alpha: 0.7 });
    }
  }
}

// ================================================================ SECADORA
export class DryerModel {
  constructor(ctx, d, style, index) {
    this.ctx = ctx; this.index = index; this.kind = 'dryer';
    this.root = new THREE.Group();
    this.root.position.set(d.x, 0, d.z); this.root.rotation.y = d.rot;
    this.root.userData.dynamic = true;
    ctx.group.add(this.root);
    const b = this.body = new THREE.Group(); this.root.add(b);
    b.add(box(2.15, 0.25, 2.15, M.darkSteel(), { y: 0.125 }));
    const back = new THREE.Mesh(new RoundedBoxGeometry(2.2, 2.5, 1.1, 3, 0.08), style.body);
    back.position.set(0, 1.5, -0.55); back.castShadow = back.receiveShadow = true; b.add(back);
    for (const s of [-1, 1]) b.add(box(0.1, 2.5, 1.05, style.body, { x: s * 1.05, y: 1.5, z: 0.52 }));
    b.add(box(2.2, 0.12, 1.05, style.body, { y: 2.8, z: 0.52 }));
    const fp = frontPlate(2.1, 2.5, 0.68, 0.05, style.accent);
    fp.position.set(0, 1.5, 1.0); b.add(fp);
    // rejilla de pelusa
    for (let i = 0; i < 5; i++) b.add(box(1.2, 0.03, 0.03, M.darkSteel(), { y: 0.42 + i * 0.06, z: 1.11, cast: false }));
    const np = sign(`SECADORA ${String(index + 1).padStart(2, '0')}`, { w: 1.0, h: 0.2, bg: '#222', fg: style.raw.glow });
    np.position.set(0, 2.55, 1.11); b.add(np);
    // tambor con resplandor de calor
    this.drumMat = new THREE.MeshStandardMaterial({ color: '#b9bec4', metalness: 0.8, roughness: 0.4, side: THREE.DoubleSide, emissive: '#ff6a1a', emissiveIntensity: 0 });
    this.drum = new THREE.Group(); this.drum.position.set(0, 1.55, 0.42);
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.64, 1.0, 28, 1, true), this.drumMat); shell.rotation.x = PI / 2; this.drum.add(shell);
    const bot = new THREE.Mesh(new THREE.CircleGeometry(0.64, 28), this.drumMat); bot.position.z = -0.5; this.drum.add(bot);
    for (let i = 0; i < 4; i++) { const r = box(0.1, 0.1, 0.95, M.steel(), { cast: false }); const a = i / 4 * PI * 2; r.position.set(Math.cos(a) * 0.58, Math.sin(a) * 0.58, 0); r.rotation.z = a; this.drum.add(r); }
    b.add(this.drum);
    this.contents = ctx.minis.create({ slots: 22, layout: 'drum', w: 1.05, d: 0.85, mix: ctx.mix, kind: 'wet', seed: 300 + index, full: ctx.sim.dryerCap, scale: 0.5 });
    // puerta (bisagra a la derecha)
    this.hinge = new THREE.Group(); this.hinge.position.set(0.8, 1.55, 1.12);
    const door = new THREE.Group(); door.position.x = -0.8; this.hinge.add(door);
    door.add(new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.1, 14, 44), style.trim));
    const glass = new THREE.Mesh(new THREE.CircleGeometry(0.64, 40), new THREE.MeshPhysicalMaterial({ color: '#ffd9b0', transparent: true, opacity: 0.3, roughness: 0.05, clearcoat: 1, depthWrite: false }));
    glass.position.z = 0.02; glass.renderOrder = 3; door.add(glass);
    b.add(this.hinge);
    this.ledMat = new THREE.MeshBasicMaterial({ color: '#ff8a3a', toneMapped: false });
    const led = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.02, 6, 60), this.ledMat); led.position.set(0, 1.55, 1.12); b.add(led);
    // conducto de salida de aire caliente
    const ductH = ctx.H - 2.86;
    b.add(cyl(0.22, 0.22, ductH, M.steel(), { y: 2.86 + ductH / 2, z: -0.6, seg: 14 }));
    for (let i = 0; i < 4; i++) b.add(cyl(0.24, 0.24, 0.05, M.darkSteel(), { y: 3.0 + i * ductH / 4, z: -0.6, seg: 14 }));
    this.board = new StatusBoard({ y: 3.6 });
    this.root.add(this.board.sprite);
    this.pad = expansionPad('dryer');
    this.pad.position.copy(this.root.position); this.pad.rotation.y = d.rot;
    ctx.group.add(this.pad);
    this.doorOpen = 0; this.angle = 0; this.heat = 0; this.appear = d.active ? 1 : 0; this.wasActive = d.active; this.time = Math.random() * 10;
    this.box = new THREE.Box3();
    const [fw, fd] = FOOTPRINTS.dryer;
    const c = Math.abs(Math.cos(d.rot)), s = Math.abs(Math.sin(d.rot));
    const hx = (fw * c + fd * s) / 2, hz = (fw * s + fd * c) / 2;
    this.box.min.set(d.x - hx, 0, d.z - hz); this.box.max.set(d.x + hx, 3, d.z + hz);
  }

  worldPoint(lx, ly, lz, out = new THREE.Vector3()) { return out.set(lx, ly, lz).applyMatrix4(this.root.matrixWorld); }

  update(dt, d, near) {
    this.time += dt;
    this.root.visible = d.active;
    this.pad.visible = !d.active;
    if (d.active && !this.wasActive) { this.appear = 0; this.ctx.onMachineAppear?.(this); }
    this.wasActive = d.active;
    if (!d.active) { this.contents.set(0); return; }
    if (this.appear < 1) { this.appear = Math.min(1, this.appear + dt * 1.2); const e = 1 - Math.pow(1 - this.appear, 3); this.root.scale.setScalar(0.01 + e * 0.99); }
    const running = d.state === 'running';
    const boost = running && this.ctx.sim.now < this.ctx.sim.boosts.dryUntil ? this.ctx.sim.boosts.dryMul : 1;
    this.heat += ((running ? 1 : 0) - this.heat) * Math.min(1, dt * 0.8);
    this.angle += (running ? 2.6 * boost : 0) * dt;
    this.drum.rotation.z = this.angle;
    this.drumMat.emissiveIntensity = this.heat * (0.6 + Math.sin(this.time * 3) * 0.1) * (boost > 1 ? 1.8 : 1);
    const wantOpen = near && !running ? 1 : 0;
    this.doorOpen += (wantOpen - this.doorOpen) * Math.min(1, dt * 4);
    this.hinge.rotation.y = this.doorOpen * 1.9;
    this.body.position.y = running ? Math.sin(this.time * 30) * 0.004 : 0;
    this.contents.set(d.load, d.state === 'done' ? 'dry' : 'wet');
    this.root.updateMatrixWorld();
    this.contents.setTransform(this.drum.matrixWorld);
    const name = `Secadora ${this.index + 1}`;
    let col, title, line, prog = null, icon = '🔥';
    if (d.state === 'empty') { col = STATE_COLORS.empty; title = name; line = 'Vacía · carga ropa mojada'; }
    else if (d.state === 'loaded') { col = STATE_COLORS.loaded; title = name; line = `${fmtShort(d.load)} · iniciar (E)`; prog = d.load / this.ctx.sim.dryerCap; }
    else if (running) { col = boost > 1 ? '#ff3df2' : '#ff8a3a'; title = boost > 1 ? `¡TURBO x${boost}!` : 'Secando…'; line = `${fmtShort(d.load)} · ${Math.ceil((d.cycle - d.t) / boost)} s`; prog = d.t / d.cycle; icon = boost > 1 ? '⚡' : '♨️'; }
    else { col = STATE_COLORS.done; title = '¡Seco!'; line = `${fmtShort(d.load)} secas → doblar`; icon = '✨'; }
    this.ledMat.color.set(col).multiplyScalar(2);
    this.board.draw(title, line, prog, col, icon);
    const fx = this.ctx.fx;
    if (fx && running && Math.random() < dt * (6 + boost * 4)) {
      const wp = this.worldPoint(0, this.ctx.H - 0.3, -0.6);
      fx.steam.emit({ x: wp.x, y: wp.y, z: wp.z, count: 1, vel: [0, 0.3, 0], velSpread: 0.4, life: 2.5, size: 0.5, sizeEnd: 2.2, alpha: 0.25, color: '#ffffff', drag: 0.5 });
      const fp = this.worldPoint((Math.random() - 0.5) * 1.4, 2.0 + Math.random() * 0.5, 1.3);
      fx.steam.emit({ x: fp.x, y: fp.y, z: fp.z, count: 1, vel: [0, 0.5, 0], velSpread: 0.15, life: 1.8, size: 0.2, sizeEnd: 0.8, alpha: 0.18, drag: 0.8 });
    }
  }
}

// ============================================================ CLASIFICADORA
const BIN_PALETTES = [
  ['#ffffff', '#f4f4ef', '#e9f1fb', '#fbefe2', '#f0f0f0'],
  ['#e94f4f', '#4f7cc4', '#3f9e6b', '#f2c84b', '#d94b7a', '#ff7f2a', '#8a5bc2'],
  ['#1d1d1d', '#2c2f3a', '#22313f', '#1f2430', '#3b3b3b', '#384048'],
];

export class SorterModel {
  constructor(ctx, p, style) {
    this.ctx = ctx; this.kind = 'sorter';
    this.root = new THREE.Group(); this.root.position.set(p.x, 0, p.z); this.root.rotation.y = p.rot;
    this.root.userData.dynamic = true;
    ctx.group.add(this.root);
    const r = this.root;
    // cinta transportadora (detrás)
    const bc = document.createElement('canvas'); bc.width = 64; bc.height = 64;
    const bx = bc.getContext('2d'); bx.fillStyle = '#222'; bx.fillRect(0, 0, 64, 64); bx.fillStyle = '#383838'; for (let i = 0; i < 64; i += 16) bx.fillRect(i, 0, 8, 64);
    this.beltTex = new THREE.CanvasTexture(bc); this.beltTex.wrapS = this.beltTex.wrapT = THREE.RepeatWrapping; this.beltTex.repeat.set(10, 1);
    r.add(box(4.8, 0.08, 0.9, new THREE.MeshStandardMaterial({ map: this.beltTex, roughness: 0.8 }), { y: 1.05, z: -0.65 }));
    r.add(box(5.0, 0.2, 1.0, style.trim, { y: 0.92, z: -0.65 }));
    for (const x of [-2.3, -0.8, 0.8, 2.3]) for (const z of [-1.05, -0.25]) r.add(cyl(0.05, 0.05, 0.9, M.darkSteel(), { x, y: 0.45, z }));
    for (const s of [-1, 1]) r.add(box(4.9, 0.15, 0.05, style.accent, { y: 1.15, z: -0.65 + s * 0.48 }));
    // tolva (hopper) a la izquierda
    const hop = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.45, 1.0, 20, 1, true), new THREE.MeshStandardMaterial({ color: style.raw.accent, metalness: 0.5, roughness: 0.4, side: THREE.DoubleSide }));
    hop.position.set(-1.9, 1.85, -0.65); hop.castShadow = true; r.add(hop);
    for (const s of [-1, 1]) r.add(cyl(0.05, 0.05, 1.4, M.darkSteel(), { x: -1.9 + s * 0.8, y: 0.7, z: -0.65 }));
    this.hopper = ctx.minis.create({ slots: 24, layout: 'heap', w: 1.6, d: 1.6, h: 0.6, mix: ctx.mix, kind: 'dirty', seed: 501, full: ctx.sim.hopperCap });
    _m.makeTranslation(-1.9, 1.85, -0.65); this.hopperXf = _m.clone();
    // tres cubos: blancos, colores, oscuros
    this.bins = [];
    const labels = [['BLANCOS', '#ffffff', '#333'], ['COLORES', '#ff3b6b', '#fff'], ['OSCUROS', '#222', '#fff']];
    for (let i = 0; i < 3; i++) {
      const x = -0.9 + i * 1.45;
      const g = new THREE.Group(); g.position.set(x, 0, 0.6);
      const cm = M.color(['#dfe6ee', '#e04a6a', '#3a3f48'][i], 0.5, 0.1);
      g.add(box(1.2, 0.08, 0.9, cm, { y: 0.04 }));
      for (const s of [-1, 1]) { g.add(box(0.06, 0.9, 0.9, cm, { x: s * 0.6, y: 0.45 })); g.add(box(1.2, 0.9, 0.06, cm, { z: s * 0.45, y: 0.45 })); }
      const lb = sign(labels[i][0], { w: 1.0, h: 0.28, bg: labels[i][1], fg: labels[i][2] }); lb.position.set(0, 0.6, 0.49); g.add(lb);
      r.add(g);
      const disp = ctx.minis.create({ slots: 18, layout: 'heap', w: 1.0, d: 0.75, h: 0.5, mix: ctx.mix, kind: 'sorted', seed: 510 + i, full: ctx.sim.cartCap, palette: BIN_PALETTES[i] });
      this.bins.push({ g, disp, x });
    }
    r.add(box(5.2, 0.04, 2.6, M.hazard(), { y: 0.005, cast: false, receive: true }));
    this.board = new StatusBoard({ y: 3.3, width: 2.4, height: 0.78 });
    r.add(this.board.sprite);
    const s = sign('CLASIFICACIÓN', { w: 3, h: 0.5, bg: style.raw.panel, fg: '#fff', accent: style.raw.accent });
    s.position.set(0.5, 2.3, -1.1); r.add(s);
    r.add(cyl(0.04, 0.04, 1.2, M.darkSteel(), { x: -0.6, y: 1.7, z: -1.15 }));
    r.add(cyl(0.04, 0.04, 1.2, M.darkSteel(), { x: 1.6, y: 1.7, z: -1.15 }));
    this.working = 0; this.beltOff = 0;
    this.r = r;
    r.updateMatrixWorld(true);
    this.hopper.setTransform(new THREE.Matrix4().multiplyMatrices(r.matrixWorld, this.hopperXf));
    this.bins.forEach((b) => b.disp.setTransform(new THREE.Matrix4().multiplyMatrices(r.matrixWorld, new THREE.Matrix4().makeTranslation(b.x, 0.1, 0.6))));
    // cajas de interacción: tolva y cubos
    this.hopperBox = this._box(-1.9, -0.65, 1.0, 0.6, 2.4);
    this.binsBox = this._box(0.55, 0.6, 2.2, 0.5, 1.0);
  }

  _box(lx, lz, hx, hz, h) {
    const b = new THREE.Box3();
    const pts = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([a, c]) => _v.set(lx + a, 0, lz + c).applyMatrix4(this.root.matrixWorld).clone());
    for (const p of pts) b.expandByPoint(p);
    b.min.y = 0; b.max.y = h;
    return b;
  }

  binWorld(i, out = new THREE.Vector3()) { return out.set(this.bins[i].x, 0.9, 0.6).applyMatrix4(this.root.matrixWorld); }
  hopperWorld(out = new THREE.Vector3()) { return out.set(-1.9, 2.0, -0.65).applyMatrix4(this.root.matrixWorld); }

  pulse() { this.working = 0.4; }

  update(dt, sim) {
    this.working = Math.max(0, this.working - dt);
    if (this.working > 0) { this.beltOff += dt * 1.5; this.beltTex.offset.x = -this.beltOff; }
    this.hopper.set(sim.hopper, 'dirty');
    const per = Math.floor(sim.bins / 3);
    this.bins.forEach((b, i) => b.disp.set(i === 0 ? sim.bins - per * 2 : per, 'sorted'));
    const col = sim.hopper > 0 ? '#ffb347' : sim.bins > 0 ? '#d8a24a' : '#8fa3b8';
    this.board.draw('Clasificadora', sim.hopper > 0 ? `Tolva: ${fmtShort(sim.hopper)} · mantén E` : `Clasificadas: ${fmtShort(sim.bins)}`, sim.hopper > 0 ? sim.hopper / sim.hopperCap : null, col, '🧺');
  }
}

// ============================================================ MESA DE DOBLADO
export class FoldTableModel {
  constructor(ctx, f, style, index) {
    this.ctx = ctx; this.index = index; this.kind = 'fold';
    this.root = new THREE.Group(); this.root.position.set(f.x, 0, f.z); this.root.rotation.y = f.rot;
    ctx.group.add(this.root);
    const r = this.root;
    r.add(box(3.3, 0.08, 1.5, M.steel(), { y: 0.95, round: 0.02 }));
    r.add(box(3.1, 0.04, 1.3, M.darkSteel(), { y: 0.3 }));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) r.add(cyl(0.05, 0.05, 0.92, M.darkSteel(), { x: sx * 1.55, y: 0.46, z: sz * 0.65 }));
    r.add(box(0.04, 0.02, 1.4, M.color(style.raw.accent, 0.4), { y: 1.0, cast: false }));
    const lb = sign(`DOBLADO ${index + 1}`, { w: 1.2, h: 0.22, bg: style.raw.accent, fg: '#fff' });
    lb.position.set(0, 0.8, 0.76); r.add(lb);
    r.updateMatrixWorld(true);
    this.input = ctx.minis.create({ slots: 20, layout: 'heap', w: 1.4, d: 1.2, h: 0.5, mix: ctx.mix, kind: 'dry', seed: 700 + index, full: ctx.sim.foldCap });
    this.input.setTransform(new THREE.Matrix4().multiplyMatrices(r.matrixWorld, new THREE.Matrix4().makeTranslation(-0.8, 0.99, 0)));
    this.output = ctx.minis.create({ slots: 36, layout: 'stack', w: 1.4, d: 1.1, rows: 3, cols: 3, levels: 4, mix: ctx.mix, kind: 'folded', seed: 720 + index, full: ctx.sim.foldCap });
    this.output.setTransform(new THREE.Matrix4().multiplyMatrices(r.matrixWorld, new THREE.Matrix4().makeTranslation(0.8, 0.99, 0)));
    this.board = new StatusBoard({ y: 2.6 });
    r.add(this.board.sprite);
    const mk = (lx, hx) => {
      const b = new THREE.Box3();
      for (const [a, c] of [[-hx, -0.75], [hx, -0.75], [hx, 0.75], [-hx, 0.75]]) b.expandByPoint(_v.set(lx + a, 0, c).applyMatrix4(r.matrixWorld));
      b.min.y = 0; b.max.y = 1.6; return b;
    };
    this.inBox = mk(-0.8, 0.82);
    this.outBox = mk(0.8, 0.82);
    this.box = mk(0, 1.65);
  }

  inWorld(out = new THREE.Vector3()) { return out.set(-0.8, 1.2, 0).applyMatrix4(this.root.matrixWorld); }
  outWorld(out = new THREE.Vector3()) { return out.set(0.8, 1.2, 0).applyMatrix4(this.root.matrixWorld); }

  update(dt, f, sim) {
    this.input.set(f.input, 'dry');
    this.output.set(f.output, 'folded');
    const auto = sim.now < sim.boosts.foldUntil;
    const col = auto ? '#ff3df2' : f.input > 0 ? '#9fe07a' : f.output > 0 ? '#ffffff' : '#8fa3b8';
    const line = f.input > 0 ? `Secas: ${fmtShort(f.input)} · mantén E` : f.output > 0 ? `Dobladas: ${fmtShort(f.output)} → almacén` : 'Trae ropa seca';
    this.board.draw(auto ? '¡DOBLADO AUTOMÁTICO!' : `Mesa ${this.index + 1}`, line, f.input > 0 ? f.input / sim.foldCap : null, col, '👕');
  }
}

// ================================================================ ALMACÉN
export class RackModel {
  constructor(ctx, p, index, totalRacks) {
    this.ctx = ctx; this.index = index; this.kind = 'rack';
    this.root = new THREE.Group(); this.root.position.set(p.x, 0, p.z); this.root.rotation.y = p.rot;
    ctx.group.add(this.root);
    const r = this.root;
    const orange = M.color('#e8590c', 0.5, 0.4), blue = M.color('#1c5fb8', 0.5, 0.5);
    for (const sx of [-3, 0, 3]) for (const sz of [-0.7, 0.7]) r.add(box(0.1, 3.6, 0.1, blue, { x: sx, y: 1.8, z: sz }));
    this.shelves = [];
    const levels = [0.15, 1.35, 2.55];
    r.updateMatrixWorld(true);
    levels.forEach((y, li) => {
      r.add(box(6.1, 0.06, 1.5, M.color('#9aa0a6', 0.6, 0.6), { y }));
      for (const sz of [-0.72, 0.72]) r.add(box(6.1, 0.12, 0.08, orange, { y: y - 0.06, z: sz }));
      const disp = ctx.minis.create({ slots: 84, layout: 'shelf', w: 5.9, d: 1.35, rows: 2, cols: 14, levels: 3, mix: ctx.mix, kind: 'folded', seed: 900 + index * 10 + li, full: 1 });
      disp.setTransform(new THREE.Matrix4().multiplyMatrices(r.matrixWorld, new THREE.Matrix4().makeTranslation(0, y + 0.03, 0)));
      this.shelves.push(disp);
    });
    const s = sign(`ALMACÉN ${String.fromCharCode(65 + index)}`, { w: 2.2, h: 0.4, bg: '#1c5fb8', fg: '#fff' });
    s.position.set(0, 3.85, 0.76); r.add(s);
    this.box = new THREE.Box3();
    for (const [a, c] of [[-3.1, -0.8], [3.1, -0.8], [3.1, 0.8], [-3.1, 0.8]]) this.box.expandByPoint(_v.set(a, 0, c).applyMatrix4(r.matrixWorld));
    this.box.min.y = 0; this.box.max.y = 3.8;
    this.totalRacks = totalRacks;
  }

  center(out = new THREE.Vector3()) { return out.set(0, 1.5, 0).applyMatrix4(this.root.matrixWorld); }

  /** Reparte el total almacenado entre estantes (se llenan en orden). */
  update(stored, capacityPerRack) {
    const perShelf = capacityPerRack / 3;
    let left = Math.max(0, stored - this.index * capacityPerRack);
    for (const sh of this.shelves) {
      const v = Math.min(perShelf, left);
      left -= v;
      sh.full = perShelf;
      sh.set(v, 'folded');
    }
  }
}

// ============================================================ DETERGENTE
export class DetergentShelfModel {
  constructor(ctx, p, index) {
    this.ctx = ctx; this.kind = 'detergent';
    this.root = new THREE.Group(); this.root.position.set(p.x, 0, p.z); this.root.rotation.y = p.rot;
    ctx.group.add(this.root);
    const r = this.root;
    const frame = M.color('#5f6670', 0.5, 0.6);
    for (const sx of [-1.45, 1.45]) for (const sz of [-0.42, 0.42]) r.add(box(0.06, 2.2, 0.06, frame, { x: sx, y: 1.1, z: sz }));
    const jug = new THREE.Group();
    const jb = new THREE.Mesh(new RoundedBoxGeometry(0.32, 0.45, 0.22, 2, 0.05));
    const geos = [];
    for (const y of [0.1, 0.85, 1.6]) {
      r.add(box(3.0, 0.05, 0.9, frame, { y }));
      for (let i = 0; i < 7; i++) geos.push({ x: -1.25 + i * 0.41, y: y + 0.25, z: (i % 2) * 0.2 - 0.1 });
    }
    const colors = ['#1e88e5', '#43a047', '#e53935', '#fdd835', '#8e24aa'];
    const im = new THREE.InstancedMesh(jb.geometry, new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.05 }), geos.length);
    const cap = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.06, 0.08, 10), M.white(), geos.length);
    geos.forEach((g, i) => {
      _m.makeTranslation(g.x, g.y, g.z); im.setMatrixAt(i, _m); im.setColorAt(i, new THREE.Color(colors[i % colors.length]));
      _m.makeTranslation(g.x + 0.08, g.y + 0.26, g.z); cap.setMatrixAt(i, _m);
    });
    im.castShadow = true; r.add(im); r.add(cap);
    const s = sign('DETERGENTE', { w: 2.4, h: 0.42, bg: '#1e88e5', fg: '#fff', sub: 'Recarga (E)' });
    s.position.set(0, 2.45, 0.1); r.add(s);
    r.updateMatrixWorld(true);
    this.box = new THREE.Box3();
    for (const [a, c] of [[-1.5, -0.5], [1.5, -0.5], [1.5, 0.5], [-1.5, 0.5]]) this.box.expandByPoint(_v.set(a, 0, c).applyMatrix4(r.matrixWorld));
    this.box.min.y = 0; this.box.max.y = 2.3;
  }
}

// ================================================================ CARRITO
export class CartModel {
  constructor(ctx, cart, index, style) {
    this.ctx = ctx; this.index = index; this.kind = 'cart';
    this.root = new THREE.Group();
    this.root.userData.dynamic = true;
    ctx.group.add(this.root);
    const r = this.root;
    const frame = M.chrome();
    const bag = new THREE.MeshStandardMaterial({ color: style.raw.accent, roughness: 0.95 });
    // bolsa de lona sobre estructura con ruedas
    const bagGeo = new THREE.BoxGeometry(1.0, 0.75, 1.4, 4, 4, 4);
    const p = bagGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      _v.fromBufferAttribute(p, i);
      const bulge = (1 - Math.abs(_v.y) / 0.375) * 0.05;
      _v.x *= 1 + bulge; _v.z *= 1 + bulge * 0.6;
      if (_v.y > 0.37) { _v.x *= 0.96; _v.z *= 0.97; }
      p.setXYZ(i, _v.x, _v.y, _v.z);
    }
    bagGeo.computeVertexNormals();
    // sin tapa: eliminamos la cara superior usando un material por grupo
    const bagMesh = new THREE.Mesh(bagGeo, [bag, bag, new THREE.MeshBasicMaterial({ visible: false }), bag, bag, bag]);
    bagMesh.position.y = 0.72; bagMesh.castShadow = true; r.add(bagMesh);
    for (const sx of [-0.52, 0.52]) for (const sz of [-0.72, 0.72]) r.add(cyl(0.025, 0.025, 0.9, frame, { x: sx, y: 0.65, z: sz, seg: 8 }));
    for (const sz of [-0.72, 0.72]) r.add(cyl(0.02, 0.02, 1.05, frame, { y: 1.1, z: sz, rz: PI / 2, seg: 8 }));
    for (const sx of [-0.52, 0.52]) r.add(cyl(0.02, 0.02, 1.45, frame, { x: sx, y: 1.1, rx: PI / 2, seg: 8 }));
    // asa para empujar
    r.add(cyl(0.03, 0.03, 1.0, M.rubber(), { y: 1.15, z: -0.95, rz: PI / 2, seg: 10 }));
    for (const sx of [-0.48, 0.48]) r.add(cyl(0.022, 0.022, 0.3, frame, { x: sx, y: 1.12, z: -0.83, rx: PI / 2 - 0.3, seg: 8 }));
    this.wheels = [];
    for (const sx of [-0.45, 0.45]) for (const sz of [-0.62, 0.62]) {
      const w = cyl(0.11, 0.11, 0.06, M.rubber(), { x: sx, y: 0.11, z: sz, rz: PI / 2, seg: 14 });
      r.add(w); this.wheels.push(w);
    }
    this.contents = ctx.minis.create({ slots: 30, layout: 'heap', w: 0.95, d: 1.3, h: 0.6, mix: ctx.mix, kind: 'dirty', seed: 1100 + index, full: ctx.sim.cartCap });
    this.box = new THREE.Box3();
    this.last = new THREE.Vector3(cart.x, 0, cart.z);
    this.wheelAngle = 0;
    this.labelBoard = new StatusBoard({ y: 1.9, width: 1.3, height: 0.42 });
    r.add(this.labelBoard.sprite);
  }

  update(dt, cart, kindNames, pushed) {
    this.root.position.set(cart.x, 0, cart.z);
    this.root.rotation.y = cart.yaw;
    const moved = this.last.distanceTo(this.root.position);
    this.wheelAngle += moved / 0.11;
    for (const w of this.wheels) w.rotation.x = this.wheelAngle;
    this.last.copy(this.root.position);
    this.root.updateMatrixWorld();
    this.contents.set(cart.holder.count, cart.holder.kind || 'dirty');
    _m.multiplyMatrices(this.root.matrixWorld, new THREE.Matrix4().makeTranslation(0, 0.4, 0));
    if (moved > 0.0005 || !this._placed) { this.contents.setTransform(_m); this._placed = true; }
    this.box.setFromCenterAndSize(_v.set(cart.x, 0.6, cart.z), new THREE.Vector3(1.4, 1.3, 1.4));
    const h = cart.holder;
    this.labelBoard.sprite.visible = !pushed;
    this.labelBoard.draw(`Carrito ${this.index + 1}`, h.count ? `${fmtShort(h.count)} ${kindNames[h.kind]}` : 'Vacío', h.count / h.cap, h.count ? '#ffd23f' : '#8fa3b8', '🛒');
  }
}

// ============================================================ ROPA EN EL SUELO
export class FloorPiles {
  constructor(ctx) { this.ctx = ctx; this.map = new Map(); }
  sync(floor) {
    const seen = new Set();
    for (const f of floor) {
      seen.add(f.id);
      let d = this.map.get(f.id);
      if (!d) {
        const disp = this.ctx.minis.create({ slots: 14, layout: 'heap', w: 1.1, d: 1.1, h: 0.4, mix: this.ctx.mix, kind: f.kind, seed: 1300 + f.id, full: 2500 });
        disp.setTransform(new THREE.Matrix4().makeTranslation(f.x, 0, f.z));
        d = { disp, box: new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(f.x, 0.3, f.z), new THREE.Vector3(1.3, 0.8, 1.3)), id: f.id };
        this.map.set(f.id, d);
      }
      d.disp.set(f.count, f.kind);
    }
    for (const [id, d] of this.map) if (!seen.has(id)) { this.ctx.minis.remove(d.disp); this.map.delete(id); }
  }
  list() { return [...this.map.values()]; }
}
