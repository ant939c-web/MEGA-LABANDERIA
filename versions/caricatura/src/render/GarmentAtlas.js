// Atlas de detalles de tela realistas: una celda por tipo de prenda con su
// trama (popelín, sarga vaquera, punto, rizo de toalla), costuras pespunteadas,
// dobladillos, cuellos, botones, bolsillos, pretinas, cremalleras... dibujados
// en blanco/gris para que el color de cada prenda (instancia) los tiña.
// Se genera una vez en el navegador: mapa de color + mapa de normales.
import * as THREE from 'three';
import { GARMENT_TYPES } from '../sim/garments.js';
import { OUTLINES } from './outlines.js';
import { heightToNormal } from './textures.js';

export const ATLAS = { size: 2048, cols: 4, rows: 3, pad: 0.06 };
export const FOLDED_CELL = 11;

/** Contorno suavizado (Chaikin): tela con esquinas redondeadas, no recortes de papel. */
const SMOOTH = new Map();
export function smoothOutline(id, iters = 2) {
  const key = id + iters;
  if (SMOOTH.has(key)) return SMOOTH.get(key);
  // se densifican los lados antes de suavizar: sólo se redondean las esquinas
  // (una toalla sigue siendo rectangular, una manga sigue siendo recta)
  let pts = [];
  const src = OUTLINES[id];
  for (let i = 0; i < src.length; i++) {
    const a = src[i], b = src[(i + 1) % src.length];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.06));
    for (let k = 0; k < n; k++) pts.push([a[0] + (b[0] - a[0]) * (k / n), a[1] + (b[1] - a[1]) * (k / n)]);
  }
  for (let k = 0; k < iters; k++) {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    pts = out;
  }
  SMOOTH.set(key, pts);
  return pts;
}

function bbox(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return { x0, y0, x1, y1 };
}

/**
 * Transformación de coordenadas del contorno (unidades de la prenda, y hacia
 * arriba) a la celda `cell` del atlas: píxeles del lienzo y UV de textura.
 */
export function cellMapper(cell, b) {
  const { size, cols, rows, pad } = ATLAS;
  const cw = size / cols, ch = size / rows;
  const cx = (cell % cols) * cw, cy = Math.floor(cell / cols) * ch;
  const bw = b.x1 - b.x0, bh = b.y1 - b.y0;
  const s = Math.min((cw * (1 - 2 * pad)) / bw, (ch * (1 - 2 * pad)) / bh);
  const ox = cx + (cw - bw * s) / 2, oy = cy + (ch - bh * s) / 2;
  const px = (x, y) => [ox + (x - b.x0) * s, oy + (b.y1 - y) * s];
  return {
    s, ox, oy, b,
    px,
    uv: (x, y) => { const [X, Y] = px(x, y); return [X / size, 1 - Y / size]; },
    /** transforma un contexto 2D para dibujar en coordenadas de la prenda */
    apply: (ctx) => ctx.setTransform(s, 0, 0, -s, ox - b.x0 * s, oy + b.y1 * s),
  };
}

/** Mapeo de la celda de cada tipo (por índice de GARMENT_TYPES) y de la prenda doblada. */
const MAPPERS = new Map();
export function typeMapper(typeIndex) {
  if (MAPPERS.has(typeIndex)) return MAPPERS.get(typeIndex);
  let m;
  if (typeIndex === FOLDED_CELL) m = cellMapper(FOLDED_CELL, { x0: 0, y0: 0, x1: 1, y1: 1 });
  else m = cellMapper(typeIndex, bbox(smoothOutline(GARMENT_TYPES[typeIndex].id)));
  MAPPERS.set(typeIndex, m);
  return m;
}

// ---------------------------------------------------------------------------
// Dibujo de detalles. `c` = color (blanco = tela, gris = sombra/costura),
// `h` = alturas (128 = tela, más claro = relieve, más oscuro = hendidura).
// ---------------------------------------------------------------------------
const WEAVE = { shirt: 'plain', uniform: 'plain', dress: 'plain', sheet: 'fine', pants: 'twill', shorts: 'twill', jacket: 'twill', socks: 'knit', underwear: 'knit', boxers: 'knit', towel: 'terry' };

function pathOf(ctx, pts) { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); }
function poly(ctx, pts, close = false) { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); if (close) ctx.closePath(); }

function makeDraw(c, h, px) {
  const u = 1 / px; // 1 píxel en unidades de prenda
  const set = (ctx, style, w) => { ctx.strokeStyle = style; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; };
  return {
    u,
    /** costura pespunteada: hendidura en relieve + puntadas visibles */
    stitch(pts, close = false) {
      set(h, 'rgb(96,96,96)', 2.2 * u); h.setLineDash([]); poly(h, pts, close); h.stroke();
      set(c, 'rgba(70,64,58,0.28)', 1.6 * u); c.setLineDash([5 * u, 3.5 * u]); poly(c, pts, close); c.stroke(); c.setLineDash([]);
    },
    /** costura cerrada (unión de piezas): línea hundida sin puntadas */
    seam(pts, close = false) {
      set(h, 'rgb(84,84,84)', 3 * u); poly(h, pts, close); h.stroke();
      set(c, 'rgba(60,54,48,0.22)', 2 * u); poly(c, pts, close); c.stroke();
    },
    /** banda (pretina, dobladillo ancho, puño): algo más oscura y elevada */
    band(pts, shade = 0.9, lift = 150) {
      c.fillStyle = `rgba(0,0,0,${1 - shade})`; pathOf(c, pts); c.fill();
      h.fillStyle = `rgb(${lift},${lift},${lift})`; pathOf(h, pts); h.fill();
    },
    fill(pts, rgba, height) { c.fillStyle = rgba; pathOf(c, pts); c.fill(); if (height != null) { h.fillStyle = `rgb(${height},${height},${height})`; pathOf(h, pts); h.fill(); } },
    button(x, y, r) {
      c.fillStyle = 'rgba(250,248,240,0.95)'; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
      c.strokeStyle = 'rgba(0,0,0,0.35)'; c.lineWidth = 1.2 * u; c.stroke();
      c.fillStyle = 'rgba(0,0,0,0.45)'; for (const [dx, dy] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) { c.beginPath(); c.arc(x + dx * r, y + dy * r, r * 0.13, 0, Math.PI * 2); c.fill(); }
      const g = h.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, 'rgb(220,220,220)'); g.addColorStop(1, 'rgb(170,170,170)');
      h.fillStyle = g; h.beginPath(); h.arc(x, y, r, 0, Math.PI * 2); h.fill();
    },
    ribs(x0, x1, y0, y1, step) {
      for (let x = x0; x <= x1 + 1e-6; x += step) {
        set(h, 'rgb(100,100,100)', 1.6 * u); poly(h, [[x, y0], [x, y1]]); h.stroke();
        set(c, 'rgba(0,0,0,0.07)', 1.4 * u); poly(c, [[x, y0], [x, y1]]); c.stroke();
      }
    },
    zipper(x, y0, y1) {
      c.fillStyle = 'rgba(30,30,34,0.85)'; c.fillRect(x - 0.012, y1, 0.024, y0 - y1);
      for (let y = y1; y < y0; y += 4 * u) { c.fillStyle = 'rgba(200,200,205,0.9)'; c.fillRect(x - 0.01, y, 0.02, 1.6 * u); }
      h.fillStyle = 'rgb(175,175,175)'; h.fillRect(x - 0.012, y1, 0.024, y0 - y1);
      c.fillStyle = 'rgba(190,190,196,1)'; c.fillRect(x - 0.016, y0 - 0.05, 0.032, 0.045); // tirador
    },
  };
}

const DETAILS = {
  shirt(d) {
    // cuello camisero, tapeta con botones, bolsillo de pecho, sisas y dobladillos
    d.band([[-0.085, 0.33], [0, 0.255], [0.085, 0.33], [0.13, 0.285], [0.02, 0.2], [0, 0.215], [-0.02, 0.2], [-0.13, 0.285]], 0.9, 160);
    d.stitch([[-0.11, 0.29], [-0.01, 0.215]]); d.stitch([[0.11, 0.29], [0.01, 0.215]]);
    d.seam([[-0.022, 0.215], [-0.022, -0.34]]); d.stitch([[0.022, 0.215], [0.022, -0.34]]);
    for (let y = 0.17; y > -0.3; y -= 0.095) d.button(0, y, 0.013);
    d.stitch([[-0.2, 0.13], [-0.2, 0.0], [-0.075, 0.0], [-0.075, 0.13]]); d.seam([[-0.2, 0.13], [-0.075, 0.13]]);
    for (const s of [-1, 1]) { d.seam([[s * 0.255, 0.3], [s * 0.25, 0.11]]); d.stitch([[s * 0.36, 0.055], [s * 0.44, 0.16]]); }
    d.stitch([[-0.24, -0.315], [0.24, -0.315]]);
  },
  uniform(d) {
    d.band([[-0.09, 0.34], [0, 0.25], [0.09, 0.34], [0.14, 0.29], [0, 0.19], [-0.14, 0.29]], 0.88, 160);
    d.seam([[0.0, 0.2], [0.0, -0.42]]); d.stitch([[0.035, 0.2], [0.035, -0.42]]);
    for (let y = 0.14; y > -0.38; y -= 0.1) d.button(0.017, y, 0.014);
    for (const s of [-1, 1]) {
      d.stitch([[s * 0.07, 0.12], [s * 0.07, -0.03], [s * 0.2, -0.03], [s * 0.2, 0.12]]);
      d.band([[s * 0.065, 0.16], [s * 0.205, 0.16], [s * 0.205, 0.11], [s * 0.065, 0.11]], 0.86, 165);
      d.seam([[s * 0.26, 0.31], [s * 0.25, 0.08]]);
      d.band([[s * 0.43, -0.28], [s * 0.55, -0.26], [s * 0.55, -0.32], [s * 0.44, -0.34]], 0.88, 150);
    }
    d.fill([[-0.21, -0.12], [-0.05, -0.12], [-0.05, -0.17], [-0.21, -0.17]], 'rgba(255,255,255,0.35)', 150); // etiqueta
    d.stitch([[-0.24, -0.395], [0.24, -0.395]]);
  },
  jacket(d) {
    d.band([[-0.08, 0.36], [0, 0.3], [0.08, 0.36], [0.16, 0.31], [0, 0.22], [-0.16, 0.31]], 0.85, 165);
    d.zipper(0, 0.25, -0.38);
    for (const s of [-1, 1]) {
      d.seam([[s * 0.27, 0.32], [s * 0.27, 0.06]]);
      d.band([[s * 0.08, -0.1], [s * 0.22, -0.1], [s * 0.22, -0.15], [s * 0.08, -0.15]], 0.85, 170);
      d.stitch([[s * 0.08, -0.15], [s * 0.08, -0.3], [s * 0.22, -0.3], [s * 0.22, -0.15]]);
      d.band([[s * 0.45, -0.31], [s * 0.58, -0.29], [s * 0.58, -0.36], [s * 0.45, -0.38]], 0.82, 150);
    }
    d.band([[-0.27, -0.32], [0.27, -0.32], [0.27, -0.38], [-0.27, -0.38]], 0.82, 150);
    d.ribs(-0.26, 0.26, -0.32, -0.38, 0.016);
  },
  pants(d) {
    // pretina con trabillas, bragueta, bolsillos delanteros, raya y bajos
    d.band([[-0.2, 0.5], [0.2, 0.5], [0.203, 0.43], [-0.203, 0.43]], 0.88, 160);
    d.stitch([[-0.2, 0.44], [0.2, 0.44]]); d.stitch([[-0.2, 0.49], [0.2, 0.49]]);
    for (const x of [-0.16, -0.06, 0.08, 0.17]) d.fill([[x - 0.008, 0.505], [x + 0.008, 0.505], [x + 0.008, 0.415], [x - 0.008, 0.415]], 'rgba(0,0,0,0.12)', 185);
    d.button(0.0, 0.465, 0.014);
    d.stitch([[0.045, 0.43], [0.045, 0.22], [0.0, 0.17]]); d.seam([[0, 0.43], [0, 0.1]]);
    for (const s of [-1, 1]) {
      d.stitch([[s * 0.11, 0.43], [s * 0.14, 0.36], [s * 0.2, 0.32]]);
      d.seam([[s * 0.13, 0.2], [s * 0.15, -0.49]]);
      d.stitch([[s * 0.24, 0.3], [s * 0.245, -0.49]]);
      d.stitch([[s * 0.05, -0.47], [s * 0.25, -0.47]]);
    }
  },
  shorts(d) {
    d.band([[-0.22, 0.25], [0.22, 0.25], [0.225, 0.19], [-0.225, 0.19]], 0.88, 160);
    d.stitch([[-0.22, 0.2], [0.22, 0.2]]);
    for (const x of [-0.17, 0.17]) d.fill([[x - 0.008, 0.255], [x + 0.008, 0.255], [x + 0.008, 0.18], [x - 0.008, 0.18]], 'rgba(0,0,0,0.12)', 185);
    d.stitch([[0.04, 0.19], [0.04, 0.07], [0, 0.04]]);
    for (const s of [-1, 1]) { d.stitch([[s * 0.12, 0.19], [s * 0.16, 0.12], [s * 0.23, 0.09]]); d.stitch([[s * 0.05, -0.2], [s * 0.28, -0.18]]); }
  },
  dress(d) {
    d.stitch([[-0.08, 0.455], [-0.04, 0.4], [0, 0.375], [0.04, 0.4], [0.08, 0.455]]);
    d.seam([[-0.135, 0.03], [0.135, 0.03]]);
    d.band([[-0.135, 0.06], [0.135, 0.06], [0.135, 0.02], [-0.135, 0.02]], 0.9, 150);
    for (let k = -3; k <= 3; k++) { const x0 = k * 0.035, x1 = k * 0.11; d.seam([[x0, 0.02], [x1, -0.48]]); }
    d.stitch([[-0.39, -0.475], [0.39, -0.475]]);
  },
  socks(d) {
    d.band([[-0.07, 0.34], [0.07, 0.34], [0.07, 0.22], [-0.07, 0.22]], 0.92, 150);
    d.ribs(-0.065, 0.065, 0.335, 0.225, 0.014);
    d.fill([[-0.08, -0.15], [0.0, -0.13], [0.0, -0.26], [-0.04, -0.26], [-0.08, -0.19]], 'rgba(0,0,0,0.16)', 140); // talón
    d.fill([[0.18, -0.1], [0.28, -0.17], [0.23, -0.26], [0.17, -0.26]], 'rgba(0,0,0,0.16)', 140); // puntera
    d.seam([[0.18, -0.11], [0.17, -0.26]]);
  },
  underwear(d) {
    d.band([[-0.24, 0.14], [0.24, 0.14], [0.235, 0.09], [-0.235, 0.09]], 0.82, 160);
    d.ribs(-0.23, 0.23, 0.135, 0.095, 0.02);
    for (const s of [-1, 1]) d.stitch([[s * 0.21, 0.02], [s * 0.1, -0.09], [s * 0.05, -0.2]]);
  },
  boxers(d) {
    d.band([[-0.25, 0.21], [0.25, 0.21], [0.255, 0.14], [-0.255, 0.14]], 0.8, 165);
    d.ribs(-0.24, 0.24, 0.205, 0.145, 0.022);
    d.stitch([[0.0, 0.14], [0.0, -0.03]]); d.stitch([[0.04, 0.14], [0.04, 0.02], [0.0, -0.02]]);
    d.button(0.02, 0.09, 0.011);
    for (const s of [-1, 1]) d.stitch([[s * 0.05, -0.19], [s * 0.28, -0.17]]);
    // cuadros tenues de estampado
    for (let x = -0.25; x <= 0.25; x += 0.07) d.fill([[x, 0.14], [x + 0.012, 0.14], [x + 0.012, -0.21], [x, -0.21]], 'rgba(0,0,0,0.07)');
    for (let y = 0.12; y >= -0.21; y -= 0.07) d.fill([[-0.29, y], [0.29, y], [0.29, y - 0.012], [-0.29, y - 0.012]], 'rgba(0,0,0,0.07)');
  },
  towel(d) {
    for (const s of [-1, 1]) {
      d.band([[-0.28, s * 0.37], [0.28, s * 0.37], [0.28, s * 0.32], [-0.28, s * 0.32]], 0.84, 120);
      d.stitch([[-0.28, s * 0.395], [0.28, s * 0.395]]); d.stitch([[-0.28, s * 0.3], [0.28, s * 0.3]]);
      d.band([[-0.28, s * 0.45], [0.28, s * 0.45], [0.28, s * 0.425], [-0.28, s * 0.425]], 0.9, 110);
    }
  },
  sheet(d) {
    d.band([[-0.5, 0.5], [0.5, 0.5], [0.5, 0.38], [-0.5, 0.38]], 0.95, 140);
    d.stitch([[-0.5, 0.385], [0.5, 0.385]]);
    d.stitch([[-0.5, -0.48], [0.5, -0.48]]);
    for (const s of [-1, 1]) d.stitch([[s * 0.485, 0.5], [s * 0.485, -0.5]]);
  },
};

function weave(kind, x, y, r) {
  switch (kind) {
    case 'twill': { const t = ((x + y) % 6) / 6; return Math.sin(t * Math.PI * 2) * 0.5 + (r - 0.5) * 0.4; }
    case 'knit': { const v = Math.abs(((x % 6) / 6) - 0.5) * 2; const w = Math.sin((y + (x % 12 < 6 ? 0 : 3)) / 6 * Math.PI * 2); return (1 - v) * 0.6 + w * 0.15 + (r - 0.5) * 0.3; }
    case 'terry': return (r - 0.5) * 1.6;
    case 'fine': return (((x >> 1) + (y >> 1)) & 1 ? 0.25 : -0.25) + (r - 0.5) * 0.2;
    default: return (((x / 3 | 0) + (y / 3 | 0)) & 1 ? Math.sin(x * 2.1) : Math.sin(y * 2.1)) * 0.4 + (r - 0.5) * 0.3;
  }
}

let ATLAS_TEX = null;
/** Texturas del atlas (se generan una sola vez). */
export function garmentAtlas() {
  if (ATLAS_TEX) return ATLAS_TEX;
  const S = ATLAS.size;
  const mk = () => { const cv = document.createElement('canvas'); cv.width = cv.height = S; return cv; };
  const cv = mk(), hv = mk();
  const c = cv.getContext('2d'), h = hv.getContext('2d');
  c.fillStyle = '#f2f0ec'; c.fillRect(0, 0, S, S);
  h.fillStyle = 'rgb(128,128,128)'; h.fillRect(0, 0, S, S);
  const cellKind = new Uint8Array(ATLAS.cols * ATLAS.rows);
  const kinds = ['plain', 'twill', 'knit', 'terry', 'fine'];
  GARMENT_TYPES.forEach((T, i) => {
    const m = typeMapper(i);
    cellKind[i] = kinds.indexOf(WEAVE[T.id] || 'plain');
    for (const ctx of [c, h]) { ctx.save(); m.apply(ctx); }
    // sombra de tela sobre los bordes (algo más oscuro: grosor de la prenda)
    const pts = smoothOutline(T.id);
    c.lineWidth = 6 / m.s; c.strokeStyle = 'rgba(0,0,0,0.1)'; pathOf(c, pts); c.stroke();
    h.lineWidth = 8 / m.s; h.strokeStyle = 'rgb(112,112,112)'; pathOf(h, pts); h.stroke();
    DETAILS[T.id]?.(makeDraw(c, h, m.s));
    for (const ctx of [c, h]) ctx.restore();
  });
  // prenda doblada: capas apiladas
  {
    const m = typeMapper(FOLDED_CELL);
    for (const ctx of [c, h]) { ctx.save(); m.apply(ctx); }
    const d = makeDraw(c, h, m.s);
    for (let y = 0.12; y < 1; y += 0.22) d.seam([[0.02, y], [0.98, y]]);
    d.stitch([[0.05, 0.95], [0.95, 0.95]]);
    for (const ctx of [c, h]) ctx.restore();
    cellKind[FOLDED_CELL] = 0;
  }
  // trama de tela por píxel + manchitas leves de uso
  const id = c.getImageData(0, 0, S, S), d = id.data;
  const hd = h.getImageData(0, 0, S, S).data;
  const hf = new Float32Array(S * S);
  const cw = S / ATLAS.cols, ch = S / ATLAS.rows;
  let seed = 9;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let q = 0, p = 0; q < S * S; q++, p += 4) {
    const x = q % S, y = (q / S) | 0;
    const kind = kinds[cellKind[Math.min(ATLAS.rows - 1, (y / ch) | 0) * ATLAS.cols + Math.min(ATLAS.cols - 1, (x / cw) | 0)]];
    const w = weave(kind, x, y, rnd());
    const k = 1 + w * (kind === 'terry' ? 0.07 : 0.04);
    d[p] = Math.min(255, d[p] * k); d[p + 1] = Math.min(255, d[p + 1] * k); d[p + 2] = Math.min(255, d[p + 2] * k);
    hf[q] = hd[p] / 255 + w * (kind === 'terry' ? 0.05 : 0.025);
  }
  // manchas suaves (ropa usada)
  c.putImageData(id, 0, 0);
  for (let i = 0; i < 260; i++) {
    const x = rnd() * S, y = rnd() * S, r = 10 + rnd() * 50;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(90,75,55,${0.02 + rnd() * 0.03})`); g.addColorStop(1, 'rgba(90,75,55,0)');
    c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const map = new THREE.CanvasTexture(cv);
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = new THREE.CanvasTexture(heightToNormal(hf, S, 5));
  for (const t of [map, normalMap]) { t.anisotropy = 8; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.generateMipmaps = true; }
  ATLAS_TEX = { map, normalMap };
  return ATLAS_TEX;
}
