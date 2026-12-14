// Modelos 3D de las estaciones, con piezas móviles y estados animados.
// Cada modelo lee el estado de la simulación en update() — nunca lo modifica.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { M, box, cyl, sphere, sign, applyShine } from './props.js';
import { paintedMetal, metalPlate } from '../render/textures.js';
import { StatusBoard, fmtShort } from './StatusBoard.js';
import { FOOTPRINTS, WASHER_SCALE } from '../sim/levels.js';

const PI = Math.PI;

const STATE_COLORS = {
  empty: '#8fa3b8', foam: '#ff5cf0', loaded: '#ffb347', ready: '#4fc3ff', running: '#4fc3ff', done: '#5cff8a', locked: '#666',
};

export function makeStyle(theme) {
  const s = theme.machine;
  const pm = paintedMetal(s.body, 70, 0.15);
  const trim = { steel: M.steel, gold: M.gold, brass: M.brass, chrome: M.chrome, darkSteel: M.darkSteel }[s.trim] || M.steel;
  // pintura industrial satinada: reflejos suaves y naturales
  return {
    body: applyShine(new THREE.MeshPhysicalMaterial({ color: '#dedede', map: pm.map, normalMap: pm.normalMap, normalScale: new THREE.Vector2(0.4, 0.4), roughness: 0.58, metalness: 0.05, clearcoat: 0.15, clearcoatRoughness: 0.5 }), 0.35),
    panel: applyShine(new THREE.MeshPhysicalMaterial({ color: s.panel, roughness: 0.55, metalness: 0.15, clearcoat: 0.1, clearcoatRoughness: 0.5 }), 0.4),
    accent: applyShine(new THREE.MeshPhysicalMaterial({ color: s.accent, roughness: 0.48, metalness: 0.1, clearcoat: 0.2, clearcoatRoughness: 0.45 }), 0.45),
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
    this.root.scale.setScalar(WASHER_SCALE);
    this.root.userData.dynamic = true;
    ctx.group.add(this.root);
    this.feedT = 0; this.shake = 0; this.lastState = w.state;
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
    // pantalla digital (texto real: fase, tiempo y carga)
    this.scrCanvas = document.createElement('canvas'); this.scrCanvas.width = 256; this.scrCanvas.height = 72;
    this.scrTex = new THREE.CanvasTexture(this.scrCanvas); this.scrTex.colorSpace = THREE.SRGBColorSpace;
    this.screenMat = new THREE.MeshStandardMaterial({ color: '#000', emissive: '#ffffff', emissiveMap: this.scrTex, emissiveIntensity: 1.6 });
    this.scrKey = '';
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.22), this.screenMat);
    screen.position.set(0.3, H + 0.43, 1.1); screen.rotation.x = -0.5; b.add(screen);
    this.btnMat = new THREE.MeshStandardMaterial({ color: '#2b2', emissive: '#2f2', emissiveIntensity: 0.5 });
    const btn = sphere(0.09, this.btnMat, { x: -0.6, y: H + 0.41, z: 1.12 }); b.add(btn);
    this.btn = btn; this.btnT = 0;
    for (let i = 0; i < 3; i++) { const k = cyl(0.05, 0.05, 0.05, M.chrome(), { x: -0.25 + i * 0.13, y: H + 0.42, z: 1.1, rx: PI / 2 - 0.5, seg: 14 }); b.add(k); }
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
    const glass = new THREE.Mesh(new THREE.SphereGeometry(1.3, 40, 8, 0, PI * 2, 0, 0.545), applyShine(new THREE.MeshPhysicalMaterial({ color: '#cfe8ff', transparent: true, opacity: 0.24, roughness: 0.08, metalness: 0, clearcoat: 0.4, clearcoatRoughness: 0.15, depthWrite: false }), 0.8));
    glass.rotation.x = PI / 2; glass.position.z = -1.3 + 0.24; glass.renderOrder = 3; door.add(glass);
    door.add(box(0.12, 0.3, 0.12, M.black(), { x: 0.82, z: 0.06 }));
    this.ledMat = new THREE.MeshBasicMaterial({ color: '#4fc3ff', toneMapped: false });
    const led = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.02, 6, 64), this.ledMat);
    led.position.set(0, 1.31, 1.2); b.add(led);
    b.add(this.hinge);
    // tuberías traseras
    const pipeH = ctx.H / WASHER_SCALE - 2.6;
    b.add(cyl(0.07, 0.07, pipeH, M.steel(), { x: 0.7, y: 2.6 + pipeH / 2, z: -1.0, seg: 10 }));
    b.add(cyl(0.1, 0.1, pipeH, M.copper(), { x: -0.7, y: 2.6 + pipeH / 2, z: -1.0, seg: 10 }));
    // panel de estado flotante
    this.board = new StatusBoard({ y: 3.75 });
    this.root.add(this.board.sprite);
    this.pad = expansionPad('washer');
    this.pad.position.copy(this.root.position); this.pad.rotation.y = w.rot; this.pad.scale.setScalar(WASHER_SCALE * 0.62);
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
    this.box.min.set(w.x - hx, 0, w.z - hz); this.box.max.set(w.x + hx, 3 * WASHER_SCALE, w.z + hz);
  }

  worldPoint(lx, ly, lz, out = new THREE.Vector3()) {
    return out.set(lx, ly, lz).applyMatrix4(this.root.matrixWorld);
  }

  openDrawer() { this.drawerT = 1.6; }

  /** Animación de prendas entrando (puerta abierta + giro del tambor). */
  feed() { this.feedT = 1.4; }

  update(dt, w, near) {
    this.time += dt;
    const S = WASHER_SCALE;
    const sim = this.ctx.sim;
    const active = w.active;
    this.root.visible = active || this.appear > 0.01;
    this.pad.visible = !active;
    if (active && !this.wasActive) { this.appear = 0; this.ctx.onMachineAppear?.(this); }
    this.wasActive = active;
    if (!active) { this.contents.set(0); return; }
    if (this.appear < 1) { this.appear = Math.min(1, this.appear + dt * 1.2); const e = 1 - Math.pow(1 - this.appear, 3); this.root.scale.setScalar(S * (0.01 + e * 0.99)); }
    const warning = sim.now < (w.foamStart || 0);
    const foaming = !warning && sim.now < w.foamUntil;
    const p = w.state === 'running' ? w.t / w.cycle : 0;
    if (this.feedT > 0) this.feedT -= dt;
    if (this.shake > 0) this.shake -= dt;
    if (warning) this.shake = Math.max(this.shake, 0.4 + Math.min(1, ((w.foamStart || 0) - sim.now) < 1.2 ? 1 : 0.5));
    if (foaming && !this.wasFoaming) this.ctx.onFoamBurst?.(this, w);
    this.wasFoaming = foaming;
    // fases: carga, llenado, lavado, aclarado, centrifugado (+ espuma descontrolada)
    let level = 0, agit = 0, foam = 0, targetVel = 0, phase = '';
    if (foaming) { phase = '¡ESPUMA!'; level = 0.75; agit = 1; foam = 1; targetVel = Math.sin(this.time * 3) > 0 ? 9 : -9; }
    else if (w.state === 'filling') { phase = 'Cargando'; level = 0.08; agit = 0.2; foam = 0.1; targetVel = this.feedT > 0 ? 1.6 : 0.5; }
    else if (w.state === 'running') {
      if (p < 0.12) { phase = 'Llenando'; level = p / 0.12 * 0.42; agit = 0.4; foam = p / 0.12 * 0.5; targetVel = 0.6; }
      else if (p < 0.55) { phase = 'Lavando'; level = 0.42; agit = 1; foam = 1; targetVel = Math.sin(this.time * 1.3) > 0 ? 2.4 : -2.4; }
      else if (p < 0.75) { const q = (p - 0.55) / 0.2; phase = 'Aclarando'; level = 0.42 * (q < 0.4 ? 1 - q / 0.4 : (q - 0.4) / 0.6) + 0.02; agit = 0.7; foam = 0.25; targetVel = Math.sin(this.time * 1.1) > 0 ? 2 : -2; }
      else { const q = (p - 0.75) / 0.25; phase = 'Centrifugando'; level = Math.max(0, 0.1 - q); agit = 0.3; foam = 0; targetVel = 6 + q * 22; }
    } else if (this.feedT > 0) targetVel = 1.6;
    this.phase = phase;
    this.angVel += (targetVel - this.angVel) * Math.min(1, dt * 2);
    this.angle += this.angVel * dt;
    this.drum.rotation.z = this.angle;
    const u = this.waterMat.uniforms;
    u.uLevel.value += (level - u.uLevel.value) * Math.min(1, dt * 3);
    u.uTime.value = this.time; u.uAgit.value = agit; u.uFoam.value += (foam - u.uFoam.value) * Math.min(1, dt * 2);
    this.water.visible = u.uLevel.value > 0.005;
    // vibración: centrifugado, aviso de explosión (shake) y espuma
    let vib = phase === 'Centrifugando' ? Math.min(1, (p - 0.75) * 6) * 0.018 : 0;
    if (this.shake > 0) vib = Math.max(vib, 0.06 * Math.min(1, this.shake));
    if (foaming) vib = Math.max(vib, 0.03);
    this.body.position.set((Math.random() - 0.5) * vib, Math.abs(Math.random() - 0.5) * vib, (Math.random() - 0.5) * vib);
    this.body.rotation.z = (Math.random() - 0.5) * vib * 0.6;
    // puerta: se abre al cargar, si hay alguien cerca (y no lava) o reventada por la espuma
    const wantOpen = foaming ? 1.25 : (this.feedT > 0 || (near && w.state !== 'running')) ? 1 : 0;
    this.doorOpen += (wantOpen - this.doorOpen) * Math.min(1, dt * (foaming ? 9 : 4));
    this.hinge.rotation.y = -this.doorOpen * 1.9;
    // cajetín de detergente: se abre solo al arrancar
    if (w.state === 'running' && this.lastState !== 'running') { this.drawerT = 1.6; this.btnT = 0.35; }
    if (this.btnT > 0) { this.btnT -= dt; this.btn.scale.set(1, 1, 1 - Math.sin(Math.max(0, this.btnT) / 0.35 * PI) * 0.6); }
    this.lastState = w.state;
    if (this.drawerT > 0) this.drawerT -= dt;
    const dz = this.drawerT > 0 ? Math.min(1, Math.min(this.drawerT, 1.6 - this.drawerT) * 4) * 0.35 : 0;
    this.drawer.position.z = 1.0 + dz;
    // contenido del tambor
    this.contents.full = sim.washerCap;
    this.contents.set(w.load, foaming ? 'wet' : 'dirty');
    this.root.updateMatrixWorld();
    this._contentsXf.copy(this.drum.matrixWorld);
    this.contents.setTransform(this._contentsXf);
    // panel de estado
    let col, title, line, prog = null, icon = '🌀';
    const name = `Lavadora ${this.index + 1}`;
    const broken = !!w.broken;
    if (broken) {
      // MODO HISTORIA: avería (mantener E para reparar)
      const rk = Math.min(1, (w.repair || 0) / (sim.repairTime || 5));
      col = '#ff4040'; title = '🔧 ¡AVERIADA!'; icon = '⚠️';
      line = rk > 0 ? `Reparando… ${Math.round(rk * 100)}%` : 'Mantén E para repararla';
      prog = rk;
    } else if (warning) {
      col = '#ff3030'; title = '⚠ ¡PELIGRO! ⚠'; line = 'Demasiada espuma… ¡va a reventar!'; icon = '🚨';
    } else if (foaming) {
      col = STATE_COLORS.foam; title = '¡EXPLOSIÓN DE ESPUMA!'; line = `Fuera de servicio · ${Math.ceil(w.foamUntil - sim.now)} s`; icon = '🫧';
      prog = 1 - (w.foamUntil - sim.now) / 25;
    } else if (w.state === 'idle') { col = STATE_COLORS.empty; title = name; line = 'Vacía · ¡trae ropa sucia!'; icon = '🧺'; }
    else if (w.state === 'filling') {
      col = STATE_COLORS.loaded; title = `${name} · cargando`;
      line = `${fmtShort(w.load)} / ${fmtShort(sim.washerCap)} · arranca en ${Math.max(1, Math.ceil(w.fillT))} s`;
      prog = w.load / sim.washerCap; icon = '⬇️';
    } else { col = STATE_COLORS.running; title = `${phase}…`; line = `${fmtShort(w.load)} · ${Math.ceil((w.cycle - w.t) / (sim.boosts.washMul || 1))} s`; prog = p; icon = '🫧'; }
    const blink = foaming || warning || broken ? (Math.sin(this.time * (warning ? 22 : broken ? 6 : 14)) > 0 ? 1 : 0.2) : 1;
    this.ledMat.color.set(col).multiplyScalar(2.2 * blink);
    this._screen(broken ? 'AVERIA E-13' : foaming ? 'ERR  E-07' : warning ? '!! ESPUMA !!' : w.state === 'running' ? `${phase.slice(0, 9).toUpperCase()}` : w.state === 'filling' ? 'CARGANDO' : 'LISTA',
      w.state === 'running' ? `${String(Math.floor(Math.max(0, w.cycle - w.t) / 60)).padStart(2, '0')}:${String(Math.ceil(Math.max(0, w.cycle - w.t)) % 60).padStart(2, '0')}` : w.state === 'filling' ? `${Math.round(w.load / sim.washerCap * 100)}%` : '--:--', col);
    this.btnMat.emissive.set(w.state === 'running' || foaming || broken ? '#ff3030' : '#30ff60');
    this.drumMat.emissiveIntensity = w.state === 'running' ? 0.35 : 0.05;
    this.board.draw(title, line, prog, col, icon);
    this.board.sprite.visible = true;
    // efectos: espuma y salpicaduras visibles en la ventana
    const fx = this.ctx.fx;
    if (fx && (w.state === 'running' || foaming) && foam > 0.3 && Math.random() < dt * (foaming ? 40 : 12)) {
      const wp = this.worldPoint((Math.random() - 0.5) * 0.9, 1.0 + Math.random() * 0.3, 1.3);
      const k = foaming ? 2.5 : 0.2;
      fx.foam.emit({ x: wp.x, y: wp.y, z: wp.z, count: foaming ? 4 : 2, vel: [this.front.x * k, 0.25 + (foaming ? 1 : 0), this.front.z * k], velSpread: foaming ? 1.2 : 0.15, life: foaming ? 2.4 : 1.6, size: foaming ? 0.25 : 0.07, sizeEnd: foaming ? 0.5 : 0.12, alpha: 0.85, drag: 2, gravity: foaming ? 1 : 0 });
    }
    if (fx && broken && Math.random() < dt * 5) {
      // humo negro y chispas saliendo del panel
      const wp = this.worldPoint((Math.random() - 0.5) * 1.2, 2.9, 0.4);
      fx.smoke.emit({ x: wp.x, y: wp.y, z: wp.z, count: 2, vel: [0, 1.1, 0], velSpread: 0.3, life: 2.4, size: 0.35, sizeEnd: 1.4, alpha: 0.45, color: '#2a2a2a' });
      if (Math.random() < 0.35) fx.spark.emit({ x: wp.x, y: wp.y, z: wp.z, count: 6, vel: [0, 1.5, 0], velSpread: 2, life: 0.5, size: 0.15, sizeEnd: 0.02, color: '#ffb340', gravity: 6 });
    }
    if (fx && phase === 'Centrifugando' && Math.random() < dt * 8) {
      const wp = this.worldPoint(0, 0.1, -1.2);
      fx.water.emit({ x: wp.x, y: 0.05, z: wp.z, count: 3, vel: [0, 0.5, 0], velSpread: 0.6, life: 0.8, size: 0.05, color: '#8fd3ff', gravity: 4, alpha: 0.7 });
    }
  }

  _screen(a, b, col) {
    const key = a + b + col;
    if (key === this.scrKey) return;
    this.scrKey = key;
    const g = this.scrCanvas.getContext('2d');
    g.fillStyle = '#05080c'; g.fillRect(0, 0, 256, 72);
    g.fillStyle = col; g.shadowColor = col; g.shadowBlur = 8;
    g.font = '800 26px "Courier New", monospace'; g.textBaseline = 'middle';
    g.fillText(a, 10, 22);
    g.font = '900 30px "Courier New", monospace';
    g.fillText(b, 10, 54);
    this.scrTex.needsUpdate = true;
  }

  /** Punto de la boca del tambor (para animar prendas que entran). */
  mouth(out = new THREE.Vector3()) { return this.worldPoint(0, 1.31, 1.3, out); }
}
