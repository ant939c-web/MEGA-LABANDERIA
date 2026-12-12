// Definición de los 10 niveles: jugabilidad + distribución (layout).
// La parte visual de cada tema vive en src/world/themes.js.
//
// Sistema de coordenadas: metros, Y arriba. El edificio ocupa
// x ∈ [-W/2, W/2], z ∈ [-D/2, D/2]. El muelle de carga (puerta del camión)
// está SIEMPRE en el muro norte (z = -D/2) en la posición x = dockX.
// rot = yaw; el frente de una máquina mira hacia (sin(rot), cos(rot)).

export const START_CLOTHES = 1_000_000; // REGLA FUNDAMENTAL: cada nivel empieza con 1.000.000

const N = Math.PI;      // mira al norte (-z)
const S = 0;            // mira al sur (+z)
const E = Math.PI / 2;  // mira al este (+x)
const W = -Math.PI / 2; // mira al oeste (-x)

function row(x0, z0, dx, dz, n, rot) {
  const out = [];
  for (let i = 0; i < n; i++) out.push({ x: x0 + dx * i, z: z0 + dz * i, rot });
  return out;
}

function ring(cx, cz, r, n, a0 = 0, a1 = Math.PI * 2, faceIn = true) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = a0 + (a1 - a0) * (n === 1 ? 0.5 : i / (n - 1));
    const x = cx + Math.sin(a) * r;
    const z = cz + Math.cos(a) * r;
    // frente hacia el centro
    const rot = faceIn ? Math.atan2(cx - x, cz - z) : Math.atan2(x - cx, z - cz);
    out.push({ x, z, rot });
  }
  return out;
}

function stats(l) {
  // Escalado progresivo de la maquinaria industrial (l = 0..9)
  const k = l / 9;
  const lerp = (a, b) => Math.round(a + (b - a) * k);
  return {
    washerCap: lerp(2500, 12000),
    dryerCap: lerp(2500, 12000),
    washTime: lerp(32, 24),
    dryTime: lerp(26, 20),
    cartCap: lerp(2500, 12000),
    armCap: lerp(250, 1200),
    foldRate: lerp(450, 2200),     // prendas / segundo manteniendo E
    sortRate: lerp(700, 3200),
    robotCap: lerp(1250, 6000),
    robotSpeed: 3.2 + k * 1.6,
    coinPerItem: 0.04 + k * 0.03,
  };
}

function objectives(l) {
  const s = 1 + l * 0.6;
  const r = (n) => Math.round(n / 1000) * 1000;
  return [
    { id: 'store1', type: 'stored', target: r(25000 * s), reward: Math.round(600 * s), text: 'Almacena {t} prendas limpias' },
    { id: 'cycles', type: 'washCycles', target: Math.round(10 + l * 3), reward: Math.round(400 * s), text: 'Completa {t} ciclos de lavado' },
    { id: 'fold', type: 'folded', target: r(30000 * s), reward: Math.round(700 * s), text: 'Dobla {t} prendas' },
    { id: 'sort', type: 'sorted', target: r(20000 * s), reward: Math.round(500 * s), text: 'Clasifica {t} prendas' },
    { id: 'store2', type: 'stored', target: r(250000 * s > 900000 ? 900000 : 250000 * s), reward: Math.round(4000 * s), text: 'Almacena {t} prendas limpias' },
    { id: 'clear', type: 'clear', target: 1, reward: Math.round(20000 * s), text: '¡Lava TODA la ropa del nivel!' },
  ];
}

const RAW = [
  {
    id: 1, theme: 'barrio', name: 'Lavandería del Barrio',
    subtitle: 'Donde todo comenzó: ladrillo, fluorescentes y montañas de ropa.',
    size: [50, 46], height: 11, dockX: -10,
    spawn: { x: 2, z: 2, yaw: N },
    pile: { x: -10, z: -8, r: 8 },
    sorting: { x: 9, z: -14, rot: S },
    washers: row(21.5, -14, 0, 5, 6, W),
    dryers: row(-17, 19.5, 5, 0, 6, N),
    folds: row(-4, 8, 6, 0, 3, S),
    storage: { x: -21, z: 4, rot: E, racks: 4 },
    detergent: [{ x: 21.5, z: -20, rot: W }],
    carts: [{ x: 2, z: -6 }, { x: 4, z: -6 }],
    robotDock: { x: 14, z: 6 },
    startMachines: { washers: 3, dryers: 2 },
    mix: { shirt: 14, pants: 12, shorts: 8, dress: 6, socks: 14, underwear: 9, boxers: 9, towel: 9, sheet: 5, jacket: 6, uniform: 4 },
  },
  {
    id: 2, theme: 'hotel', name: 'Hotel Gran Palacio',
    subtitle: 'Mármol, oro y miles de toallas de lujo.',
    size: [56, 52], height: 13, dockX: 0,
    spawn: { x: 0, z: 12, yaw: N },
    pile: { x: 0, z: -14, r: 8 },
    sorting: { x: 0, z: 2, rot: S },
    washers: [...row(-14, -14, 0, 5, 5, E), ...row(14, -14, 0, 5, 5, W)].filter((_, i) => i < 8),
    dryers: [...row(-24.5, -12, 0, 5, 4, E), ...row(24.5, -12, 0, 5, 4, W)],
    folds: row(-6, 14, 6, 0, 3, N),
    storage: { x: 0, z: 23, rot: N, racks: 5, along: 'x' },
    detergent: [{ x: -15, z: -22.5, rot: S }, { x: 15, z: -22.5, rot: S }],
    carts: [{ x: -4, z: 8 }, { x: 4, z: 8 }],
    robotDock: { x: -8, z: 20 },
    startMachines: { washers: 4, dryers: 2 },
    mix: { shirt: 8, pants: 5, shorts: 3, dress: 7, socks: 6, underwear: 6, boxers: 5, towel: 24, sheet: 20, jacket: 4, uniform: 12 },
  },
  {
    id: 3, theme: 'hospital', name: 'Hospital Central',
    subtitle: 'Limpieza estéril: uniformes, batas y sábanas sin fin.',
    size: [60, 50], height: 10, dockX: 18,
    spawn: { x: -6, z: 10, yaw: N },
    pile: { x: 18, z: -12, r: 7.5 },
    sorting: { x: 2, z: -16, rot: S },
    washers: [...row(-24, -12, 6, 0, 4, S), ...row(-24, -2, 6, 0, 4, N)],
    dryers: row(-24, 20, 6, 0, 5, N),
    folds: [...row(8, 8, 0, 5, 3, W)],
    storage: { x: 26, z: 10.5, rot: W, racks: 4, along: 'z' },
    detergent: [{ x: -10, z: -22.5, rot: S }],
    carts: [{ x: 4, z: 4 }, { x: 6, z: 4 }],
    robotDock: { x: 0, z: 14 },
    startMachines: { washers: 4, dryers: 3 },
    mix: { shirt: 6, pants: 6, shorts: 2, dress: 3, socks: 8, underwear: 5, boxers: 4, towel: 14, sheet: 24, jacket: 2, uniform: 26 },
  },
  {
    id: 4, theme: 'fabrica', name: 'Fábrica Industrial',
    subtitle: 'Acero, vapor y luces de sodio. Aquí se lava a lo grande.',
    size: [72, 48], height: 16, dockX: -26,
    spawn: { x: -8, z: 12, yaw: E },
    pile: { x: -26, z: -9, r: 9 },
    sorting: { x: -12, z: -4, rot: E },
    washers: row(-4, -16, 5.5, 0, 7, S),
    dryers: row(-4, 2, 5.5, 0, 6, S),
    folds: row(30, -8, 0, 5.5, 4, W),
    storage: { x: 16, z: 20.5, rot: N, racks: 5, along: 'x' },
    detergent: [{ x: -10, z: -21, rot: S }],
    carts: [{ x: -14, z: 8 }, { x: -12, z: 8 }, { x: -10, z: 8 }],
    robotDock: { x: -30, z: 16 },
    startMachines: { washers: 4, dryers: 3 },
    mix: { shirt: 8, pants: 14, shorts: 4, dress: 2, socks: 12, underwear: 6, boxers: 8, towel: 8, sheet: 4, jacket: 14, uniform: 20 },
  },
  {
    id: 5, theme: 'polar', name: 'Estación Polar',
    subtitle: 'A -40 °C afuera. Las secadoras son lo único que calienta.',
    size: [60, 60], height: 12, dockX: 0,
    spawn: { x: 0, z: 18, yaw: N },
    pile: { x: 0, z: -15, r: 8 },
    sorting: { x: -16, z: -6, rot: E },
    washers: [...ring(0, 4, 11, 4, 0.6, 2.4), ...ring(0, 4, 11, 4, -2.4, -0.6)],
    dryers: [...row(-27, -16, 0, 6, 6, E)],
    folds: row(27, -10, 0, 6, 4, W),
    storage: { x: 0, z: 27.5, rot: N, racks: 5, along: 'x' },
    detergent: [{ x: 16, z: -26, rot: S }],
    carts: [{ x: -3, z: 17 }, { x: 3, z: 17 }],
    robotDock: { x: 18, z: 20 },
    startMachines: { washers: 4, dryers: 3 },
    mix: { shirt: 6, pants: 12, shorts: 1, dress: 2, socks: 18, underwear: 8, boxers: 8, towel: 8, sheet: 8, jacket: 22, uniform: 7 },
  },
  {
    id: 6, theme: 'tropical', name: 'Lavandería Tropical',
    subtitle: 'Sol, palmeras y bañadores llenos de arena.',
    size: [64, 54], height: 12, dockX: 16,
    spawn: { x: 0, z: 0, yaw: N },
    pile: { x: 16, z: -14, r: 8 },
    sorting: { x: -2, z: -18, rot: S },
    washers: row(-27, -16, 0, 5.5, 7, E),
    dryers: row(-16, 22.5, 5.5, 0, 7, N),
    folds: row(27, 0, 0, 6, 3, W),
    storage: { x: 0, z: 8, rot: S, racks: 3, along: 'x' },
    detergent: [{ x: -27, z: 22, rot: E }],
    carts: [{ x: 6, z: -4 }, { x: 8, z: -4 }],
    robotDock: { x: 20, z: 20 },
    startMachines: { washers: 4, dryers: 4 },
    mix: { shirt: 14, pants: 4, shorts: 20, dress: 12, socks: 6, underwear: 8, boxers: 10, towel: 18, sheet: 4, jacket: 1, uniform: 3 },
  },
  {
    id: 7, theme: 'espacial', name: 'Base Espacial Órbita-7',
    subtitle: 'Lavando trajes de astronauta en gravedad artificial.',
    size: [64, 64], height: 14, dockX: 0,
    spawn: { x: 0, z: 22, yaw: N },
    pile: { x: 0, z: -18, r: 8.5 },
    sorting: { x: 0, z: 4, rot: N },
    washers: [...ring(0, 4, 14, 4, -2.4, -0.7), ...ring(0, 4, 14, 4, 0.7, 2.4)],
    dryers: [...row(-28, -20, 0, 6, 4, E), ...row(28, -20, 0, 6, 4, W)],
    folds: row(-9, 22, 6, 0, 4, N),
    storage: { x: 0, z: 29.5, rot: N, racks: 4, along: 'x' },
    detergent: [{ x: 14, z: -29.5, rot: S }],
    carts: [{ x: -5, z: 14 }, { x: 5, z: 14 }],
    robotDock: { x: -20, z: 24 },
    startMachines: { washers: 5, dryers: 4 },
    mix: { shirt: 8, pants: 8, shorts: 3, dress: 3, socks: 14, underwear: 8, boxers: 8, towel: 8, sheet: 6, jacket: 10, uniform: 24 },
  },
  {
    id: 8, theme: 'castillo', name: 'Castillo Medieval',
    subtitle: 'Antorchas, piedra y armaduras... ¡y calcetines reales!',
    size: [60, 56], height: 15, dockX: -14,
    spawn: { x: 6, z: 18, yaw: N },
    pile: { x: -14, z: -13, r: 8 },
    sorting: { x: 6, z: -20, rot: S },
    washers: row(25.5, -18, 0, 5, 8, W),
    dryers: row(-25.5, 0, 0, 5, 5, E),
    folds: row(-4, 6, 6, 0, 3, S),
    storage: { x: 4, z: 25.5, rot: N, racks: 5, along: 'x' },
    detergent: [{ x: 18, z: -25.5, rot: S }],
    carts: [{ x: 0, z: 14 }, { x: 2, z: 14 }],
    robotDock: { x: -20, z: 22 },
    startMachines: { washers: 4, dryers: 3 },
    mix: { shirt: 12, pants: 10, shorts: 3, dress: 14, socks: 16, underwear: 8, boxers: 9, towel: 6, sheet: 10, jacket: 6, uniform: 6 },
  },
  {
    id: 9, theme: 'neon', name: 'Neo-Tokio Lavandería 24h',
    subtitle: 'Neones, lluvia ácida y máquinas que nunca duermen.',
    size: [66, 54], height: 13, dockX: 22,
    spawn: { x: -10, z: 16, yaw: N },
    pile: { x: 22, z: -12, r: 8 },
    sorting: { x: 6, z: -8, rot: E },
    washers: [...row(-28.5, -20, 0, 5, 5, E), ...row(-14, -12, 0, 5, 4, W)],
    dryers: row(-22, 23.5, 5.5, 0, 7, N),
    folds: row(12, 8, 6, 0, 3, S),
    storage: { x: 29.5, z: 12, rot: W, racks: 4, along: 'z' },
    detergent: [{ x: -4, z: -23.5, rot: S }],
    carts: [{ x: 0, z: 6 }, { x: 2, z: 6 }],
    robotDock: { x: 0, z: 14 },
    startMachines: { washers: 5, dryers: 4 },
    mix: { shirt: 14, pants: 12, shorts: 8, dress: 8, socks: 10, underwear: 8, boxers: 10, towel: 6, sheet: 4, jacket: 14, uniform: 6 },
  },
  {
    id: 10, theme: 'volcan', name: 'MEGA LAVANDERÍA del Volcán',
    subtitle: 'La lavandería más grande del mundo, dentro de un volcán activo.',
    size: [84, 66], height: 20, dockX: 0,
    spawn: { x: 0, z: 22, yaw: N },
    pile: { x: 0, z: -19, r: 9.5 },
    sorting: { x: 0, z: 0, rot: S },
    washers: [...row(-36.5, -22, 0, 5.5, 8, E), ...row(36.5, -22, 0, 5.5, 8, W)],
    dryers: [...row(-26, -6, 0, 5.5, 5, E), ...row(26, -6, 0, 5.5, 5, W)],
    folds: row(-12, 14, 6, 0, 5, S),
    storage: { x: 0, z: 30.5, rot: N, racks: 7, along: 'x' },
    detergent: [{ x: -14, z: -30.5, rot: S }, { x: 14, z: -30.5, rot: S }],
    carts: [{ x: -6, z: 8 }, { x: -3, z: 8 }, { x: 3, z: 8 }, { x: 6, z: 8 }],
    robotDock: { x: 20, z: 24 },
    startMachines: { washers: 6, dryers: 4 },
    mix: { shirt: 10, pants: 10, shorts: 7, dress: 7, socks: 12, underwear: 9, boxers: 12, towel: 10, sheet: 8, jacket: 8, uniform: 7 },
  },
];

export const LEVELS = RAW.map((l, i) => ({
  ...l,
  index: i,
  startClothes: START_CLOTHES,
  stats: stats(i),
  objectives: objectives(i),
  unlockNextAt: 3, // objetivos necesarios para desbloquear el siguiente nivel
}));

export function getLevel(index) {
  return LEVELS[Math.max(0, Math.min(LEVELS.length - 1, index))];
}

// Huellas (footprints) aproximadas de cada estación, en coordenadas locales
// (ancho x, fondo z) con el frente hacia +z local.
export const FOOTPRINTS = {
  washer: [2.6, 2.6],
  dryer: [2.4, 2.4],
  fold: [3.4, 1.7],
  sorting: [5.2, 2.6],
  rack: [6.2, 1.6],
  detergent: [3.0, 1.0],
};

export function footprintAABB(kind, x, z, rot, pad = 0) {
  const [w, d] = FOOTPRINTS[kind];
  const c = Math.abs(Math.cos(rot)), s = Math.abs(Math.sin(rot));
  const hx = (w * c + d * s) / 2 + pad;
  const hz = (w * s + d * c) / 2 + pad;
  return { minX: x - hx, maxX: x + hx, minZ: z - hz, maxZ: z + hz };
}

// Posiciones individuales de los estantes del almacén
export function storageRacks(storage) {
  const out = [];
  const n = storage.racks;
  const along = storage.along || 'z';
  const step = 7;
  for (let i = 0; i < n; i++) {
    const off = (i - (n - 1) / 2) * step;
    if (along === 'x') out.push({ x: storage.x + off, z: storage.z, rot: storage.rot });
    else out.push({ x: storage.x, z: storage.z + off, rot: storage.rot });
  }
  return out;
}
