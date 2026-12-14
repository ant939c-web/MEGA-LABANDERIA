// Construye y anima un nivel completo a partir de su definición + tema.
import * as THREE from 'three';
import * as T from '../render/textures.js';
import { cloneSet } from '../render/textures.js';
import { getTheme } from './themes.js';
import { M, box, cyl, sphere, sign, palm, batchStatic, neonText, pipeRun, setEnvMap } from './props.js';
import { ClothPhysics, MiniPiles } from '../render/GarmentField.js';
import { WasherModel, makeStyle } from './machines.js';
import { NavGrid, RobotView } from './robots.js';
import { footprintAABB } from '../sim/levels.js';
import { PileViews } from './PileViews.js';
import { FloorCover } from './FloorCover.js';
import { ConveyorModel } from './Conveyor.js';
import { CarrierView } from './Carrier.js';
import { FoamField } from './Foam.js';
import { RankingBoard } from './RankingBoard.js';

const PI = Math.PI;
export const DOOR_W = 10;
export const DOOR_H = 8.5;

// Variación por nivel DENTRO del estilo común (ver docs/DIRECCION_ARTISTICA.md):
// misma gradación base, con matiz de saturación/contraste/tono propio y un
// contraluz con el color ambiental del escenario.
const LEVEL_GRADE = {
  barrio: { sat: 1.05, contrast: 1.03, split: 0.04 },
  hotel: { sat: 1.04, contrast: 1.03, split: 0.04 },
  hospital: { sat: 1.02, contrast: 1.02, split: 0.02 },
  fabrica: { sat: 1.03, contrast: 1.05, split: 0.05 },
  polar: { sat: 1.01, contrast: 1.03, split: 0.02 },
  tropical: { sat: 1.08, contrast: 1.03, split: 0.05 },
  espacial: { sat: 1.05, contrast: 1.04, split: 0.03 },
  castillo: { sat: 1.04, contrast: 1.04, split: 0.06 },
  neon: { sat: 1.1, contrast: 1.05, vignette: 0.3, split: 0.03 },
  volcan: { sat: 1.0, contrast: 1.05, vignette: 0.28, split: 0.04 },
};
const LEVEL_RIM = { polar: '#a8d4ff', volcan: '#ff9a5a', neon: '#ff4fd8', espacial: '#7fd0ff', castillo: '#ffb070', tropical: '#a0e8ff', hospital: '#cfe8ff' };

export class World {
  /** Espacio libre que la ropa deja bajo lámparas, vigas y carteles (cabeza del jugador). */
  static HEADROOM = 1.0;

  constructor({ renderer, level, sim, quality, fx, rankings }) {
    this.r = renderer; this.level = level; this.sim = sim; this.q = quality; this.fx = fx; this.rankings = rankings;
    this.theme = getTheme(level.theme);
    this.W = level.size[0]; this.D = level.size[1]; this.H = level.height;
    this.group = new THREE.Group(); this.group.name = 'level';
    this.staticGroup = new THREE.Group(); this.staticGroup.name = 'static';
    this.group.add(this.staticGroup);
    this.colliders = [];
    this.animated = [];
    this.fireSources = [];
    this.pointLights = [];
    this.interactables = [];
    this.time = 0;
    this.doorOpen = 0; this.doorTarget = 0;
    this.build();
  }

  // ------------------------------------------------------------ construcción
  build() {
    const { W, D, H, level, theme } = this;
    const scene = this.r.scene;
    scene.add(this.group);
    this.applyAtmosphere();
    this._sky();
    this._lights();
    this._shell();
    this._exterior();
    // contexto compartido para decoración y máquinas
    const ctx = this.ctx = {
      group: this.staticGroup, W, D, H, level, sim: this.sim, fx: this.fx, animated: this.animated, fireSources: this.fireSources,
      mix: level.mix, minis: null,
      lights: { point: (c, i, pos, dist) => this._pointLights(c, i, pos, dist) },
      solid: (x, z, hx, hz) => this.colliders.push({ minX: x - hx, maxX: x + hx, minZ: z - hz, maxZ: z + hz, maxY: 3, kind: 'decor' }),
      solidBox: (x, z, hx, hz) => this.colliders.push({ minX: x - hx, maxX: x + hx, minZ: z - hz, maxZ: z + hz, maxY: 0.5, kind: 'decor' }),
    };
    theme.decor(ctx);
    // ropa: TODAS las montañas y montones del nivel, mini-montones y física
    this.minis = new MiniPiles(this.q.mini);
    this.group.add(this.minis.mesh);
    const castPiles = this.r.qualityName === 'high';
    this.piles = new PileViews({ group: this.group, sim: this.sim, level, quality: this.q, castShadow: castPiles });
    this.piles.sync(0, new THREE.Vector3(level.spawn.x, 1.7, level.spawn.z), false);
    // ropa regada por todo el suelo (alfombra de prendas + prendas sueltas cerca)
    this.floorCover = new FloorCover({ group: this.group, sim: this.sim, level, quality: this.q });
    this.floorCover.update(0, new THREE.Vector3(level.spawn.x, 1.7, level.spawn.z));
    this.physics = new ClothPhysics({
      maxBodies: this.q.physics, maxLoose: this.q.loose,
      bounds: { minX: -W / 2 + 0.3, maxX: W / 2 - 0.3, minZ: -D / 2 + 0.3, maxZ: D / 2 - 0.3, maxY: H - 0.3, openNorth: (x) => this.doorOpen > 0.5 && Math.abs(x - level.dockX) < DOOR_W / 2 },
      heightAt: (x, z) => this._physHeight(x, z),
      backed: (x, z) => !this.colliders.some((c) => c.maxY > 0.45 && x > c.minX && x < c.maxX && z > c.minZ && z < c.maxZ)
        && (this.piles.heightAt(x, z) > 0.05 || this.sim.floorNear(x, z, 0.9) > 0),
    });
    this.group.add(this.physics.mesh);
    // máquinas, cinta y transporte
    ctx.minis = this.minis;
    ctx.waterColor = level.theme === 'volcan' ? '#ff8a3a' : level.theme === 'neon' ? '#3affd9' : '#3fa4ff';
    ctx.onMachineAppear = (m) => this._machineAppear(m);
    const machineGroup = new THREE.Group(); this.group.add(machineGroup);
    const mctx = this.mctx = { ...ctx, group: machineGroup };
    mctx.onFoamBurst = (model, washer) => this.onEvent?.('foamBurst', { model, washer });
    this.style = makeStyle(theme);
    this.washers = this.sim.washers.map((w, i) => new WasherModel(mctx, w, this.style, i));
    this.conveyor = new ConveyorModel(mctx, this.sim, this.style);
    this.carrier = new CarrierView(mctx, this.sim, this.style);
    this.foam = new FoamField(this.group, this.sim, (x, z) => this.piles.heightAt(x, z));
    this.robotViews = new Map();
    this._rankingBoards();
    // colisiones
    const pad = 0.05;
    this.sim.washers.forEach((w) => this.colliders.push({ ...footprintAABB('washer', w.x, w.z, w.rot, pad), maxY: 4.6, kind: 'washer', ref: w, activeOnly: true }));
    for (const c of this.conveyor.colliders) this.colliders.push(c);
    // navegación para robots (las montañas se pueden pisar)
    this.nav = new NavGrid(W, D, 0.5);
    for (const c of this.colliders) if (c.kind !== 'wall') this.nav.blockRect(c.minX, c.minZ, c.maxX, c.maxZ, 0.45);
    for (const w of this.sim.washers) this.nav.unblockCircle(w.access.x, w.access.z, 0.6);
    this.nav.unblockCircle(level.robotDock.x, level.robotDock.z, 0.8);
    this._navKeep = [...this.sim.washers.map((w) => ({ x: w.access.x, z: w.access.z, r: 0.8 })), { x: level.robotDock.x, z: level.robotDock.z, r: 1.0 }];
    this._navT = 0;
    this.sim.nav = { path: (a, b) => { this._refreshNav(); return this.nav.path(a, b); } };
    // interactuables fijos
    this.washers.forEach((m, i) => this.interactables.push({ type: 'washer', i, box: m.box, model: m }));
    this.conveyor.boxes.forEach((box3, i) => this.interactables.push({ type: 'belt', i, box: box3 }));
    // altura libre bajo el techo (lámparas, arañas, vigas, ventiladores...): ninguna
    // montaña la supera, aunque crezca con los regalos
    this._buildCeilMap();
    this.piles.setCeilFn((x, z) => this.ceilAt(x, z), (x, z, r) => this.ceilClear(x, z, r));
    // fusionar decoración estática (lo animado queda fuera de la fusión)
    for (const a of this.animated) if (a.obj?.userData) a.obj.userData.dynamic = true;
    const stats = batchStatic(this.staticGroup);
    this.batchStats = stats;
  }

  _rankingBoards() {
    const { W, D, H, level } = this;
    const w = Math.min(W * 0.3, (H - 3.2) / 0.5625, 20);
    const h = w * 0.5625;
    const y = Math.max(h / 2 + 3.2, H - 1.0 - h / 2);
    this.ranking = new RankingBoard(this.rankings, { w, accent: this.theme.machine?.glow || '#ff3b6b' });
    // muro norte (lejos del muelle) y muro sur (detrás del punto de inicio)
    const nx = level.dockX > 0 ? -W / 4 : W / 4;
    this.ranking.root.position.set(Math.max(-W / 2 + w / 2 + 1, Math.min(W / 2 - w / 2 - 1, nx)), y, -D / 2 + 0.45);
    this.group.add(this.ranking.root);
    const b2 = this.ranking.root.clone();
    b2.position.set(0, y, D / 2 - 0.45); b2.rotation.y = PI;
    this.group.add(b2);
    this.ranking2 = b2;
  }

  _sky() {
    const t = this.theme;
    const top = new THREE.Color(t.bg).multiplyScalar(0.8);
    const bottom = new THREE.Color(t.fog[0]);
    const geo = new THREE.SphereGeometry(450, 32, 16);
    const m = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: top }, bottom: { value: bottom }, horizon: { value: new THREE.Color(t.bg) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 bottom; uniform vec3 horizon; varying vec3 vP; void main(){ float h = vP.y; vec3 c = h > 0.0 ? mix(horizon, top, pow(h, 0.6)) : mix(horizon, bottom, pow(-h, 0.4)); gl_FragColor = vec4(c, 1.0);\n#include <colorspace_fragment>\n}',
    });
    this.sky = new THREE.Mesh(geo, m);
    this.sky.renderOrder = -10;
    this.group.add(this.sky);
  }

  /** Fondo, niebla, exposición, bloom, IBL y gradación de color del tema (se reaplica al volver de la escena de referencia). */
  applyAtmosphere() {
    const theme = this.theme, scene = this.r.scene;
    scene.background = new THREE.Color(theme.bg);
    // niebla suave (sólo profundidad, no "neblina"), y bloom reservado a lo emisivo
    scene.fog = new THREE.Fog(theme.fog[0], theme.fog[1] * 1.6, theme.fog[2] * 1.8);
    this.r.renderer.toneMappingExposure = theme.exposure * (theme.bright ? 0.82 : 0.95);
    this.r.setBloom(theme.bloom[0] * 0.35, Math.max(0.97, theme.bloom[1])); // brillo natural: sólo las luces reales resplandecen
    scene.environmentIntensity = theme.envIntensity ?? 0.35;
    setEnvMap(this.r.envMap);
    this.r.setGrade(theme.grade || LEVEL_GRADE[this.level.theme] || {});
  }

  _lights() {
    const t = this.theme;
    const hemi = new THREE.HemisphereLight(t.hemi[0], t.hemi[1], t.hemi[2]);
    this.group.add(hemi);
    // interior: el "sol" entra como luz cenital suavizada (claraboyas); el IBL se atenúa
    const sun = new THREE.DirectionalLight(t.sun[0], t.sun[1] * (t.openWalls ? 0.8 : 0.5));
    sun.position.set(...t.sun[2]);
    sun.castShadow = this.q.shadows;
    const s = Math.max(this.W, this.D) / 2 + 4;
    Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 200 });
    sun.shadow.mapSize.set(this.q.shadowMap, this.q.shadowMap);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.04;
    sun.shadow.radius = this.q.shadowRadius || 3; // sombras suaves
    sun.target.position.set(0, 0, 0);
    this.group.add(sun, sun.target);
    this.sun = sun;
    // iluminación cinematográfica: relleno frío desde el lado opuesto al sol
    // (contraluz que separa volúmenes) + ambiente cálido muy suave
    const rim = new THREE.DirectionalLight(t.rimColor || LEVEL_RIM[this.level.theme] || '#9cc4ff', (t.rim ?? 0.55) * (t.bright ? 0.7 : 1));
    rim.position.set(-t.sun[2][0], Math.abs(t.sun[2][1]) * 0.6, -t.sun[2][2]);
    this.group.add(rim);
    const fill = new THREE.AmbientLight(t.lampColor, 0.14);
    this.group.add(fill);
  }

  _pointLights(color, intensity, positions, distance = 30) {
    const out = [];
    for (const p of positions) {
      if (this.pointLights.length >= 10) break;
      const l = new THREE.PointLight(color, intensity * 0.35, distance * 1.4, 1.1);
      l.position.set(...p);
      this.group.add(l);
      this.pointLights.push(l);
      out.push(l);
    }
    return out;
  }

  _shell() {
    const { W, D, H, theme, level } = this;
    const fl = theme.floor();
    const floorSet = cloneSet(fl, theme.floorRepeat * W / 50, theme.floorRepeat * D / 50);
    const floorMat = new THREE.MeshStandardMaterial({ ...floorSet, roughness: theme.floorRough ?? 1, metalness: theme.floorMetal ?? 0 });
    if (floorSet.emissiveMap) { floorMat.emissive = new THREE.Color('#ffffff'); floorMat.emissiveIntensity = 1.2; }
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), floorMat);
    floor.rotation.x = -PI / 2; floor.receiveShadow = true;
    this.group.add(floor);
    this.floor = floor;
    // muros (cara interior texturizada + carcasa exterior)
    const wl = theme.wall();
    const wallH = theme.openWalls ? 1.3 : H;
    const mkWall = (len, x, z, ry, hgt = wallH, y0 = 0) => {
      const set = cloneSet(wl, theme.wallRepeat * len / 50, theme.wallRepeat * hgt / 50 * 1.0);
      const m = new THREE.MeshStandardMaterial({ ...set, roughness: 0.85 });
      if (set.emissiveMap) { m.emissive = new THREE.Color('#ffffff'); m.emissiveIntensity = 1; }
      const p = new THREE.Mesh(new THREE.PlaneGeometry(len, hgt), m);
      p.position.set(x, y0 + hgt / 2, z); p.rotation.y = ry; p.receiveShadow = true;
      this.group.add(p);
      // carcasa exterior
      const outer = box(len + 0.6, hgt, 0.5, M.color(theme.outer || '#3a3d44', 0.85), { cast: false });
      outer.position.set(x - Math.sin(ry) * 0.26, y0 + hgt / 2, z - Math.cos(ry) * 0.26); outer.rotation.y = ry;
      this.staticGroup.add(outer);
    };
    const dl = level.dockX - DOOR_W / 2, dr = level.dockX + DOOR_W / 2;
    // norte (con hueco del muelle)
    mkWall(dl + W / 2, (-W / 2 + dl) / 2, -D / 2, 0);
    mkWall(W / 2 - dr, (dr + W / 2) / 2, -D / 2, 0);
    if (!theme.openWalls) mkWall(DOOR_W, level.dockX, -D / 2, 0, H - DOOR_H, DOOR_H);
    mkWall(W, 0, D / 2, PI);
    mkWall(D, -W / 2, 0, PI / 2);
    mkWall(D, W / 2, 0, -PI / 2);
    if (theme.openWalls) {
      // muros bajos + columnas de madera y tejado de paja
      for (let x = -W / 2; x <= W / 2; x += 8) for (const z of [-D / 2, D / 2]) if (Math.abs(x - level.dockX) > DOOR_W / 2) this.staticGroup.add(box(0.5, H, 0.5, M.woodDark(), { x, y: H / 2, z }));
      for (let z = -D / 2; z <= D / 2; z += 8) for (const x of [-W / 2, W / 2]) this.staticGroup.add(box(0.5, H, 0.5, M.woodDark(), { x, y: H / 2, z }));
      const beam = box(DOOR_W + 1, 0.6, 0.6, M.woodDark(), { x: level.dockX, y: DOOR_H + 0.3, z: -D / 2 }); this.staticGroup.add(beam);
    }
    // zócalo
    const trim = M.color(theme.trim, 0.5, 0.2);
    for (const [len, x, z, ry] of [[W, 0, D / 2 - 0.06, 0], [D, -W / 2 + 0.06, 0, PI / 2], [D, W / 2 - 0.06, 0, PI / 2]]) this.staticGroup.add(box(len, 0.25, 0.1, trim, { x, y: 0.125, z, ry, cast: false }));
    // techo
    // techo con material real (paneles, chapa grecada o madera) y luz rebotada del
    // suelo (emisivo tenue): un techo de interior nunca se ve negro
    const style = theme.ceilingStyle || 'tiles';
    const cc = new THREE.Color(theme.ceilingPaint || theme.ceiling);
    const cHex = '#' + cc.getHexString();
    let cset;
    if (style === 'deck') cset = cloneSet(T.deck(cHex), W / 9, D / 9);
    else if (style === 'wood') cset = cloneSet(T.wood(cHex, 31, 8), W / 8, D / 8);
    else if (style === 'none') cset = {};
    else cset = cloneSet(T.tiles(cHex, '#' + cc.clone().multiplyScalar(0.72).getHexString(), 8, 41), W / 9.6, D / 9.6);
    const ceilMat = new THREE.MeshStandardMaterial({ ...cset, color: '#ffffff', roughness: 0.9, side: THREE.DoubleSide });
    if (!cset.map) ceilMat.color.copy(cc);
    ceilMat.emissive = cc.clone();
    ceilMat.emissiveMap = cset.map || null;
    ceilMat.emissiveIntensity = theme.ceilingBounce ?? 0.28;
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), ceilMat);
    ceil.rotation.x = PI / 2; ceil.position.y = H; this.group.add(ceil);
    const roof = box(W + 1.2, 0.4, D + 1.2, M.color('#2a2c31', 0.9), { y: H + 0.32, cast: false }); // por encima del techo interior (sin z-fighting)
    this.staticGroup.add(roof);
    // muros como colisiones (con hueco de la puerta cerrado por barrera)
    const t = 0.5;
    this.colliders.push({ minX: -W / 2 - t, maxX: W / 2 + t, minZ: D / 2, maxZ: D / 2 + t, maxY: 99, kind: 'wall' });
    this.colliders.push({ minX: -W / 2 - t, maxX: -W / 2, minZ: -D / 2 - t, maxZ: D / 2 + t, maxY: 99, kind: 'wall' });
    this.colliders.push({ minX: W / 2, maxX: W / 2 + t, minZ: -D / 2 - t, maxZ: D / 2 + t, maxY: 99, kind: 'wall' });
    this.colliders.push({ minX: -W / 2 - t, maxX: W / 2 + t, minZ: -D / 2 - t, maxZ: -D / 2, maxY: 99, kind: 'wall' });
    // puerta enrollable del muelle
    this._dockDoor();
  }

  _dockDoor() {
    const { D, level, H } = this;
    const g = new THREE.Group();
    g.position.set(level.dockX, 0, -D / 2);
    // marco con franjas de peligro
    for (const s of [-1, 1]) g.add(box(0.5, DOOR_H, 0.7, M.hazard(), { x: s * (DOOR_W / 2 + 0.25), y: DOOR_H / 2 }));
    g.add(box(DOOR_W + 1, 0.6, 0.8, M.darkSteel(), { y: DOOR_H + 0.3 }));
    // rodillo
    g.add(cyl(0.45, 0.45, DOOR_W, M.darkSteel(), { y: DOOR_H + 0.2, z: 0.6, rz: PI / 2 }));
    // lamas
    const slatCanvas = document.createElement('canvas'); slatCanvas.width = 64; slatCanvas.height = 64;
    const sc = slatCanvas.getContext('2d'); sc.fillStyle = '#a7adb5'; sc.fillRect(0, 0, 64, 64); sc.fillStyle = '#6e747c'; for (let i = 0; i < 64; i += 8) sc.fillRect(0, i, 64, 2);
    const st = new THREE.CanvasTexture(slatCanvas); st.wrapS = st.wrapT = THREE.RepeatWrapping; st.repeat.set(4, 12); st.colorSpace = THREE.SRGBColorSpace;
    this.doorMat = new THREE.MeshStandardMaterial({ map: st, metalness: 0.6, roughness: 0.45 });
    this.door = new THREE.Mesh(new THREE.BoxGeometry(DOOR_W, DOOR_H, 0.12), this.doorMat);
    this.door.position.y = DOOR_H / 2; this.door.castShadow = true;
    g.add(this.door);
    // balizas de alarma
    this.beacons = [];
    for (const s of [-1, 1]) {
      const bm = new THREE.MeshStandardMaterial({ color: '#ff7a00', emissive: '#ff5a00', emissiveIntensity: 0.3 });
      const b = sphere(0.28, bm, { x: s * (DOOR_W / 2 + 0.25), y: DOOR_H + 0.9, z: 0.2 });
      g.add(b);
      const light = new THREE.SpotLight('#ff7a00', 0, 30, 0.6, 0.5, 1);
      light.position.copy(b.position); light.target.position.set(s * 6, 0, 10);
      g.add(light, light.target);
      this.beacons.push({ mesh: b, mat: bm, light });
    }
    // cartel exterior sobre la puerta
    const s = sign('MEGA LAVANDERÍA', { w: 12, h: 2, bg: '#111', fg: '#ffd23f', accent: '#ff3b6b', glow: 0.8, sub: this.level.name.toUpperCase() });
    s.position.set(0, Math.min(H - 1.2, DOOR_H + 2.2), -0.55); s.rotation.y = PI;
    g.add(s);
    // plataforma exterior del muelle
    g.add(box(DOOR_W + 4, 0.05, 8, M.hazard(), { z: -4, y: 0.01, cast: false }));
    this.dock = g;
    this.group.add(g);
  }

  _exterior() {
    const { W, D, theme, level } = this;
    const set = cloneSet(theme.ground(), 60, 60);
    const gm = new THREE.MeshStandardMaterial({ ...set, roughness: 0.95 });
    if (set.emissiveMap) { gm.emissive = new THREE.Color('#ffffff'); gm.emissiveIntensity = 1; }
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(500, 500), gm);
    ground.rotation.x = -PI / 2; ground.position.y = -0.03; ground.receiveShadow = true;
    this.group.add(ground);
    const ext = this.staticGroup;
    const rand = T.rng(level.id * 77);
    const N = -D / 2;
    // carretera del camión
    const road = new THREE.Mesh(new THREE.PlaneGeometry(14, 120), new THREE.MeshStandardMaterial({ ...cloneSet(T.asphalt(14), 2, 16), roughness: 0.9 }));
    road.rotation.x = -PI / 2; road.position.set(level.dockX, -0.01, N - 60); road.receiveShadow = true;
    this.group.add(road);
    for (let z = N - 8; z > N - 118; z -= 6) ext.add(box(0.25, 0.01, 2.5, M.color('#f5f5f5', 0.6), { x: level.dockX, y: 0.0, z, cast: false }));
    const around = (fn, count, minR = 0) => {
      for (let i = 0; i < count; i++) {
        let x, z, tries = 0;
        do { x = (rand() - 0.5) * 260; z = (rand() - 0.5) * 260; tries++; }
        while (tries < 50 && ((Math.abs(x) < W / 2 + 12 + minR && Math.abs(z) < D / 2 + 12 + minR) || (Math.abs(x - level.dockX) < 14 && z < N)));
        fn(x, z, rand());
      }
    };
    switch (theme.exterior) {
      case 'city': case 'neoncity': {
        const neon = theme.exterior === 'neoncity';
        around((x, z, r) => {
          const h = 12 + r * (neon ? 60 : 30), w = 8 + r * 10;
          const b = box(w, h, w, M.color(neon ? '#14131c' : ['#7d8590', '#a39c90', '#8a6f5a'][Math.floor(r * 3)], 0.8), { x, y: h / 2, z, cast: false });
          ext.add(b);
          const win = M.emissive(neon ? ['#ff2bd6', '#00f0ff', '#ffe600'][Math.floor(r * 3)] : '#ffe9b0', neon ? 2 : 0.8);
          for (let k = 0; k < 4; k++) ext.add(box(w * 0.8, 0.4, 0.05, win, { x, y: 4 + k * (h / 5), z: z + w / 2 + 0.03, cast: false }));
        }, 40, 6);
        if (neon) for (let i = 0; i < 8; i++) { const n = neonText(['BAR', '酒', 'HOTEL', 'ラーメン', 'CYBER', 'LIVE'][i % 6], ['#ff2bd6', '#00f0ff', '#ffe600'][i % 3], { w: 8, h: 2 }); n.position.set(-60 + i * 16, 14 + (i % 3) * 6, N - 40); this.group.add(n); }
        break;
      }
      case 'garden':
        around((x, z, r) => { const p = palm(6 + r * 4, r * 10); p.position.set(x, 0, z); ext.add(p); }, 26, 4);
        around((x, z) => ext.add(box(4, 1.2, 1.2, M.leaf(), { x, y: 0.6, z, cast: false })), 30, 2);
        ext.add(cyl(4, 4.5, 0.8, M.color('#e8dcc8', 0.4), { x: level.dockX + 22, y: 0.4, z: N - 18 }));
        break;
      case 'industrial':
        around((x, z, r) => {
          if (r < 0.4) { ext.add(cyl(2, 2.6, 30 + r * 20, M.color('#7a6a5a', 0.9), { x, y: 20, z, cast: false })); this.fireSources.push(new THREE.Vector3(x, 45 + r * 20, z)); this.smokeStacks = (this.smokeStacks || []).concat([new THREE.Vector3(x, 35 + r * 20, z)]); }
          else ext.add(box(12, 5, 5, M.color(['#a33', '#2a6', '#36a', '#c80'][Math.floor(r * 4)], 0.6, 0.4), { x, y: 2.5, z, ry: r * 3, cast: false }));
        }, 30, 4);
        break;
      case 'snow':
        around((x, z, r) => { const m = new THREE.Mesh(new THREE.ConeGeometry(14 + r * 20, 18 + r * 30, 7), M.color('#eef6ff', 0.8)); m.position.set(x * 1.4, (18 + r * 30) / 2 - 2, z * 1.4); ext.add(m); }, 22, 20);
        around((x, z, r) => { const t = new THREE.Mesh(new THREE.ConeGeometry(1.8, 6 + r * 3, 8), M.color('#2d5a3d', 0.8)); t.position.set(x, 3 + r, z); ext.add(t); }, 40, 2);
        this.snowing = true;
        break;
      case 'beach': {
        around((x, z, r) => { const p = palm(7 + r * 5, r * 10); p.position.set(x, 0, z); ext.add(p); }, 40, 2);
        const sea = new THREE.Mesh(new THREE.PlaneGeometry(600, 200), new THREE.MeshStandardMaterial({ color: '#1f8fc2', roughness: 0.1, metalness: 0.2 }));
        sea.rotation.x = -PI / 2; sea.position.set(0, 0.02, D / 2 + 140); this.group.add(sea);
        break;
      }
      case 'space': {
        const n = 2500, pos = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) { const v = new THREE.Vector3().randomDirection().multiplyScalar(380); v.y = Math.abs(v.y) + 10; pos.set([v.x, v.y, v.z], i * 3); }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        this.group.add(new THREE.Points(g, new THREE.PointsMaterial({ color: '#ffffff', size: 1.6, sizeAttenuation: false, fog: false })));
        const planet = new THREE.Mesh(new THREE.SphereGeometry(60, 48, 32), new THREE.MeshStandardMaterial({ color: '#4a7bd8', emissive: '#16306a', emissiveIntensity: 0.6, roughness: 0.8, fog: false }));
        planet.position.set(-120, 90, -260); this.group.add(planet);
        const ring = new THREE.Mesh(new THREE.RingGeometry(80, 110, 64), new THREE.MeshBasicMaterial({ color: '#c9b48a', side: THREE.DoubleSide, transparent: true, opacity: 0.5, fog: false }));
        ring.position.copy(planet.position); ring.rotation.x = 1.2; this.group.add(ring);
        around((x, z, r) => ext.add(box(6, 2 + r * 6, 6, M.color('#3a4256', 0.4, 0.6), { x, y: 1, z, cast: false })), 18, 2);
        break;
      }
      case 'castle':
        around((x, z, r) => {
          const tw = new THREE.Group();
          tw.add(cyl(4, 4.5, 22 + r * 10, M.color('#8a8378', 0.95), { y: 11 + r * 5, seg: 16 }));
          const roof = new THREE.Mesh(new THREE.ConeGeometry(5, 8, 16), M.color('#5a2020', 0.8)); roof.position.y = 26 + r * 10; tw.add(roof);
          tw.position.set(x, 0, z); ext.add(tw);
        }, 10, 10);
        around((x, z, r) => { const m = new THREE.Mesh(new THREE.ConeGeometry(20 + r * 20, 25 + r * 30, 6), M.color('#4e5a4a', 0.9)); m.position.set(x * 1.5, 10, z * 1.5); ext.add(m); }, 16, 30);
        break;
      case 'lava': {
        around((x, z, r) => { const m = new THREE.Mesh(new THREE.ConeGeometry(25 + r * 30, 40 + r * 60, 8), M.color('#1a1412', 0.9)); m.position.set(x * 1.4, 15, z * 1.4); ext.add(m); }, 14, 30);
        const lavaMat = new THREE.MeshStandardMaterial({ color: '#ff3d00', emissive: '#ff4a00', emissiveIntensity: 3 });
        for (let i = 0; i < 6; i++) { const l = new THREE.Mesh(new THREE.PlaneGeometry(6, 140), lavaMat); l.rotation.x = -PI / 2; l.rotation.z = i * 0.5; l.position.set(-90 + i * 36, 0.01, 60 - (i % 2) * 120); this.group.add(l); }
        this.ashFalling = true;
        break;
      }
      default: break;
    }
  }

  /** Interactuables actuales: lavadoras, cinta, cada montón y el transporte aparcado. */
  getInteractables() {
    const out = this.interactables.slice();
    for (const v of this.piles.views.values()) if (v.pile.count > 0) out.push({ type: 'pile', id: v.pile.id, box: v.box, pile: v.pile });
    const c = this.sim.carrier;
    if (c.tier > 0 && !c.attached) out.push({ type: 'carrier', box: this.carrier.box });
    return out;
  }

  // ------------------------------------------------------------- altura libre
  _buildCeilMap() {
    const { W, D, H } = this;
    const C = 1, nx = Math.ceil(W / C), nz = Math.ceil(D / C);
    // ob = altura de lo primero que cuelga (lámpara, viga, cartel, tubería); H si nada
    const ob = new Float32Array(nx * nz).fill(H);
    const m = this._ceilMap = { C, nx, nz, x0: -W / 2, z0: -D / 2, ob, v: new Float32Array(nx * nz) };
    this.group.updateMatrixWorld(true);
    const box = new THREE.Box3();
    const visit = (o) => {
      if (o.userData?.noCeil) return; // montañas y ropa: no cuentan
      if (o.isMesh && !o.isBatchedMesh && !o.isInstancedMesh && o.geometry) {
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        box.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
        // sólo lo que está en alto (lámparas, vigas, carteles, tuberías), no el techo
        const minY = box.min.y;
        if (minY > 2.2 && minY < H - 0.05) {
          const pad = 0.35;
          const i0 = Math.max(0, Math.floor((box.min.x - pad - m.x0) / C)), i1 = Math.min(nx - 1, Math.floor((box.max.x + pad - m.x0) / C));
          const j0 = Math.max(0, Math.floor((box.min.z - pad - m.z0) / C)), j1 = Math.min(nz - 1, Math.floor((box.max.z + pad - m.z0) / C));
          for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * nx + i; if (minY < ob[k]) ob[k] = minY; }
        }
      }
      for (const c of o.children) visit(c);
    };
    visit(this.group);
    // v = altura máxima de la ropa: deja HEADROOM libre para la cabeza del jugador
    // la cabeza mira un radio (headAt), así que la ropa respeta también las celdas vecinas
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      let lo = H;
      for (let b = Math.max(0, j - 1); b <= Math.min(nz - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(nx - 1, i + 1); a++) lo = Math.min(lo, ob[b * nx + a]);
      m.v[j * nx + i] = Math.max(0.6, Math.min(H - 1.2, lo - World.HEADROOM));
    }
    // zonas de paso (lavadoras y su acceso, cinta, carril del camión, aparición,
    // dock de robots): la ropa de las montañas baja en rampa y nunca las tapa
    for (const zn of this.sim.zones || []) {
      const reach = 12;
      const i0 = Math.max(0, Math.floor((zn.minX - reach - m.x0) / C)), i1 = Math.min(nx - 1, Math.floor((zn.maxX + reach - m.x0) / C));
      const j0 = Math.max(0, Math.floor((zn.minZ - reach - m.z0) / C)), j1 = Math.min(nz - 1, Math.floor((zn.maxZ + reach - m.z0) / C));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = m.x0 + (i + 0.5) * C, z = m.z0 + (j + 0.5) * C;
        const dx = Math.max(zn.minX - x, 0, x - zn.maxX), dz = Math.max(zn.minZ - z, 0, z - zn.maxZ);
        const cap = 0.12 + Math.max(0, Math.hypot(dx, dz) - 0.71) * 1.6; // rampa empinada: sólo recorta lo que invade la zona
        const k = j * nx + i; if (cap < m.v[k]) m.v[k] = cap;
      }
    }
  }

  /** Altura libre mínima en un círculo (x, z, r): la cima de una montaña ahí no puede pasarla. */
  ceilClear(x, z, r) {
    const m = this._ceilMap;
    if (!m) return this.H - 1.2;
    const i0 = Math.max(0, Math.floor((x - r - m.x0) / m.C)), i1 = Math.min(m.nx - 1, Math.floor((x + r - m.x0) / m.C));
    const j0 = Math.max(0, Math.floor((z - r - m.z0) / m.C)), j1 = Math.min(m.nz - 1, Math.floor((z + r - m.z0) / m.C));
    let lo = this.H - 1.2;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const cx = m.x0 + (i + 0.5) * m.C - x, cz = m.z0 + (j + 0.5) * m.C - z;
      if (cx * cx + cz * cz > (r + m.C) * (r + m.C)) continue;
      const h = m.v[j * m.nx + i];
      if (h < lo) lo = h;
    }
    return lo;
  }

  /**
   * Altura máxima de la ropa en un punto (montañas y suelo físico). Interpolación
   * bilineal entre centros de celda: las montañas recortadas forman rampas suaves,
   * no escalones. Sigue siendo segura: cada celda ya mira a sus vecinas.
   */
  ceilAt(x, z) {
    const m = this._ceilMap;
    if (!m) return this.H - 1.2;
    const fx = (x - m.x0) / m.C - 0.5, fz = (z - m.z0) / m.C - 0.5;
    const i0 = Math.floor(fx), j0 = Math.floor(fz), tx = fx - i0, tz = fz - j0;
    const cl = (i, j) => m.v[Math.max(0, Math.min(m.nz - 1, j)) * m.nx + Math.max(0, Math.min(m.nx - 1, i))];
    const a = cl(i0, j0), b = cl(i0 + 1, j0), c = cl(i0, j0 + 1), d = cl(i0 + 1, j0 + 1);
    return (a + (b - a) * tx) + ((c + (d - c) * tx) - (a + (b - a) * tx)) * tz;
  }

  /** Techo real para la cabeza/cámara: lo más bajo que cuelga en un radio r alrededor de (x, z). */
  headAt(x, z, r = 0.35) {
    const m = this._ceilMap;
    if (!m) return this.H;
    const i0 = Math.max(0, Math.floor((x - r - m.x0) / m.C)), i1 = Math.min(m.nx - 1, Math.floor((x + r - m.x0) / m.C));
    const j0 = Math.max(0, Math.floor((z - r - m.z0) / m.C)), j1 = Math.min(m.nz - 1, Math.floor((z + r - m.z0) / m.C));
    let lo = this.H;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const h = m.ob[j * m.nx + i]; if (h < lo) lo = h; }
    return lo;
  }

  /** Las montañas más altas que un robot se rodean (se recalcula como mucho cada 2 s). */
  _refreshNav(force = false) {
    if (!force && this.time - this._navT < 2 && this._navT > 0) return;
    this._navT = this.time || 1e-3;
    const regions = [];
    for (const v of this.piles.views.values()) {
      // las montañas se juzgan por su forma visible (una vaciada tarda en bajar)
      if (v.type !== 'mound' && v.pile.count <= 0) continue;
      if (v.type === 'mound') { if (v.mound.f > 0 && v.mound.peak() > 0.9) {
        const mo = v.mound, R = mo.radius(), P = mo.peak();
        // radio interior seguro: con el lóbulo más estrecho (≥0,79) la altura supera 0,9 m
        // (los recortes de techo nunca bajan de 0,6 salvo junto a zonas de paso, que se liberan aparte)
        const rin = P > 1.2 ? 0.79 * R * Math.sqrt(Math.max(0, 1 - Math.pow(1.2 / P, 1 / 0.85))) : 0;
        regions.push({ x: mo.x, z: mo.z, r: R * 1.2 + 0.5, rin, h: (x, z) => mo.heightAt(x, z) });
      } }
      else regions.push({ x: v.pile.x, z: v.pile.z, r: this.sim.pileRadius(v.pile) * 1.6 + 0.5 });
    }
    this.nav.refreshDynamic((x, z) => this.piles.heightAt(x, z), 0.9, this._navKeep, regions);
  }

  // ------------------------------------------------------------- consultas
  heightAt(x, z) { return this.piles.heightAt(x, z); }

  _physHeight(x, z) {
    const h = this.piles.heightAt(x, z);
    const out = this._ph || (this._ph = { h: 0, onMound: false, n: new THREE.Vector3() });
    out.h = h; out.onMound = h > 0.01;
    const m = out.onMound ? this.piles.moundAt(x, z) : null;
    if (m) m.normalAt(x, z, out.n); else out.n.set(0, 1, 0);
    return out;
  }

  /** Colisiones para el jugador (las máquinas inactivas no bloquean). */
  solidColliders() {
    return this.colliders.filter((c) => !c.activeOnly || c.ref.active);
  }

  setDoor(open) { this.doorTarget = open ? 1 : 0; }
  setAlarm(on) { this.alarm = on; }

  _machineAppear(m) {
    const p = m.root.position;
    this.fx.spark.emit({ x: p.x, y: 1.5, z: p.z, count: 120, spread: [1.2, 1.2, 1.2], vel: [0, 2, 0], velSpread: 3, life: 1.6, size: 0.25, sizeEnd: 0.02, palette: ['#ffd23f', '#4fc3ff', '#ffffff'], gravity: 2 });
    this.fx.confetti.burst(p.x, 3, p.z, 120, 5);
    this.onEvent?.('machineAppear', m);
  }

  // ------------------------------------------------------------- bucle
  update(dt, camera, player) {
    this.time += dt;
    const sim = this.sim;
    const cam = camera.position;
    this.piles.sync(dt, cam, true);
    this.floorCover.update(dt, cam);
    this.physics.update(dt);
    // máquinas
    const near = (m, d = 5.2) => {
      const p = m.root.position;
      if (player && Math.hypot(player.x - p.x, player.z - p.z) < d) return true;
      for (const r of sim.robots) if (Math.hypot(r.x - p.x, r.z - p.z) < 3.6 && r.state === 'act') return true;
      return false;
    };
    for (let i = 0; i < this.washers.length; i++) this.washers[i].update(dt, sim.washers[i], near(this.washers[i]));
    this.conveyor.update(dt, sim);
    this.carrier.update(dt, sim.usingCarrier && player?.ridingVehicle);
    this.foam.update(dt);
    this.ranking.update(dt);
    // robots
    const seen = new Set();
    for (const r of sim.robots) {
      seen.add(r.id);
      let v = this.robotViews.get(r.id);
      if (!v) { v = new RobotView({ group: this.group, sim }, r); this.robotViews.set(r.id, v); this.onEvent?.('robotSpawn', r); this.fx.spark.emit({ x: r.x, y: 1, z: r.z, count: 60, spread: [0.5, 1, 0.5], velSpread: 2.5, life: 1, size: 0.2, sizeEnd: 0, palette: ['#4fc3ff', '#ff5c8a', '#ffffff'] }); }
      v.update(dt, r, (x, z) => this.piles.heightAt(x, z));
    }
    for (const [id, v] of this.robotViews) if (!seen.has(id)) { const p = v.root.position; this.fx.spark.emit({ x: p.x, y: 1, z: p.z, count: 50, spread: [0.5, 1, 0.5], velSpread: 2, life: 0.8, size: 0.2, sizeEnd: 0, color: '#ff5c8a' }); v.dispose(); this.robotViews.delete(id); }
    // puerta del muelle y alarma
    this.doorOpen += Math.sign(this.doorTarget - this.doorOpen) * Math.min(Math.abs(this.doorTarget - this.doorOpen), dt * 0.45);
    const o = this.doorOpen;
    this.door.scale.y = Math.max(0.02, 1 - o);
    this.door.position.y = DOOR_H - (DOOR_H * (1 - o)) / 2;
    for (const [k, b] of this.beacons.entries()) {
      const on = this.alarm ? (Math.sin(this.time * 12 + k * PI) > 0 ? 1 : 0) : 0;
      b.mat.emissiveIntensity = 0.3 + on * 6;
      b.light.intensity = on * 120;
    }
    // elementos animados de la decoración
    for (const a of this.animated) {
      switch (a.type) {
        case 'fan': a.obj.rotation.z += dt * a.speed; break;
        case 'fanY': a.obj.rotation.z += dt * a.speed; break;
        case 'holo': a.obj.rotation.z += dt * a.speed; a.obj.position.y = a.base + Math.sin(this.time * a.speed) * 0.15; break;
        case 'flame': { const s = 0.85 + Math.sin(this.time * 13 + a.seed) * 0.1 + Math.sin(this.time * 31 + a.seed * 2) * 0.06; a.obj.scale.set(1, s, 1); break; }
        case 'flicker': a.obj.intensity = a.base * (0.8 + Math.sin(this.time * 11 + a.seed) * 0.1 + Math.sin(this.time * 23 + a.seed) * 0.08); break;
        case 'lava': if (a.obj.material.emissiveIntensity) a.obj.material.emissiveIntensity = 2.6 + Math.sin(this.time * 1.5) * 0.6; break;
        case 'clock': { const d = new Date(); a.obj.getObjectByName('hour').rotation.z = -((d.getHours() % 12) / 12 + d.getMinutes() / 720) * PI * 2; a.obj.getObjectByName('min').rotation.z = -(d.getMinutes() / 60) * PI * 2; break; }
        default: break;
      }
    }
    // partículas ambientales
    const fx = this.fx;
    for (const f of this.fireSources) if (Math.random() < dt * 4 && f.distanceToSquared(cam) < 1600) fx.spark.emit({ x: f.x, y: f.y, z: f.z, count: 1, vel: [0, 1.2, 0], velSpread: 0.25, life: 0.8, size: 0.12, sizeEnd: 0.02, color: '#ff9a3c' });
    if (this.smokeStacks) for (const s of this.smokeStacks) if (Math.random() < dt * 3) fx.smoke.emit({ x: s.x, y: s.y, z: s.z, count: 1, vel: [1, 2, 0], velSpread: 0.5, life: 8, size: 4, sizeEnd: 14, alpha: 0.35, color: '#6a6460', drag: 0.1 });
    if (this.snowing && Math.random() < dt * 25) fx.dust.emit({ x: cam.x + (Math.random() - 0.5) * 60, y: 14, z: -this.D / 2 - 4 - Math.random() * 30, count: 2, vel: [3, -2.5, 1], velSpread: 0.6, life: 6, size: 0.12, alpha: 0.9, color: '#ffffff', drag: 0.1 });
    if (this.ashFalling && Math.random() < dt * 10) fx.dust.emit({ x: cam.x + (Math.random() - 0.5) * 30, y: this.H - 1, z: cam.z + (Math.random() - 0.5) * 30, count: 1, vel: [0, -0.4, 0], velSpread: 0.3, life: 10, size: 0.06, alpha: 0.8, color: '#ff8a3a', drag: 0.2 });
  }

  dispose() {
    this.r.scene.remove(this.group);
    for (const v of this.robotViews.values()) v.dispose();
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of ms) { for (const k of ['map', 'normalMap', 'roughnessMap', 'emissiveMap']) if (m[k] && !m[k].userData?.shared) m[k].dispose?.(); }
      }
    });
    this.piles.dispose(); this.floorCover.dispose(); this.physics.dispose(); this.minis.dispose(); this.conveyor.dispose(); this.carrier.dispose(); this.foam.dispose(); this.ranking.dispose();
    this.r.scene.fog = null;
  }
}
