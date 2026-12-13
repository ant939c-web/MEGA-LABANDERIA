// Los 10 ambientes visuales. Cada tema define materiales, iluminación,
// exterior y una función de decoración propia.
import * as THREE from 'three';
import * as T from '../render/textures.js';
import { M, box, cyl, sphere, sign, neonText, plant, palm, barrel, crate, fluorescent, chandelier, torch, fan, pipeRun, banner, vending, clock, poster } from './props.js';

const PI = Math.PI;

function wallPositions(ctx, step, inset = 0.3, skipDock = true) {
  // puntos a lo largo de los 4 muros (para colocar lámparas, antorchas...)
  const { W, D, level } = ctx;
  const out = [];
  for (let x = -W / 2 + step / 2; x < W / 2; x += step) {
    if (!(skipDock && Math.abs(x - level.dockX) < 7)) out.push({ x, z: -D / 2 + inset, ry: 0 });
    out.push({ x, z: D / 2 - inset, ry: PI });
  }
  for (let z = -D / 2 + step / 2; z < D / 2; z += step) {
    out.push({ x: -W / 2 + inset, z, ry: PI / 2 });
    out.push({ x: W / 2 - inset, z, ry: -PI / 2 });
  }
  return out;
}

function ceilingGrid(ctx, sx, sz, fn) {
  const { W, D } = ctx;
  for (let x = -W / 2 + sx / 2; x < W / 2; x += sx) for (let z = -D / 2 + sz / 2; z < D / 2; z += sz) fn(x, z);
}

function mainSign(ctx, text, opts) {
  const { D, H, level } = ctx;
  const s = sign(text, { w: 14, h: 2.2, ...opts });
  s.position.set(level.dockX > 0 ? -6 : 6, H - 2.2, -D / 2 + 0.12);
  ctx.group.add(s);
}

function windows(ctx, { color = '#bfe4ff', intensity = 1.2, w = 3.5, h = 2.4, y = 5.5, every = 9, frame = M.darkSteel() } = {}) {
  const pts = wallPositions(ctx, every, 0.05).filter((p) => Math.abs(p.z) < ctx.D / 2 - 0.01 || Math.abs(p.x - ctx.level.dockX) > 8);
  for (const p of pts) {
    const g = new THREE.Group();
    g.add(box(w, h, 0.05, M.emissive(color, intensity), { cast: false }));
    g.add(box(w + 0.25, 0.15, 0.2, frame, { y: h / 2 }));
    g.add(box(w + 0.25, 0.15, 0.2, frame, { y: -h / 2 }));
    g.add(box(0.1, h, 0.2, frame, { x: 0 }));
    g.position.set(p.x, y, p.z); g.rotation.y = p.ry;
    ctx.group.add(g);
  }
}

export const THEMES = {
  // ------------------------------------------------------------------ 1
  barrio: {
    floor: () => T.concrete('#8d8a84', 1), floorRepeat: 10,
    wall: () => T.brick('#8e3b2a', '#c2b59f', 4), wallRepeat: 6,
    ceiling: '#2d2f33', ceilingPaint: '#8a8f96', ceilingStyle: 'deck', ceilingBounce: 0.22, trim: '#2b6cb0',
    fog: ['#262626', 40, 140], bg: '#9fc4e8',
    hemi: ['#fff6e5', '#3a3530', 0.55], sun: ['#ffe2b8', 2.2, [30, 60, 20]],
    exposure: 1.05, bloom: [0.35, 0.85],
    lampColor: '#f2fbff',
    machine: { body: '#e9ecef', panel: '#2b2f36', accent: '#2b6cb0', trim: 'steel', glow: '#4fc3ff' },
    ground: () => T.asphalt(14), exterior: 'city',
    decor(ctx) {
      const { W, D, H, group, lights } = ctx;
      ceilingGrid(ctx, 8, 7, (x, z) => { const f = fluorescent(2.4); f.position.set(x, H - 0.4, z); group.add(f); });
      lights.point('#fff1dc', 30, [[-W / 4, H - 1.5, 0], [W / 4, H - 1.5, 0], [0, H - 1.5, D / 4], [0, H - 1.5, -D / 4]]);
      mainSign(ctx, 'MEGA LAVANDERÍA', { bg: '#2b6cb0', fg: '#ffffff', accent: '#ffd23f', glow: 0.4, sub: 'DESDE 1987 · ABIERTO 24 H' });
      windows(ctx, { color: '#cfe8ff', intensity: 1.5, every: 10 });
      const c = clock(); c.position.set(0, H - 3, D / 2 - 0.1); c.rotation.y = PI; group.add(c); ctx.animated.push({ type: 'clock', obj: c });
      const vm = vending('#c0392b'); vm.position.set(W / 2 - 1, 0, D / 2 - 6); vm.rotation.y = -PI / 2; group.add(vm); ctx.solid(W / 2 - 1, D / 2 - 6, 1, 1.3);
      for (const [x, z] of [[-W / 2 + 1.2, -D / 2 + 1.5], [W / 2 - 1.2, D / 2 - 1.2]]) { const p = plant(1.3); p.position.set(x, 0, z); group.add(p); ctx.solid(x, z, 0.5, 0.5); }
      for (let i = 0; i < 4; i++) { const p = poster(['¡NO MEZCLES COLORES!', 'USA DETERGENTE', 'SEPARA BLANCOS', 'TRABAJA SEGURO'][i], [['#e63946', '#fff'], ['#2a9d8f', '#fff'], ['#f4a261', '#111'], ['#264653', '#ffd23f']][i]); p.position.set(-W / 2 + 0.08, 3.2, -10 + i * 7); p.rotation.y = PI / 2; group.add(p); }
      group.add(pipeRun([[W / 2 - 0.4, H - 1, -D / 2 + 1], [W / 2 - 0.4, H - 1, D / 2 - 1]], 0.18, M.copper()));
      group.add(pipeRun([[W / 2 - 0.8, H - 1.4, -D / 2 + 1], [W / 2 - 0.8, H - 1.4, D / 2 - 1]], 0.12, M.steel()));
      for (let i = 0; i < 3; i++) { const b = crate(1.1); b.position.set(-W / 2 + 1.2, 0, D / 2 - 2 - i * 1.3); group.add(b); }
      ctx.solid(-W / 2 + 1.2, D / 2 - 3.3, 0.6, 2.1);
    },
  },
  // ------------------------------------------------------------------ 2
  hotel: { bright: true,
    floor: () => T.tiles('#f1ece2', '#b9a98a', 6, 21, { marble: true, alt: '#e3d8c4', gloss: true }), floorRepeat: 5,
    wall: () => T.plaster('#efe2c8', 22), wallRepeat: 6,
    ceiling: '#f3ead7', ceilingBounce: 0.32, trim: '#c9a227',
    fog: ['#3a2f22', 50, 160], bg: '#f5d6a8',
    hemi: ['#fff3dc', '#7a6248', 0.7], sun: ['#ffd9a0', 2.0, [-40, 55, 25]],
    exposure: 1.0, bloom: [0.55, 0.8],
    lampColor: '#ffd89c',
    machine: { body: '#f6f1e7', panel: '#3b2f22', accent: '#c9a227', trim: 'gold', glow: '#ffcf6b' },
    ground: () => T.tiles('#d8cbb3', '#a89880', 3, 23), exterior: 'garden',
    decor(ctx) {
      const { W, D, H, group, lights } = ctx;
      ceilingGrid(ctx, 14, 13, (x, z) => { const c = chandelier(); c.position.set(x, H - 2.2, z); group.add(c); });
      lights.point('#ffd28a', 40, [[-14, H - 2.5, -6], [14, H - 2.5, -6], [-14, H - 2.5, 12], [14, H - 2.5, 12], [0, H - 2.5, 3]]);
      // columnas de mármol con capiteles dorados
      for (const x of [-20, 20]) for (const z of [-20, 18]) {
        group.add(cyl(0.55, 0.6, H, M.color('#f3eee5', 0.2), { x, y: H / 2, z, seg: 24 }));
        group.add(box(1.5, 0.35, 1.5, M.gold(), { x, y: H - 0.2, z }));
        group.add(box(1.5, 0.35, 1.5, M.gold(), { x, y: 0.18, z }));
        ctx.solid(x, z, 0.75, 0.75);
      }
      // alfombra roja central
      const carpet = T.carpet('#7a1f2b', '#d4a63a', 15);
      const cm = new THREE.MeshStandardMaterial({ map: carpet.map, normalMap: carpet.normalMap, roughness: 1 });
      const rug = new THREE.Mesh(new THREE.PlaneGeometry(4, 18), cm); rug.rotation.x = -PI / 2; rug.position.set(0, 0.012, 14); rug.receiveShadow = true; group.add(rug);
      mainSign(ctx, 'GRAN PALACIO', { bg: '#3b2f22', fg: '#e8c060', accent: '#c9a227', glow: 0.3, sub: '★★★★★  LAVANDERÍA REAL' });
      windows(ctx, { color: '#ffe9c2', intensity: 1.6, every: 8, frame: M.gold() });
      // cuadros
      for (let i = 0; i < 4; i++) { const p = sign('🖼', { w: 2.2, h: 1.6, bg: ['#24543a', '#5b2a3a', '#2b3d63', '#6b4b1d'][i], fg: '#e8c060' }); p.position.set(W / 2 - 0.08, 4, -12 + i * 8); p.rotation.y = -PI / 2; group.add(p); }
      for (const [x, z] of [[-W / 2 + 1.5, D / 2 - 1.5], [W / 2 - 1.5, D / 2 - 1.5], [-W / 2 + 1.5, 6], [W / 2 - 1.5, 6]]) { const p = plant(1.6, M.gold()); p.position.set(x, 0, z); group.add(p); ctx.solid(x, z, 0.6, 0.6); }
      // carritos de equipaje dorados
      for (const x of [-8, 8]) {
        const g = new THREE.Group();
        g.add(box(1.4, 0.1, 0.8, M.gold(), { y: 0.35 }));
        for (const s of [-1, 1]) g.add(cyl(0.03, 0.03, 1.8, M.gold(), { x: s * 0.65, y: 1.25 }));
        g.add(cyl(0.03, 0.03, 1.3, M.gold(), { y: 2.15, rz: PI / 2 }));
        g.add(box(0.6, 0.5, 0.5, M.color('#5b2a3a', 0.5), { x: -0.3, y: 0.65 }));
        g.add(box(0.5, 0.7, 0.45, M.color('#24543a', 0.5), { x: 0.35, y: 0.75 }));
        g.position.set(x, 0, D / 2 - 2.5); group.add(g); ctx.solid(x, D / 2 - 2.5, 0.8, 0.5);
      }
    },
  },
  // ------------------------------------------------------------------ 3
  hospital: { bright: true,
    floor: () => T.tiles('#e9eef0', '#b5c2c7', 10, 31, { alt: '#dce6ea', gloss: true }), floorRepeat: 6,
    wall: () => T.tiles('#f4f8f9', '#cfd9dc', 8, 32), wallRepeat: 4,
    ceiling: '#eef3f5', ceilingBounce: 0.3, trim: '#2fb3a5',
    fog: ['#cfe3e8', 60, 170], bg: '#dff3ff',
    hemi: ['#f2fbff', '#9fb7bf', 0.85], sun: ['#ffffff', 1.8, [25, 60, -30]],
    exposure: 1.0, bloom: [0.3, 0.9],
    lampColor: '#ffffff',
    machine: { body: '#ffffff', panel: '#16424a', accent: '#2fb3a5', trim: 'steel', glow: '#5ef2df' },
    ground: () => T.concrete('#b7bcbf', 33), exterior: 'city',
    decor(ctx) {
      const { W, D, H, group, lights } = ctx;
      ceilingGrid(ctx, 6, 6, (x, z) => { const p = box(1.2, 0.05, 1.2, M.emissive('#ffffff', 2.2), { y: H - 0.03, x, z, cast: false }); group.add(p); });
      lights.point('#ffffff', 30, [[-15, H - 1, 0], [15, H - 1, 0], [0, H - 1, 12], [0, H - 1, -12]]);
      // franja de color en las paredes
      for (const p of [[0, -D / 2 + 0.06, 0, W], [0, D / 2 - 0.06, PI, W], [-W / 2 + 0.06, 0, PI / 2, D], [W / 2 - 0.06, 0, -PI / 2, D]]) {
        const s = box(p[3], 0.35, 0.04, M.color('#2fb3a5', 0.4), { x: p[0], y: 1.2, z: p[1], ry: p[2], cast: false }); group.add(s);
      }
      mainSign(ctx, 'HOSPITAL CENTRAL', { bg: '#ffffff', fg: '#16424a', accent: '#e63946', glow: 0.2, sub: '✚ LAVANDERÍA ESTÉRIL ✚' });
      windows(ctx, { color: '#e8f7ff', intensity: 1.8, every: 8 });
      for (let i = 0; i < 3; i++) { const c = sign('✚', { w: 1.2, h: 1.2, bg: '#ffffff', fg: '#e63946' }); c.position.set(-W / 2 + 0.07, 4, -12 + i * 12); c.rotation.y = PI / 2; group.add(c); }
      // cortinas de plástico y camillas
      for (let i = 0; i < 3; i++) {
        const g = new THREE.Group();
        g.add(box(2.2, 0.1, 0.9, M.steel(), { y: 0.8 }));
        g.add(box(2.0, 0.12, 0.8, M.color('#bfe3f0', 0.6), { y: 0.9 }));
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(cyl(0.03, 0.03, 0.8, M.steel(), { x: sx * 1, y: 0.4, z: sz * 0.4 }));
        g.position.set(W / 2 - 2, 0, -D / 2 + 3 + i * 2.2); group.add(g); ctx.solid(W / 2 - 2, -D / 2 + 3 + i * 2.2, 1.1, 0.5);
      }
      group.add(pipeRun([[-W / 2 + 0.4, H - 0.8, -D / 2 + 1], [-W / 2 + 0.4, H - 0.8, D / 2 - 1]], 0.14, M.color('#2fb3a5', 0.4, 0.3)));
    },
  },
  // ------------------------------------------------------------------ 4
  fabrica: {
    floor: () => T.metalPlate('#7d8389', 41), floorRepeat: 14,
    wall: () => T.paintedMetal('#5b6470', 42, 0.6), wallRepeat: 10,
    ceiling: '#1c1f24', ceilingPaint: '#6c727a', ceilingStyle: 'deck', ceilingBounce: 0.2, trim: '#f2c200',
    fog: ['#2b2218', 30, 120], bg: '#6d6a66',
    hemi: ['#ffd9a0', '#4a3f36', 0.62], sun: ['#ffb366', 2.6, [40, 50, 10]],
    exposure: 1.1, bloom: [0.5, 0.82],
    lampColor: '#ffb24d',
    machine: { body: '#ffb400', panel: '#22252b', accent: '#111111', trim: 'darkSteel', glow: '#ffae00' },
    ground: () => T.concrete('#6e6a64', 43), exterior: 'industrial',
    decor(ctx) {
      const { W, D, H, group, lights } = ctx;
      // lámparas de sodio colgantes
      ceilingGrid(ctx, 12, 12, (x, z) => {
        const g = new THREE.Group();
        g.add(cyl(0.02, 0.02, 3, M.darkSteel(), { y: 1.5 }));
        g.add(cyl(0.2, 0.9, 0.6, M.darkSteel(), { y: 0, open: true }));
        g.add(sphere(0.25, M.emissive('#ffb24d', 5), { y: -0.1 }));
        g.position.set(x, H - 3.5, z); group.add(g);
      });
      lights.point('#ffb24d', 45, [[-20, H - 4, -8], [10, H - 4, -8], [-20, H - 4, 10], [10, H - 4, 10], [28, H - 4, 0]]);
      // cerchas del techo
      for (let x = -W / 2 + 6; x < W / 2; x += 8) {
        group.add(box(0.3, 0.6, D, M.darkSteel(), { x, y: H - 0.6 }));
        for (let z = -D / 2 + 2; z < D / 2; z += 4) group.add(box(0.12, 1.4, 0.12, M.darkSteel(), { x, y: H - 1.4, z, cast: false }));
      }
      // pasarela elevada
      const cw = box(W - 4, 0.15, 2, M.color('#6b7079', 0.5, 0.7), { y: 6, z: D / 2 - 1.2 }); group.add(cw);
      for (let x = -W / 2 + 3; x < W / 2 - 2; x += 6) group.add(cyl(0.1, 0.1, 6, M.hazard(), { x, y: 3, z: D / 2 - 2.1 }));
      group.add(box(W - 4, 0.06, 0.06, M.color('#f2c200', 0.5), { y: 7, z: D / 2 - 2.2 }));
      // tuberías gruesas y ventiladores
      group.add(pipeRun([[-W / 2 + 0.6, 2, -D / 2 + 1], [-W / 2 + 0.6, 9, -D / 2 + 1], [-W / 2 + 0.6, 12, 0], [-W / 2 + 0.6, 12, D / 2 - 1]], 0.4, M.copper()));
      group.add(pipeRun([[W / 2 - 0.6, 1, D / 2 - 1], [W / 2 - 0.6, 11, D / 2 - 1], [W / 2 - 0.6, 11, -D / 2 + 1]], 0.3, M.steel()));
      for (const z of [-12, 4]) { const f = fan(2); f.position.set(W / 2 - 0.3, 9, z); f.rotation.y = -PI / 2; f.userData.dynamic = true; group.add(f); ctx.animated.push({ type: 'fan', obj: f.getObjectByName('rotor'), speed: 6 }); }
      mainSign(ctx, 'FÁBRICA DE LAVADO Nº4', { bg: '#111', fg: '#f2c200', accent: '#f2c200', glow: 0.3, sub: '⚠ ZONA INDUSTRIAL · USE CASCO ⚠' });
      for (let i = 0; i < 6; i++) { const b = barrel(['#2c5aa0', '#a02c2c', '#2ca05a'][i % 3]); b.position.set(-W / 2 + 1.2 + (i % 3) * 1, 0, D / 2 - 1.2 - Math.floor(i / 3) * 1); group.add(b); }
      ctx.solid(-W / 2 + 2.2, D / 2 - 1.7, 1.6, 1.1);
      // franjas de peligro en el suelo alrededor del muelle
      const hz = box(10, 0.02, 0.4, M.hazard(), { x: ctx.level.dockX, y: 0.011, z: -D / 2 + 0.5, cast: false }); group.add(hz);
    },
  },
  // ------------------------------------------------------------------ 5
  polar: { bright: true,
    floor: () => T.ice('#cfeaff', 51), floorRepeat: 8,
    wall: () => T.paintedMetal('#dfe8f0', 52, 0.15), wallRepeat: 8,
    ceiling: '#9fb3c4', ceilingStyle: 'deck', ceilingBounce: 0.26, trim: '#ff4d4d',
    fog: ['#bcd6ea', 40, 150], bg: '#c9ddee',
    hemi: ['#d8ecff', '#6a87a3', 0.8], sun: ['#e6f2ff', 1.7, [-30, 40, -40]],
    exposure: 1.0, bloom: [0.45, 0.85],
    lampColor: '#dff3ff',
    machine: { body: '#f0f6fb', panel: '#16324d', accent: '#ff4d4d', trim: 'steel', glow: '#7fd6ff' },
    ground: () => T.snow(53), exterior: 'snow',
    decor(ctx) {
      const { W, D, H, group, lights } = ctx;
      ceilingGrid(ctx, 8, 8, (x, z) => { const f = fluorescent(2.4); f.position.set(x, H - 0.4, z); group.add(f); });
      lights.point('#ffffff', 25, [[-15, H - 1.5, 0], [15, H - 1.5, 0], [0, H - 1.5, 14]]);
      // estufas incandescentes
      const heaterPos = [[-W / 2 + 0.6, -4], [-W / 2 + 0.6, 12], [W / 2 - 0.6, -18], [W / 2 - 0.6, 18]];
      for (const [x, z] of heaterPos) {
        const g = new THREE.Group();
        g.add(box(0.5, 1.6, 2.4, M.darkSteel(), { y: 0.9 }));
        for (let i = 0; i < 5; i++) g.add(cyl(0.05, 0.05, 2.2, M.emissive('#ff5a1f', 4), { y: 0.6 + i * 0.22, x: Math.sign(-x) * 0.27, rx: PI / 2 }));
        g.position.set(x, 0, z); group.add(g); ctx.solid(x, z, 0.3, 1.2);
      }
      lights.point('#ff6a2a', 12, heaterPos.map(([x, z]) => [x * 0.95, 1.2, z]), 8);
      // carámbanos en los bordes del techo
      const ice = M.color('#cfefff', 0.05, 0.1);
      for (let x = -W / 2 + 1; x < W / 2; x += 1.3) for (const z of [-D / 2 + 0.3, D / 2 - 0.3]) {
        const c = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.5 + ((x * 7) % 1 + 1) * 0.4, 6), ice); c.rotation.x = PI; c.position.set(x, H - 0.4, z); group.add(c);
      }
      // nieve acumulada junto al muelle
      const snowMat = new THREE.MeshStandardMaterial({ ...T.snow(53), roughness: 0.8 });
      for (let i = 0; i < 6; i++) { const s = new THREE.Mesh(new THREE.SphereGeometry(1.2, 12, 8, 0, PI * 2, 0, PI / 2), snowMat); s.scale.set(1.4, 0.4, 1); s.position.set(ctx.level.dockX + (i < 3 ? -6 : 6) + (i % 3) * 0.8 * (i < 3 ? -1 : 1), 0, -D / 2 + 1 + (i % 3)); s.receiveShadow = true; group.add(s); }
      mainSign(ctx, 'ESTACIÓN POLAR · LAVANDERÍA', { bg: '#16324d', fg: '#e8f6ff', accent: '#ff4d4d', glow: 0.4, sub: 'TEMPERATURA EXTERIOR: -40 °C' });
      windows(ctx, { color: '#e6f4ff', intensity: 2.2, every: 10 });
    },
  },
  // ------------------------------------------------------------------ 6
  tropical: {
    floor: () => T.wood('#b07a45', 61, 8), floorRepeat: 8,
    wall: () => T.bamboo('#c9a55a', 62), wallRepeat: 6,
    ceiling: '#7a5a34', ceilingStyle: 'wood', ceilingBounce: 0.2, trim: '#ff7a59',
    fog: ['#9fd6e8', 60, 200], bg: '#7fd0ff',
    hemi: ['#fff1c9', '#5a8a4a', 0.95], sun: ['#fff0c0', 3.0, [40, 70, 30]],
    exposure: 1.0, bloom: [0.35, 0.88], openWalls: true,
    lampColor: '#ffe7b0',
    machine: { body: '#ffffff', panel: '#1d5c63', accent: '#ff7a59', trim: 'steel', glow: '#66ffd1' },
    ground: () => T.concrete('#e3cf9a', 63), exterior: 'beach',
    decor(ctx) {
      const { W, D, H, group, lights } = ctx;
      lights.point('#ffe0a0', 20, [[-15, H - 2, 0], [15, H - 2, 0]]);
      // vigas de madera y ventiladores de techo
      for (let x = -W / 2 + 4; x < W / 2; x += 8) group.add(box(0.4, 0.5, D, M.woodDark(), { x, y: H - 0.5 }));
      for (const [x, z] of [[-12, -4], [12, -4], [-12, 12], [12, 12]]) {
        const f = fan(1.4); f.rotation.x = -PI / 2; f.position.set(x, H - 1.3, z); f.userData.dynamic = true; group.add(f);
        ctx.animated.push({ type: 'fanY', obj: f.getObjectByName('rotor'), speed: 3 });
      }
      for (const [x, z, s] of [[-W / 2 + 2, D / 2 - 2, 1.6], [W / 2 - 2, D / 2 - 2, 1.6], [W / 2 - 2, -D / 2 + 2, 1.4], [-W / 2 + 2, -D / 2 + 2, 1.4]]) {
        const p = plant(s); p.position.set(x, 0, z); group.add(p); ctx.solid(x, z, 0.6, 0.6);
      }
      // tablas de surf en la pared
      for (let i = 0; i < 4; i++) {
        const s = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 2, 4, 12), M.color(['#ff7a59', '#2ec4b6', '#ffd166', '#ef476f'][i], 0.3, 0.1));
        s.scale.z = 0.25; s.position.set(W / 2 - 0.2, 2.2, 10 + i * 1.2); s.rotation.y = PI / 2; group.add(s);
      }
      mainSign(ctx, 'LAVANDERÍA TROPICAL', { bg: '#1d5c63', fg: '#ffd166', accent: '#ff7a59', glow: 0.3, sub: '🌴 SOL · ARENA · ROPA LIMPIA 🌴' });
    },
  },
  // ------------------------------------------------------------------ 7
  espacial: {
    floor: () => T.scifiPanel('#2a3140', '#00e5ff', 71), floorRepeat: 8,
    wall: () => T.scifiPanel('#323a4b', '#ff3cac', 72), wallRepeat: 5,
    ceiling: '#141821', ceilingPaint: '#3a4252', ceilingBounce: 0.14, trim: '#00e5ff',
    fog: ['#05070d', 40, 160], bg: '#02030a',
    hemi: ['#a9c8ff', '#140a20', 0.5], sun: ['#cfe0ff', 1.8, [-20, 60, 30]],
    exposure: 1.1, bloom: [0.9, 0.7],
    lampColor: '#9ff3ff',
    machine: { body: '#e8eef6', panel: '#0d1220', accent: '#00e5ff', trim: 'chrome', glow: '#00e5ff' },
    ground: () => T.scifiPanel('#1c2230', '#3a7bff', 73), exterior: 'space',
    decor(ctx) {
      const { W, D, H, group, lights } = ctx;
      // tiras de luz en el suelo y el techo
      for (let x = -W / 2 + 4; x < W / 2; x += 8) {
        group.add(box(0.12, 0.02, D - 2, M.emissive('#00e5ff', 3), { x, y: 0.012, cast: false }));
        group.add(box(0.25, 0.05, D - 2, M.emissive('#9ff3ff', 2.5), { x, y: H - 0.05, cast: false }));
      }
      lights.point('#7fd8ff', 35, [[-15, H - 2, 0], [15, H - 2, 0], [0, H - 2, -15], [0, H - 2, 15]]);
      lights.point('#ff3cac', 20, [[0, 3, 4]], 10);
      // anillos holográficos
      for (const [x, z] of [[0, 4]]) {
        for (let i = 0; i < 3; i++) {
          const r = new THREE.Mesh(new THREE.TorusGeometry(1.2 + i * 0.5, 0.03, 8, 64), new THREE.MeshBasicMaterial({ color: new THREE.Color('#00e5ff').multiplyScalar(3), transparent: true, opacity: 0.7, toneMapped: false }));
          r.position.set(x, 4 + i * 0.6, z); r.rotation.x = PI / 2; r.userData.dynamic = true; group.add(r);
          ctx.animated.push({ type: 'holo', obj: r, speed: 0.6 + i * 0.4, base: 4 + i * 0.6 });
        }
      }
      // ojos de buey con vista al espacio
      for (const p of wallPositions(ctx, 10, 0.06)) {
        const g = new THREE.Group();
        g.add(new THREE.Mesh(new THREE.CircleGeometry(1.4, 40), new THREE.MeshBasicMaterial({ color: '#050815' })));
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.15, 10, 40), M.chrome()); g.add(ring);
        for (let i = 0; i < 12; i++) { const s = sphere(0.02 + Math.random() * 0.02, M.emissive('#ffffff', 3), { x: (Math.random() - 0.5) * 2, y: (Math.random() - 0.5) * 2, z: 0.01, seg: 4 }); g.add(s); }
        g.position.set(p.x, 6.5, p.z); g.rotation.y = p.ry; group.add(g);
      }
      mainSign(ctx, 'ÓRBITA-7 · LAVANDERÍA', { bg: '#0d1220', fg: '#00e5ff', accent: '#ff3cac', glow: 0.8, sub: 'GRAVEDAD ARTIFICIAL · 1 G' });
    },
  },
  // ------------------------------------------------------------------ 8
  castillo: {
    floor: () => T.stone('#6f6a62', 81), floorRepeat: 6,
    wall: () => T.stone('#8a8378', 82), wallRepeat: 4,
    ceiling: '#2a2018', ceilingPaint: '#6a4e34', ceilingStyle: 'wood', ceilingBounce: 0.2, trim: '#8b1a1a',
    fog: ['#1a120c', 25, 110], bg: '#4a5a78',
    hemi: ['#ffd6a8', '#3e2e20', 0.5], sun: ['#ffd7a0', 1.8, [30, 45, -20]],
    exposure: 1.15, bloom: [0.6, 0.75],
    lampColor: '#ff9a3c',
    machine: { body: '#7a4b2a', panel: '#2a1a10', accent: '#b5853a', trim: 'brass', glow: '#ffb347' },
    ground: () => T.stone('#5f5a52', 83), exterior: 'castle',
    decor(ctx) {
      const { W, D, H, group, lights } = ctx;
      // vigas de madera
      for (let z = -D / 2 + 4; z < D / 2; z += 7) group.add(box(W, 0.6, 0.5, M.woodDark(), { y: H - 0.4, z }));
      // pilares de piedra
      for (const x of [-12, 12]) for (const z of [-8, 12]) { group.add(box(1.4, H, 1.4, M.color('#7d776e', 0.95), { x, y: H / 2, z })); ctx.solid(x, z, 0.7, 0.7); }
      // antorchas con luz parpadeante
      const tp = wallPositions(ctx, 9, 0.25);
      const flames = [];
      for (const p of tp) {
        const t = torch(); t.position.set(p.x, 3.2, p.z); t.rotation.y = p.ry; t.rotation.x = 0.25; t.userData.dynamic = true; group.add(t);
        flames.push(t);
        ctx.animated.push({ type: 'flame', obj: t.getObjectByName('flame'), seed: Math.random() * 10 });
        ctx.fireSources.push(new THREE.Vector3(p.x, 3.75, p.z));
      }
      const tl = lights.point('#ff8a2a', 28, tp.filter((_, i) => i % 3 === 0).map((p) => [p.x * 0.97, 3.8, p.z * 0.97]), 14);
      for (const l of tl) ctx.animated.push({ type: 'flicker', obj: l, base: l.intensity, seed: Math.random() * 10 });
      // candelabros
      for (const [x, z] of [[-6, 0], [6, 14]]) { const c = chandelier('#ffb347'); c.position.set(x, H - 2.5, z); group.add(c); }
      lights.point('#ffb347', 30, [[-6, H - 3, 0], [6, H - 3, 14]], 22);
      // estandartes
      for (let i = 0; i < 5; i++) { const b = banner(i % 2 ? '#1a3a8b' : '#8b1a1a'); b.position.set(-W / 2 + 0.25, H - 2, -16 + i * 8); b.rotation.y = PI / 2; group.add(b); }
      // armaduras (decorativas)
      for (const z of [D / 2 - 2, D / 2 - 5]) {
        const g = new THREE.Group();
        g.add(cyl(0.3, 0.35, 0.8, M.steel(), { y: 1.4 })); g.add(sphere(0.22, M.steel(), { y: 2.05 }));
        for (const s of [-1, 1]) { g.add(cyl(0.08, 0.08, 0.9, M.steel(), { x: s * 0.42, y: 1.35 })); g.add(cyl(0.1, 0.1, 1.0, M.steel(), { x: s * 0.15, y: 0.5 })); }
        g.add(box(0.6, 0.12, 0.6, M.color('#5a524a'), { y: 0.06 }));
        g.position.set(W / 2 - 1.2, 0, z); g.rotation.y = -PI / 2; group.add(g); ctx.solid(W / 2 - 1.2, z, 0.4, 0.4);
      }
      mainSign(ctx, 'LAVANDERÍA REAL DEL CASTILLO', { bg: '#2a1a10', fg: '#e8b64c', accent: '#8b1a1a', glow: 0.25, sub: 'POR ORDEN DE SU MAJESTAD', font: '900 120px Georgia, serif' });
    },
  },
  // ------------------------------------------------------------------ 9
  neon: {
    floor: () => T.tiles('#1a1c24', '#0c0d12', 8, 91, { gloss: true, alt: '#20222c' }), floorRepeat: 6,
    wall: () => T.concrete('#2a2c36', 92), wallRepeat: 6,
    ceiling: '#0c0d12', ceilingPaint: '#2a2c36', ceilingStyle: 'deck', ceilingBounce: 0.12, trim: '#ff2bd6',
    fog: ['#120a1f', 25, 120], bg: '#0b0716',
    hemi: ['#6a5aff', '#1a0820', 0.35], sun: ['#8a7dff', 1.0, [-30, 50, 20]],
    exposure: 1.2, bloom: [1.0, 0.6],
    lampColor: '#ff2bd6', floorMetal: 0.4, floorRough: 0.12,
    machine: { body: '#1f2230', panel: '#07070c', accent: '#ff2bd6', trim: 'chrome', glow: '#00f0ff' },
    ground: () => T.asphalt(93), exterior: 'neoncity',
    decor(ctx) {
      const { W, D, H, group, lights } = ctx;
      const colors = ['#ff2bd6', '#00f0ff', '#ffe600', '#7cff4f', '#ff5a36'];
      // neones
      const texts = ['LAVA 24H', 'ランドリー', 'NEO-TOKIO', 'SPIN·DRY', 'ゴシゴシ'];
      const wp = wallPositions(ctx, 13, 0.1);
      wp.slice(0, 10).forEach((p, i) => {
        const n = neonText(texts[i % texts.length], colors[i % colors.length], { w: 5, h: 1.3, intensity: 3 });
        n.position.set(p.x, 5.5 + (i % 2) * 1.5, p.z); n.rotation.y = p.ry; group.add(n);
      });
      // tubos de neón en el techo
      for (let i = 0; i < 6; i++) group.add(box(W - 6, 0.06, 0.06, M.emissive(colors[i % colors.length], 4), { y: H - 0.5 - (i % 2) * 0.2, z: -D / 2 + 6 + i * 8, cast: false }));
      lights.point('#ff2bd6', 35, [[-18, 6, -10], [18, 6, 10]], 30);
      lights.point('#00f0ff', 35, [[18, 6, -10], [-18, 6, 10]], 30);
      lights.point('#ffe600', 20, [[0, 6, 0]], 25);
      for (let i = 0; i < 3; i++) { const v = vending(['#1f2230', '#2b1f30', '#1f302b'][i], colors[i]); v.position.set(W / 2 - 1, 0, -6 + i * 1.5); v.rotation.y = -PI / 2; group.add(v); }
      ctx.solid(W / 2 - 1, -4.5, 0.6, 2.3);
      // cables colgando
      for (let i = 0; i < 8; i++) {
        const x = -W / 2 + 4 + i * 7;
        group.add(pipeRun([[x, H, -D / 2 + 2], [x + 1, H - 2.5, 0], [x, H, D / 2 - 2]], 0.04, M.black()));
      }
      mainSign(ctx, 'NEO-TOKIO LAVANDERÍA', { bg: '#07070c', fg: '#ff2bd6', accent: '#00f0ff', glow: 1.2, sub: 'ABIERTO 24 HORAS · NUNCA DORMIMOS' });
    },
  },
  // ------------------------------------------------------------------ 10
  volcan: {
    floor: () => T.basalt('#2b2523', '#ff5a00', 101), floorRepeat: 10,
    wall: () => T.basalt('#3a302b', '#ff3d00', 102), wallRepeat: 6,
    ceiling: '#150f0c', ceilingPaint: '#4a3a32', ceilingStyle: 'deck', ceilingBounce: 0.16, trim: '#e8b64c',
    fog: ['#2a0f05', 40, 170], bg: '#3a1206',
    hemi: ['#ffc09a', '#2a120a', 0.5], sun: ['#ffa860', 2.4, [30, 70, -20]],
    exposure: 1.15, bloom: [0.85, 0.65],
    lampColor: '#ffcf6b',
    machine: { body: '#e8b64c', panel: '#1a0f08', accent: '#ff3d00', trim: 'gold', glow: '#ff7a1a', scale: 1.0 },
    ground: () => T.basalt('#241e1c', '#ff4a00', 103), exterior: 'lava',
    decor(ctx) {
      const { W, D, H, group, lights } = ctx;
      // gigantescos pilares de obsidiana con vetas de lava
      for (const x of [-18, 18]) for (const z of [-26, 20]) {
        group.add(box(2.2, H, 2.2, M.color('#1a1412', 0.3, 0.2), { x, y: H / 2, z }));
        group.add(box(0.12, H, 2.25, M.emissive('#ff4a00', 3), { x: x + 1.1, y: H / 2, z, cast: false }));
        ctx.solid(x, z, 1.15, 1.15);
      }
      // canal de lava a lo largo de los muros laterales
      for (const s of [-1, 1]) {
        const lava = new THREE.Mesh(new THREE.PlaneGeometry(1.6, D - 4), new THREE.MeshStandardMaterial({ color: '#ff3d00', emissive: '#ff4a00', emissiveIntensity: 3, roughness: 0.5 }));
        lava.rotation.x = -PI / 2; lava.position.set(s * (W / 2 - 1.2), 0.03, 0); lava.userData.dynamic = true; group.add(lava);
        ctx.animated.push({ type: 'lava', obj: lava });
        group.add(box(0.3, 0.4, D - 4, M.gold(), { x: s * (W / 2 - 2.2), y: 0.2 }));
        ctx.solidBox(s * (W / 2 - 1.2), 0, 1.15, (D - 4) / 2);
      }
      lights.point('#ff4a00', 40, [[-W / 2 + 2, 1.5, -12], [-W / 2 + 2, 1.5, 12], [W / 2 - 2, 1.5, -12], [W / 2 - 2, 1.5, 12]], 26);
      lights.point('#ffd28a', 45, [[0, H - 3, 0], [-20, H - 3, 5], [20, H - 3, 5], [0, H - 3, 22]], 35);
      // estandarte gigante
      const big = sign('MEGA LAVANDERÍA', { w: 30, h: 4, bg: '#1a0f08', fg: '#e8b64c', accent: '#ff3d00', glow: 0.6, sub: '★ LA MÁS GRANDE DEL MUNDO ★' });
      big.position.set(0, H - 3.5, D / 2 - 0.15); big.rotation.y = PI; group.add(big);
      mainSign(ctx, 'VOLCÁN · NIVEL FINAL', { bg: '#1a0f08', fg: '#ff7a1a', accent: '#e8b64c', glow: 0.6 });
      for (let x = -W / 2 + 6; x < W / 2; x += 10) group.add(box(0.5, 1, D, M.gold(), { x, y: H - 0.6 }));
      for (let i = 0; i < 18; i++) ctx.fireSources.push(new THREE.Vector3((i % 2 ? 1 : -1) * (W / 2 - 1.2), 0.2, -D / 2 + 4 + (i / 18) * (D - 8)));
    },
  },
};

export function getTheme(id) { return THEMES[id] || THEMES.barrio; }

// ---------------------------------------------------------------- CARICATURA
// Todos los colores de los temas se avivan (más saturación, cielos más
// luminosos) y la luz ambiente sube un poco: sombras de dibujo animado, no de
// foto. Se hace aquí una sola vez para que los 10 niveles compartan el estilo.
const _c = new THREE.Color();
function vivid(hex, sMul = 1.3, lAdd = 0) {
  _c.set(hex);
  const hsl = {}; _c.getHSL(hsl);
  _c.setHSL(hsl.h, Math.min(1, hsl.s * sMul + (hsl.s > 0.04 ? 0.05 : 0)), Math.min(0.92, hsl.l + lAdd));
  return '#' + _c.getHexString();
}
function vividAll(o) {
  if (Array.isArray(o)) { for (let i = 0; i < o.length; i++) { if (typeof o[i] === 'string' && /^#[0-9a-f]{6}$/i.test(o[i])) o[i] = vivid(o[i]); else if (o[i] && typeof o[i] === 'object') vividAll(o[i]); } return; }
  for (const k of Object.keys(o)) {
    const v = o[k];
    if (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)) o[k] = k === 'bg' ? vivid(v, 1.4, 0.06) : vivid(v);
    else if (v && typeof v === 'object') vividAll(v);
  }
}
for (const th of Object.values(THEMES)) {
  vividAll(th);
  if (Array.isArray(th.hemi)) {
    // el suelo rebota luz de color (no marrón oscuro) y nada queda en penumbra
    th.hemi[1] = '#' + new THREE.Color(th.hemi[1]).lerp(new THREE.Color(th.hemi[0]), 0.45).getHexString();
    th.hemi[2] = Math.max(0.8, th.hemi[2] * 1.35);
  }
  th.exposure = (th.exposure ?? 1) * (th.bright ? 1.06 : 1.25); // dibujo animado: escenas luminosas
}
