// Definición de los 10 niveles: jugabilidad + distribución (layout).
// La parte visual de cada tema vive en src/world/themes.js.
//
// MECÁNICA: la ropa sucia está repartida por TODA la lavandería (montañas en
// las esquinas, acumulaciones junto a las paredes, montones en los pasillos y
// prendas sueltas). El jugador la recoge y la lleva a las lavadoras gigantes.
//
// Sistema de coordenadas: metros, Y arriba. El edificio ocupa
// x ∈ [-W/2, W/2], z ∈ [-D/2, D/2]. El muelle de carga (puerta del camión)
// está SIEMPRE en el muro norte (z = -D/2) en la posición x = dockX.
// rot = yaw; el frente de una máquina mira hacia (sin(rot), cos(rot)).

export const START_CLOTHES = 1_000_000; // REGLA FUNDAMENTAL: cada nivel empieza con 1.000.000
export const WASHER_SCALE = 1.6;          // lavadoras industriales gigantes
export const PILE_DENSITY = 0.16;
export const FLOOR_CELL = 2;               // la "alfombra" de ropa del suelo se lleva en celdas de 2×2 m
export const FLOOR_FULL = 450;             // prendas para tapar por completo una celda
export const CEIL_GAP = 1.2;               // hueco mínimo entre la cima de una montaña y el techo
export const FLOOR_SHARE = 0.1;            // parte del millón inicial regada por todo el suelo         // radio (m) = PILE_DENSITY · ∛prendas

const N = Math.PI;      // mira al norte (-z)
const S = 0;            // mira al sur (+z)
const E = Math.PI / 2;  // mira al este (+x)
const W = -Math.PI / 2; // mira al oeste (-x)

function row(x0, z0, dx, dz, n, rot) {
  const out = [];
  for (let i = 0; i < n; i++) out.push({ x: x0 + dx * i, z: z0 + dz * i, rot });
  return out;
}

/** Radio visual de un montón de `n` prendas. */
export function pileRadiusFor(n) { return Math.max(0.55, PILE_DENSITY * Math.cbrt(Math.max(1, n))); }

// Huellas (footprints) aproximadas de cada estación, en coordenadas locales
// (ancho x, fondo z) con el frente hacia +z local.
export const FOOTPRINTS = {
  washer: [2.6 * WASHER_SCALE, 2.6 * WASHER_SCALE],
};

export function footprintAABB(kind, x, z, rot, pad = 0) {
  const [w, d] = FOOTPRINTS[kind];
  const c = Math.abs(Math.cos(rot)), s = Math.abs(Math.sin(rot));
  const hx = (w * c + d * s) / 2 + pad;
  const hz = (w * s + d * c) / 2 + pad;
  return { minX: x - hx, maxX: x + hx, minZ: z - hz, maxZ: z + hz };
}

/** Punto de acceso delante de una lavadora. */
export function washerAccess(p) {
  const d = (FOOTPRINTS.washer[1] / 2) + 1.1;
  return { x: p.x + Math.sin(p.rot) * d, z: p.z + Math.cos(p.rot) * d };
}

function stats(l) {
  const k = l / 9;
  const lerp = (a, b) => Math.round(a + (b - a) * k);
  return {
    washerCap: lerp(3000, 14000),   // prendas por carga de lavadora gigante
    washTime: lerp(16, 12),          // segundos de ciclo (carga completa)
    armCap: lerp(60, 160),           // prendas en brazos
    transportMul: 1 + l * 0.35,      // multiplicador de capacidad de carritos/contenedores/vehículos
    robotCap: lerp(400, 2600),
    robotSpeed: 3.4 + k * 1.6,
    beltSpeed: 1.6 + k * 0.8,        // m/s
    beltCap: lerp(20000, 90000),     // prendas que caben en la cinta antes de desbordarse
    coinPerItem: 0.06 + k * 0.04,
  };
}

function objectives(l) {
  const s = 1 + l * 0.6;
  const r = (n) => Math.round(n / 1000) * 1000;
  return [
    { id: 'wash1', type: 'washed', target: r(15000 * s), reward: Math.round(600 * s), text: 'Lleva {t} prendas a las lavadoras' },
    { id: 'cycles', type: 'washCycles', target: Math.round(12 + l * 4), reward: Math.round(500 * s), text: 'Completa {t} ciclos de lavado' },
    { id: 'piles', type: 'pilesCleared', target: Math.round(8 + l * 2), reward: Math.round(700 * s), text: 'Haz desaparecer {t} montones de ropa' },
    { id: 'belt', type: 'beltPicked', target: r(5000 * s), reward: Math.round(600 * s), text: 'Recoge {t} prendas de la cinta transportadora' },
    { id: 'wash2', type: 'washed', target: r(Math.min(900000, 200000 * s)), reward: Math.round(4000 * s), text: 'Lleva {t} prendas a las lavadoras' },
    { id: 'clear', type: 'clear', target: 1, reward: Math.round(20000 * s), text: '¡Lava TODA la ropa del nivel!' },
  ];
}

// ---------------------------------------------------------------------------
// Datos de cada nivel: forma del edificio, lavadoras, cinta transportadora.
// Las montañas de ropa se generan después (generatePiles) de forma
// determinista para llenar todo el espacio libre.
const RAW = [
  {
    id: 1, theme: 'barrio', name: 'Lavandería del Barrio',
    subtitle: 'Donde todo comenzó: ladrillo, fluorescentes y montañas de ropa por todas partes.',
    size: [66, 58], height: 12, dockX: -14,
    spawn: { x: 6, z: 18, yaw: N },
    washers: [...row(30.2, -18, 0, 5.6, 7, W), ...row(-18, 26.2, 5.6, 0, 6, N)],
    startWashers: 4,
    belt: { path: [[-30, -12], [-30, 12], [-12, 12]], chute: 0 },
    robotDock: { x: 18, z: 18 },
    pileCount: 11, scatter: 46,
    mix: { shirt: 14, pants: 12, shorts: 8, dress: 6, socks: 14, underwear: 9, boxers: 9, towel: 9, sheet: 5, jacket: 6, uniform: 4 },
  },
  {
    id: 2, theme: 'hotel', name: 'Hotel Gran Palacio',
    subtitle: 'Mármol, oro y montañas de toallas de lujo hasta el techo.',
    size: [74, 62], height: 14, dockX: 0,
    spawn: { x: 0, z: 22, yaw: N },
    washers: [...row(-34.2, -20, 0, 5.6, 8, E), ...row(34.2, -20, 0, 5.6, 8, W)],
    startWashers: 4,
    belt: { path: [[-22, 28], [22, 28], [22, 10]], chute: 0 },
    robotDock: { x: 0, z: 14 },
    pileCount: 12, scatter: 50,
    mix: { shirt: 8, pants: 6, shorts: 3, dress: 7, socks: 6, underwear: 6, boxers: 6, towel: 26, sheet: 22, jacket: 4, uniform: 6 },
  },
  {
    id: 3, theme: 'hospital', name: 'Hospital Central',
    subtitle: 'Sábanas, batas y uniformes sanitarios acumulados en cada pasillo.',
    size: [78, 64], height: 13, dockX: 16,
    spawn: { x: -6, z: 20, yaw: N },
    washers: [...row(-35.2, -18, 0, 5.6, 7, E), ...row(-22, 29.2, 5.6, 0, 8, N)],
    startWashers: 5,
    belt: { path: [[34, 22], [34, -4], [14, -4]], chute: 0 },
    robotDock: { x: 0, z: 14 },
    pileCount: 12, scatter: 52,
    mix: { shirt: 4, pants: 6, shorts: 2, dress: 2, socks: 8, underwear: 5, boxers: 5, towel: 18, sheet: 26, jacket: 2, uniform: 22 },
  },
  {
    id: 4, theme: 'fabrica', name: 'Fábrica Industrial',
    subtitle: 'Una nave gigantesca sepultada bajo uniformes de trabajo.',
    size: [92, 72], height: 18, dockX: -20,
    spawn: { x: 10, z: 24, yaw: N },
    washers: [...row(42.2, -26, 0, 5.6, 10, W), ...row(-30, 32.2, 5.6, 0, 9, N)],
    startWashers: 5,
    belt: { path: [[-42, -24], [-42, 20], [-14, 20], [-14, 6]], chute: 0 },
    robotDock: { x: 26, z: 26 },
    pileCount: 15, scatter: 60,
    mix: { shirt: 8, pants: 14, shorts: 4, dress: 2, socks: 12, underwear: 8, boxers: 10, towel: 8, sheet: 4, jacket: 12, uniform: 18 },
  },
  {
    id: 5, theme: 'polar', name: 'Estación Polar',
    subtitle: 'Chaquetas, calcetines térmicos y montañas de ropa entre la escarcha.',
    size: [82, 70], height: 15, dockX: 12,
    spawn: { x: -4, z: 26, yaw: N },
    washers: [...row(-37.2, -24, 0, 5.6, 9, E), ...row(37.2, -6, 0, 5.6, 6, W), ...row(-14, 31.2, 5.6, 0, 6, N)],
    startWashers: 5,
    belt: { path: [[30, 30], [30, 12], [10, 12]], chute: 0 },
    robotDock: { x: -20, z: 22 },
    pileCount: 13, scatter: 56,
    mix: { shirt: 6, pants: 10, shorts: 2, dress: 2, socks: 20, underwear: 8, boxers: 10, towel: 6, sheet: 6, jacket: 24, uniform: 6 },
  },
  {
    id: 6, theme: 'tropical', name: 'Lavandería Tropical',
    subtitle: 'Bañadores, toallas de playa y montañas de pantalones cortos al sol.',
    size: [86, 72], height: 14, dockX: 0,
    spawn: { x: 0, z: 26, yaw: N },
    washers: [...row(-39.2, -24, 0, 5.6, 9, E), ...row(39.2, -24, 0, 5.6, 9, W)],
    startWashers: 5,
    belt: { path: [[-26, 32], [26, 32], [26, 16]], chute: 0 },
    robotDock: { x: -14, z: 20 },
    pileCount: 14, scatter: 60,
    mix: { shirt: 12, pants: 4, shorts: 20, dress: 10, socks: 4, underwear: 8, boxers: 10, towel: 20, sheet: 4, jacket: 2, uniform: 6 },
  },
  {
    id: 7, theme: 'espacial', name: 'Base Espacial Órbita-7',
    subtitle: 'Trajes, uniformes y ropa interior de toda la tripulación flotando en montones.',
    size: [92, 78], height: 18, dockX: -18,
    spawn: { x: 8, z: 28, yaw: N },
    washers: [...row(42.2, -30, 0, 5.6, 11, W), ...row(-30, 35.2, 5.6, 0, 8, N)],
    startWashers: 6,
    belt: { path: [[-42, -28], [-42, 24], [-20, 24], [-20, 8], [0, 8]], chute: 0 },
    robotDock: { x: 24, z: 28 },
    pileCount: 15, scatter: 62,
    mix: { shirt: 8, pants: 8, shorts: 4, dress: 2, socks: 12, underwear: 12, boxers: 12, towel: 8, sheet: 6, jacket: 6, uniform: 22 },
  },
  {
    id: 8, theme: 'castillo', name: 'Castillo Medieval',
    subtitle: 'Sábanas reales, capas y calzas apiladas hasta las bóvedas.',
    size: [88, 76], height: 22, dockX: 0,
    spawn: { x: 0, z: 28, yaw: N },
    washers: [...row(-40.2, -26, 0, 5.6, 10, E), ...row(40.2, -26, 0, 5.6, 10, W)],
    startWashers: 6,
    belt: { path: [[-26, 34], [26, 34], [26, 18], [10, 18]], chute: 0 },
    robotDock: { x: -16, z: 22 },
    pileCount: 15, scatter: 60,
    mix: { shirt: 10, pants: 10, shorts: 4, dress: 12, socks: 10, underwear: 8, boxers: 8, towel: 8, sheet: 16, jacket: 8, uniform: 6 },
  },
  {
    id: 9, theme: 'neon', name: 'Neo-Tokio Lavandería 24h',
    subtitle: 'Neón, máquinas que no paran y la ropa de toda una megaciudad.',
    size: [98, 80], height: 18, dockX: 22,
    spawn: { x: -6, z: 30, yaw: N },
    washers: [...row(-45.2, -30, 0, 5.6, 11, E), ...row(45.2, 0, 0, 5.6, 6, W), ...row(-30, 36.2, 5.6, 0, 8, N)],
    startWashers: 6,
    belt: { path: [[38, -26], [38, 22], [16, 22], [16, 8]], chute: 0 },
    robotDock: { x: -20, z: 26 },
    pileCount: 16, scatter: 66,
    mix: { shirt: 12, pants: 10, shorts: 8, dress: 8, socks: 12, underwear: 10, boxers: 12, towel: 8, sheet: 6, jacket: 8, uniform: 6 },
  },
  {
    id: 10, theme: 'volcan', name: 'MEGA LAVANDERÍA del Volcán',
    subtitle: 'El desafío final: una caldera gigantesca con un millón de prendas por todas partes.',
    size: [112, 92], height: 24, dockX: 0,
    spawn: { x: 0, z: 36, yaw: N },
    washers: [...row(-52.2, -36, 0, 5.6, 13, E), ...row(52.2, -36, 0, 5.6, 13, W), ...row(-22, 42.2, 5.6, 0, 9, N)],
    startWashers: 7,
    belt: { path: [[-40, 30], [-40, -10], [-20, -10], [-20, 4], [0, 4]], chute: 0 },
    robotDock: { x: 20, z: 30 },
    pileCount: 18, scatter: 76,
    mix: { shirt: 10, pants: 10, shorts: 7, dress: 7, socks: 12, underwear: 9, boxers: 12, towel: 10, sheet: 8, jacket: 8, uniform: 7 },
  },
];

// ------------------------------------------------------------------ cinta
export function beltGeometry(belt) {
  const pts = belt.path.map(([x, z]) => ({ x, z }));
  const segs = [];
  let L = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    segs.push({ a, b, s0: L, len, dx: (b.x - a.x) / len, dz: (b.z - a.z) / len });
    L += len;
  }
  return { pts, segs, length: L, width: 2.0, height: 1.05 };
}

/** Posición sobre la cinta a una distancia s del inicio. */
export function beltPoint(geo, s, out = { x: 0, z: 0, dx: 0, dz: 0 }) {
  const ss = Math.max(0, Math.min(geo.length, s));
  let seg = geo.segs[geo.segs.length - 1];
  for (const g of geo.segs) if (ss <= g.s0 + g.len) { seg = g; break; }
  const t = ss - seg.s0;
  out.x = seg.a.x + seg.dx * t; out.z = seg.a.z + seg.dz * t; out.dx = seg.dx; out.dz = seg.dz;
  return out;
}

/** Distancia (s) del punto de la cinta más cercano a (x, z) y su separación. */
export function beltNearest(geo, x, z) {
  let best = { s: 0, d: Infinity };
  for (const g of geo.segs) {
    const t = Math.max(0, Math.min(g.len, (x - g.a.x) * g.dx + (z - g.a.z) * g.dz));
    const px = g.a.x + g.dx * t, pz = g.a.z + g.dz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best.d) best = { s: g.s0 + t, d, x: px, z: pz };
  }
  return best;
}

/** Rectángulos (AABB) que ocupa la cinta (con su estructura). */
export function beltRects(geo, pad = 0) {
  const hw = geo.width / 2 + 0.3 + pad;
  return geo.segs.map((g) => ({
    minX: Math.min(g.a.x, g.b.x) - hw, maxX: Math.max(g.a.x, g.b.x) + hw,
    minZ: Math.min(g.a.z, g.b.z) - hw, maxZ: Math.max(g.a.z, g.b.z) + hw,
  }));
}

// -------------------------------------------------------- montañas de ropa
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const rectHitsCircle = (r, x, z, rad) => {
  const cx = Math.max(r.minX, Math.min(x, r.maxX)), cz = Math.max(r.minZ, Math.min(z, r.maxZ));
  return Math.hypot(x - cx, z - cz) < rad;
};

/** Zonas que deben quedar libres (máquinas + su frente, cinta, muelle, aparición). */
export function blockedZones(l) {
  const [Wd, Dd] = l.size;
  const zones = [];
  for (const w of l.washers) {
    zones.push(footprintAABB('washer', w.x, w.z, w.rot, 0.4));
    const a = washerAccess(w);
    zones.push({ minX: a.x - 2.2, maxX: a.x + 2.2, minZ: a.z - 2.2, maxZ: a.z + 2.2, access: true, floorOk: true });
  }
  const bg = beltGeometry(l.belt);
  for (const r of beltRects(bg, 1.2)) zones.push(r);
  const end = bg.pts[bg.pts.length - 1];
  zones.push({ minX: end.x - 1, maxX: end.x + 1, minZ: end.z - 1, maxZ: end.z + 1 });
  // carril del camión en el muelle
  zones.push({ minX: l.dockX - 7, maxX: l.dockX + 7, minZ: -Dd / 2 - 1, maxZ: -Dd / 2 + 5 });
  zones.push({ minX: l.spawn.x - 4, maxX: l.spawn.x + 4, minZ: l.spawn.z - 4, maxZ: l.spawn.z + 4, floorOk: true });
  zones.push({ minX: l.robotDock.x - 2, maxX: l.robotDock.x + 2, minZ: l.robotDock.z - 2, maxZ: l.robotDock.z + 2, floorOk: true });
  void Wd;
  return zones;
}

/**
 * Genera las montañas iniciales repartiendo EXACTAMENTE START_CLOTHES prendas:
 * montón del muelle, montón al final de la cinta, montañas en las esquinas,
 * acumulaciones junto a las paredes, montones centrales y ropa suelta por los pasillos.
 */
export function generatePiles(l) {
  const TOTAL = l.startClothes ?? START_CLOTHES; // en el Modo Historia: la parte inicial de la cuota del capítulo
  const [Wd, Dd] = l.size;
  const H = l.height;
  const rand = rng(l.id * 7919 + 13);
  const zones = blockedZones(l);
  const piles = [];
  // las montañas apoyadas en pared/esquina pueden "entrar" en el muro: se dibujan
  // recortadas contra él (apiladas contra la pared), nunca fuera del edificio
  const fits = (x, z, r, minGap = 1.6, leanOk = false) => {
    if (leanOk) { if (Math.abs(x) > Wd / 2 - r * 0.25 || Math.abs(z) > Dd / 2 - r * 0.25) return false; }
    else if (x - r < -Wd / 2 + 0.6 || x + r > Wd / 2 - 0.6 || z - r < -Dd / 2 + 0.6 || z + r > Dd / 2 - 0.6) return false;
    for (const zn of zones) if (rectHitsCircle(zn, x, z, r + 0.3)) return false;
    for (const p of piles) if (Math.hypot(p.x - x, p.z - z) < p.r + r + minGap) return false;
    return true;
  };
  const lean = (role) => role === 'corner' || role === 'wall';
  const add = (x, z, r, hFrac, role) => {
    // apoyadas en la pared pueden ser más empinadas (la pared las sujeta) y llegar
    // casi al techo; el tope real lo pone la altura libre bajo lámparas y vigas
    const h = Math.min((H - CEIL_GAP) * hFrac, r * (lean(role) ? 1.6 : 1.45), H - CEIL_GAP);
    piles.push({ x: +x.toFixed(2), z: +z.toFixed(2), r: +r.toFixed(2), h: +h.toFixed(2), role });
  };
  const place = (cands, r, hFrac, role, shrink = 0.88, minR = 2.2) => {
    let rr = r;
    while (rr >= minR) {
      for (const [x, z] of cands(rr)) if (fits(x, z, rr, 1.6, lean(role))) { add(x, z, rr, hFrac, role); return true; }
      rr *= shrink;
    }
    return false;
  };
  const scale = Math.sqrt((Wd * Dd) / (66 * 58));
  // 1) montón del muelle (los camiones descargan aquí)
  place((r) => [[l.dockX, -Dd / 2 + 5.5 + r], [l.dockX + 3, -Dd / 2 + 6 + r], [l.dockX - 3, -Dd / 2 + 6 + r]], 6.2 * scale, 0.75, 'dock');
  // 2) montón al final de la cinta
  const bg = beltGeometry(l.belt);
  const end = bg.pts[bg.pts.length - 1], last = bg.segs[bg.segs.length - 1];
  place((r) => [[end.x + last.dx * (r + 3), end.z + last.dz * (r + 3)]], 4.4 * scale, 0.6, 'belt', 0.88, 1.5);
  // 3) montañas gigantes en las esquinas (casi hasta el techo)
  const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  // centro dentro de la sala (a 0,35·r de cada muro): el resto queda contra el muro
  const cornerR = Math.max(7, (H - CEIL_GAP) / 1.6);
  for (const [sx, sz] of corners) place((r) => {
    const k = r * 0.35, out = [[sx * (Wd / 2 - k), sz * (Dd / 2 - k)]];
    for (const d of [3, 6, 10, 14]) out.push([sx * (Wd / 2 - k - d), sz * (Dd / 2 - k)], [sx * (Wd / 2 - k), sz * (Dd / 2 - k - d)]);
    return out;
  }, cornerR, 1, 'corner', 0.9, 3);
  // 4) resto: junto a las paredes y en el centro, del más grande al más pequeño
  let guard = 0;
  while (piles.length < l.pileCount && guard++ < 400) {
    const big = piles.length < l.pileCount * 0.7;
    const wall = rand() < 0.55;
    const r = wall ? (big ? 5.5 + rand() * 3 : 3.5 + rand() * 2) * Math.max(scale, (H - CEIL_GAP) / 13) : (big ? 5 + rand() * 2.5 : 3 + rand() * 2) * scale;
    const cands = (rr) => {
      const out = [];
      for (let k = 0; k < 20; k++) {
        if (wall) {
          const side = Math.floor(rand() * 4);
          const t = (rand() - 0.5) * 0.9;
          const k = rr * 0.45; // apoyada en la pared
          if (side === 0) out.push([t * Wd, -Dd / 2 + k]);
          else if (side === 1) out.push([t * Wd, Dd / 2 - k]);
          else if (side === 2) out.push([-Wd / 2 + k, t * Dd]);
          else out.push([Wd / 2 - k, t * Dd]);
        } else out.push([(rand() - 0.5) * (Wd - 2 * rr - 4), (rand() - 0.5) * (Dd - 2 * rr - 4)]);
      }
      return out;
    };
    place(cands, r, wall ? 0.7 + rand() * 0.3 : 0.55 + rand() * 0.3, wall ? 'wall' : 'center', 0.85, 1.8);
  }
  // 5) ropa regada por los pasillos (montoncitos pequeños)
  const scatter = [];
  guard = 0;
  while (scatter.length < l.scatter && guard++ < 3000) {
    const x = (rand() - 0.5) * (Wd - 3), z = (rand() - 0.5) * (Dd - 3);
    const r = 0.6 + rand() * 0.7;
    let ok = true;
    for (const zn of zones) if (!zn.access && rectHitsCircle(zn, x, z, r)) { ok = false; break; }
    if (ok) for (const zn of zones) if (zn.access && rectHitsCircle(zn, x, z, 0.2)) { ok = false; break; }
    if (ok) for (const p of piles) if (Math.hypot(p.x - x, p.z - z) < p.r + r + 0.8) { ok = false; break; }
    if (ok) for (const p of scatter) if (Math.hypot(p.x - x, p.z - z) < p.r + r + 2.5) { ok = false; break; }
    if (ok) scatter.push({ x: +x.toFixed(2), z: +z.toFixed(2), r, role: 'scatter' });
  }
  // ropa regada por TODO el suelo (alfombra de prendas en celdas): manchas
  // irregulares que dejan ver el piso en algunas zonas y lo tapan en otras
  const C = FLOOR_CELL, nx = Math.floor(Wd / C), nz = Math.floor(Dd / C);
  const x0 = -nx * C / 2, z0 = -nz * C / 2;
  const mask = new Array(nx * nz).fill(0), counts = new Array(nx * nz).fill(0);
  const blobs = [];
  for (let k = 0; k < 6 + Math.round(scale * 5); k++) blobs.push({ x: (rand() - 0.5) * Wd, z: (rand() - 0.5) * Dd, r: (6 + rand() * 10) * scale, w: 0.6 + rand() * 1.2 });
  const weight = new Array(nx * nz).fill(0);
  let wSum = 0;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const cx = x0 + (i + 0.5) * C, cz = z0 + (j + 0.5) * C, c = j * nx + i;
    if (Math.abs(cx) > Wd / 2 - 1 || Math.abs(cz) > Dd / 2 - 1) continue;
    let ok = true;
    for (const zn of zones) if (!zn.floorOk && rectHitsCircle(zn, cx, cz, 0.8)) { ok = false; break; }
    if (!ok) continue;
    mask[c] = 1;
    let under = false;
    for (const p of piles) if (Math.hypot(p.x - cx, p.z - cz) < p.r * 0.85) { under = true; break; }
    if (under) continue;
    let w = 0.18 + rand() * 0.25;
    for (const b of blobs) { const d = Math.hypot(b.x - cx, b.z - cz) / b.r; if (d < 1.6) w += b.w * Math.exp(-d * d * 1.6); }
    // más ropa pegada a montañas y paredes (se ha ido deslizando)
    for (const p of piles) { const d = Math.hypot(p.x - cx, p.z - cz) - p.r; if (d < 4) w += 0.5 * (1 - d / 4); }
    weight[c] = w; wSum += w;
  }
  const floorTotal = Math.round(TOTAL * FLOOR_SHARE);
  let fGiven = 0;
  if (l.floorMin) {
    // Modo Historia: con poca ropa, se concentra en las celdas de más peso (manchas
    // de verdad, no una prenda suelta en cada baldosa)
    const keep = Math.max(1, Math.floor(floorTotal / l.floorMin));
    const order = weight.map((w, c) => [w, c]).filter((e) => e[0] > 0).sort((a, b) => b[0] - a[0]);
    wSum = 0;
    order.forEach(([w, c], k) => { if (k < keep) wSum += w; else weight[c] = 0; });
  }
  for (let c = 0; c < counts.length; c++) if (weight[c] > 0) { counts[c] = Math.floor(floorTotal * weight[c] / wSum); fGiven += counts[c]; }
  for (let c = 0; fGiven < floorTotal; c = (c + 1) % counts.length) if (weight[c] > 0) { counts[c]++; fGiven++; }
  l.floor = { C, nx, nz, x0, z0, mask, counts };
  // reparto exacto del millón: ~3% en los montoncitos, 10% en el suelo y el resto ∝ volumen
  const scatterTotal = Math.round(TOTAL * 0.03);
  const out = [];
  const sw = scatter.map((p) => p.r ** 3);
  const swSum = sw.reduce((a, b) => a + b, 0) || 1;
  let given = 0;
  scatter.forEach((p, i) => { const n = Math.max(40, Math.round(scatterTotal * sw[i] / swSum)); given += n; out.push({ ...p, count: n }); });
  const bw = piles.map((p) => p.r * p.r * p.h);
  const bwSum = bw.reduce((a, b) => a + b, 0);
  const rest = TOTAL - given - floorTotal;
  let given2 = 0;
  piles.forEach((p, i) => { const n = i === piles.length - 1 ? rest - given2 : Math.round(rest * bw[i] / bwSum); given2 += n; out.push({ ...p, count: n }); });
  return out;
}

/** Nombre y tema de cada lavandería (para menús, sin generar el nivel). */
export const LEVEL_INFO = RAW.map((l) => ({ name: l.name, theme: l.theme }));

export const LEVELS = RAW.map((l, i) => {
  const lvl = {
    ...l,
    index: i,
    startClothes: START_CLOTHES,
    stats: stats(i),
    objectives: objectives(i),
    unlockNextAt: 3, // objetivos necesarios para desbloquear el siguiente nivel
  };
  lvl.piles = generatePiles(lvl);
  return lvl;
});

export function getLevel(index) {
  return LEVELS[Math.max(0, Math.min(LEVELS.length - 1, index))];
}

// ---------------------------------------------------------------------------
// MODO HISTORIA: cada capítulo usa la lavandería de su nivel con SU cuota.

/** Jugabilidad del capítulo `ch` (0-9) con la dificultad `D`. */
export function storyStats(ch, D, C) {
  const k = ch / 9;
  const lerp = (a, b) => a + (b - a) * k;
  return {
    washerCap: Math.round(lerp(1400, 9000)),
    washTime: lerp(24, 17),
    armCap: Math.round(lerp(60, 110)),
    transportMul: lerp(1, 2),
    robotCap: Math.round(lerp(260, 800)),
    robotSpeed: lerp(3.0, 3.8),
    beltSpeed: lerp(1.5, 2.2),
    beltCap: Math.round(lerp(8000, 40000)),
    coinPerItem: lerp(0.12, 0.05) * D.coins,
    // dificultad
    diffPick: D.pick, diffMove: D.move,
    slow: Math.min(0.75, C.slow * D.slow),
    breakChance: C.breakChance * D.breaks,
    repairTime: lerp(4, 7),
  };
}

/** Objetivos secundarios del capítulo (dan monedas). La meta principal es la cuota. */
function storyObjectives(ch, C) {
  const s = 1 + ch * 0.55, r = (n) => Math.max(1, Math.round(n));
  const out = [
    { id: 'cycles', type: 'washCycles', target: r(6 + ch * 3), reward: r(120 * s), text: 'Completa {t} ciclos de lavado' },
    { id: 'piles', type: 'pilesCleared', target: r(5 + ch * 1.5), reward: r(150 * s), text: 'Haz desaparecer {t} montones de ropa' },
    { id: 'belt', type: 'beltPicked', target: Math.round(C.quota * 0.04 / 100) * 100 || 200, reward: r(140 * s), text: 'Recoge {t} prendas de la cinta transportadora' },
  ];
  if (C.breakChance > 0) out.push({ id: 'repairs', type: 'repairs', target: r(2 + ch * 0.6), reward: r(160 * s), text: 'Repara {t} lavadoras averiadas' });
  if (C.rush) out.push({ id: 'rush', type: 'rushDone', target: r(2 + ch * 0.4), reward: r(260 * s), text: 'Cumple {t} encargos urgentes' });
  out.push({ id: 'clear', type: 'clear', target: 1, reward: 0, text: 'Lava toda la cuota del capítulo' });
  return out;
}

/** Nivel jugable del capítulo `ch` de la historia con la dificultad `diff`. */
export function makeStoryLevel(ch, chapters, D) {
  const C = chapters[ch];
  const base = RAW[C.level];
  const initial = Math.round(C.quota * (1 - C.arrive));
  const lvl = {
    ...base,
    index: C.level,
    chapter: ch,
    startClothes: initial,
    // menos montañas y montoncitos cuando hay poca ropa (cada uno con sustancia)
    pileCount: Math.round(base.pileCount * Math.min(1, Math.max(0.45, initial / 120000))),
    scatter: Math.min(base.scatter, Math.round(initial * 0.03 / 90)),
    floorMin: 30,
    stats: storyStats(ch, D, C),
    objectives: storyObjectives(ch, C),
    unlockNextAt: 99,
    story: {
      chapter: ch, quota: C.quota, initial, arrive: C.quota - initial,
      deliveryEvery: C.deliveryEvery * D.deliveryEvery,
      rush: C.rush ? { every: C.rush.every, dur: C.rush.dur * D.rushTime } : null,
      difficulty: D.id,
    },
  };
  lvl.piles = generatePiles(lvl);
  return lvl;
}
