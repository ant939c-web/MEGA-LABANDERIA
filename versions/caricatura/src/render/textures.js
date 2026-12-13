// Generador de texturas procedurales (canvas) con mapas de normales.
// Todas las texturas son "tileables" (se repiten sin costuras).
import * as THREE from 'three';

const cache = new Map();

export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

function makePerm(seed) {
  const r = rng(seed * 9973 + 7);
  const p = new Uint8Array(512);
  const a = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  for (let i = 0; i < 512; i++) p[i] = a[i & 255];
  const vals = new Float32Array(256);
  for (let i = 0; i < 256; i++) vals[i] = r();
  return { p, vals };
}

export class Noise {
  constructor(seed = 1) { const { p, vals } = makePerm(seed); this.p = p; this.v = vals; }
  // ruido de valor periódico (tileable) en [0,1]
  n2(x, y, period) {
    const p = this.p, v = this.v;
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const x0 = ((xi % period) + period) % period, y0 = ((yi % period) + period) % period;
    const x1 = (x0 + 1) % period, y1 = (y0 + 1) % period;
    const a = v[p[p[x0 & 255] + (y0 & 255)]], b = v[p[p[x1 & 255] + (y0 & 255)]];
    const c = v[p[p[x0 & 255] + (y1 & 255)]], d = v[p[p[x1 & 255] + (y1 & 255)]];
    const u = xf * xf * (3 - 2 * xf), w = yf * yf * (3 - 2 * yf);
    return a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w;
  }
  fbm(x, y, period, oct = 4, gain = 0.5) {
    let sum = 0, amp = 0.5, f = 1, norm = 0;
    for (let i = 0; i < oct; i++) {
      sum += amp * this.n2(x * f, y * f, period * f);
      norm += amp; amp *= gain; f *= 2;
    }
    return sum / norm;
  }
}

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}

const clamp = (v, a = 0, b = 255) => (v < a ? a : v > b ? b : v);
export function hexToRgb(hex) {
  const c = new THREE.Color(hex);
  return [c.r * 255, c.g * 255, c.b * 255];
}

/**
 * Crea una textura a partir de una función por píxel que devuelve [r,g,b,h]
 * (h = altura 0..1 usada para generar el mapa normal).
 */
/** Altura (Float32, size×size, tileable) → canvas de mapa normal por Sobel. */
export function heightToNormal(h, size, normalStrength = 2) {
  const nc = canvas(size);
  const nctx = nc.getContext('2d');
  const nimg = nctx.createImageData(size, size);
  const H = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (H(x + 1, y - 1) + 2 * H(x + 1, y) + H(x + 1, y + 1)) - (H(x - 1, y - 1) + 2 * H(x - 1, y) + H(x - 1, y + 1));
      const dy = (H(x - 1, y + 1) + 2 * H(x, y + 1) + H(x + 1, y + 1)) - (H(x - 1, y - 1) + 2 * H(x, y - 1) + H(x + 1, y - 1));
      const nx = -dx * normalStrength, ny = dy * normalStrength, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      const i = (y * size + x) * 4;
      nimg.data[i] = (nx / l * 0.5 + 0.5) * 255;
      nimg.data[i + 1] = (ny / l * 0.5 + 0.5) * 255;
      nimg.data[i + 2] = (nz / l * 0.5 + 0.5) * 255;
      nimg.data[i + 3] = 255;
    }
  }
  nctx.putImageData(nimg, 0, 0);
  return nc;
}


/**
 * CARICATURA: textura "pintada". Se borra el grano fino (desenfoque de caja
 * separable con envoltura, la textura sigue siendo repetible), se reduce la
 * variación respecto al color medio y se aviva la saturación. Los dibujos
 * grandes (juntas, ladrillos, tablones, baldosas) se conservan.
 */
function toonFlatten(d, size) {
  const r = Math.max(1, Math.round(size / 200));
  const tmp = new Float32Array(size * size * 3);
  const n = 2 * r + 1;
  // horizontal
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let a = 0, b = 0, c = 0;
    for (let k = -r; k <= r; k++) { const i = (y * size + ((x + k + size) % size)) * 4; a += d[i]; b += d[i + 1]; c += d[i + 2]; }
    const o = (y * size + x) * 3; tmp[o] = a / n; tmp[o + 1] = b / n; tmp[o + 2] = c / n;
  }
  // vertical + media
  let mr = 0, mg = 0, mb = 0;
  const out = new Float32Array(size * size * 3);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let a = 0, b = 0, c = 0;
    for (let k = -r; k <= r; k++) { const o = (((y + k + size) % size) * size + x) * 3; a += tmp[o]; b += tmp[o + 1]; c += tmp[o + 2]; }
    const o = (y * size + x) * 3; out[o] = a / n; out[o + 1] = b / n; out[o + 2] = c / n;
    mr += out[o]; mg += out[o + 1]; mb += out[o + 2];
  }
  const N = size * size; mr /= N; mg /= N; mb /= N;
  for (let p = 0; p < N; p++) {
    const o = p * 3, i = p * 4;
    let R = mr + (out[o] - mr) * 0.78, G = mg + (out[o + 1] - mg) * 0.78, B = mb + (out[o + 2] - mb) * 0.78;
    const l = 0.2126 * R + 0.7152 * G + 0.0722 * B;
    R = l + (R - l) * 1.2; G = l + (G - l) * 1.2; B = l + (B - l) * 1.2;
    d[i] = clamp(R); d[i + 1] = clamp(G); d[i + 2] = clamp(B);
  }
}

function generate(key, size, fn, { normalStrength = 2, repeat = 1, roughFn = null, emissiveFn = null } = {}) {
  if (cache.has(key)) return cache.get(key);
  const c = canvas(size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const h = new Float32Array(size * size);
  const rough = roughFn ? new Uint8ClampedArray(size * size * 4) : null;
  const emis = emissiveFn ? new Uint8ClampedArray(size * size * 4) : null;
  const out = [0, 0, 0, 0];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      fn(u, v, out, x, y);
      const i = (y * size + x) * 4;
      img.data[i] = clamp(out[0]); img.data[i + 1] = clamp(out[1]); img.data[i + 2] = clamp(out[2]); img.data[i + 3] = 255;
      h[y * size + x] = out[3];
      if (rough) { const r = clamp(roughFn(u, v, out) * 255); rough[i] = rough[i + 1] = rough[i + 2] = r; rough[i + 3] = 255; }
      if (emis) { const e = emissiveFn(u, v, out); emis[i] = clamp(e[0]); emis[i + 1] = clamp(e[1]); emis[i + 2] = clamp(e[2]); emis[i + 3] = 255; }
    }
  }
  toonFlatten(img.data, size);
  ctx.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  // mapa normal por Sobel (con envoltura, para que siga siendo tileable)
  const nc = heightToNormal(h, size, normalStrength);
  const normalMap = new THREE.CanvasTexture(nc);
  const res = { map, normalMap };
  if (rough) {
    const rc = canvas(size); const rctx = rc.getContext('2d');
    const rimg = rctx.createImageData(size, size); rimg.data.set(rough); rctx.putImageData(rimg, 0, 0);
    res.roughnessMap = new THREE.CanvasTexture(rc);
  }
  if (emis) {
    const ec = canvas(size); const ectx = ec.getContext('2d');
    const eimg = ectx.createImageData(size, size); eimg.data.set(emis); ectx.putImageData(eimg, 0, 0);
    res.emissiveMap = new THREE.CanvasTexture(ec);
    res.emissiveMap.colorSpace = THREE.SRGBColorSpace;
  }
  for (const t of Object.values(res)) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat, repeat);
    t.anisotropy = 8;
    t.generateMipmaps = true;
  }
  cache.set(key, res);
  return res;
}

export function cloneSet(set, rx, ry = rx) {
  const out = {};
  for (const [k, t] of Object.entries(set)) {
    const c = t.clone();
    c.needsUpdate = true;
    c.repeat.set(rx, ry);
    out[k] = c;
  }
  return out;
}

// ---------------- Generadores ----------------

export function concrete(color = '#8a8a86', seed = 1, size = 512) {
  const n = new Noise(seed), base = hexToRgb(color);
  return generate(`concrete:${color}:${seed}`, size, (u, v, o) => {
    const big = n.fbm(u * 4, v * 4, 4, 4);
    const fine = n.n2(u * 128, v * 128, 128);
    const stain = Math.max(0, n.fbm(u * 3 + 7, v * 3 + 3, 3, 3) - 0.55) * 2.2;
    const crack = Math.abs(n.fbm(u * 6 + 11, v * 6, 6, 3) - 0.5) < 0.008 ? 0.6 : 1;
    const k = (0.82 + big * 0.3 + fine * 0.08 - stain * 0.35) * crack;
    o[0] = base[0] * k; o[1] = base[1] * k; o[2] = base[2] * k;
    o[3] = big * 0.5 + fine * 0.15 - (crack < 1 ? 0.3 : 0);
  }, { normalStrength: 1.5, roughFn: (u, v, o) => 0.75 + (o[3] - 0.3) * 0.3 });
}

export function tiles(color = '#e8e8e8', grout = '#9a9a9a', count = 8, seed = 2, opts = {}) {
  const n = new Noise(seed), c = hexToRgb(color), g = hexToRgb(grout);
  const var2 = opts.alt ? hexToRgb(opts.alt) : null;
  const marbleVein = opts.marble;
  return generate(`tiles:${color}:${grout}:${count}:${seed}:${opts.alt}:${marbleVein}`, 512, (u, v, o) => {
    const fu = u * count, fv = v * count;
    const tx = Math.floor(fu), ty = Math.floor(fv);
    const lx = fu - tx, ly = fv - ty;
    const gw = 0.045;
    const isG = lx < gw || ly < gw;
    const tileVar = n.n2(tx * 1.37 + 0.5, ty * 2.11 + 0.5, 64) * 0.12 - 0.06;
    let col = var2 && ((tx + ty) & 1) ? var2 : c;
    let k = 1 + tileVar + n.n2(u * 90, v * 90, 90) * 0.05;
    if (marbleVein) {
      const w = n.fbm(u * 3 + tx * 0.3, v * 3, 3, 5);
      const vein = Math.pow(1 - Math.abs(Math.sin((u * 8 + w * 9) * Math.PI)), 12);
      k -= vein * 0.35;
    }
    if (isG) { o[0] = g[0]; o[1] = g[1]; o[2] = g[2]; o[3] = 0; }
    else {
      const bevel = Math.min(lx - gw, ly - gw, 1 - lx, 1 - ly);
      o[0] = col[0] * k; o[1] = col[1] * k; o[2] = col[2] * k; o[3] = Math.min(1, bevel * 12) * 0.8;
    }
  }, { normalStrength: 3, roughFn: (u, v, o) => (o[3] === 0 ? 0.9 : (opts.gloss ? 0.12 : 0.35)) });
}

export function marble(color = '#efe9df', vein = '#8f8070', seed = 3) {
  const n = new Noise(seed), c = hexToRgb(color), vc = hexToRgb(vein);
  return generate(`marble:${color}:${vein}:${seed}`, 512, (u, v, o) => {
    const w = n.fbm(u * 4, v * 4, 4, 5);
    const t = Math.pow(1 - Math.abs(Math.sin((u * 3 + v * 2 + w * 4) * Math.PI)), 10);
    const t2 = Math.pow(1 - Math.abs(Math.sin((v * 5 + w * 6) * Math.PI)), 30) * 0.5;
    const m = Math.min(1, t + t2);
    const k = 0.95 + n.n2(u * 40, v * 40, 40) * 0.06;
    o[0] = (c[0] * (1 - m) + vc[0] * m) * k; o[1] = (c[1] * (1 - m) + vc[1] * m) * k; o[2] = (c[2] * (1 - m) + vc[2] * m) * k;
    o[3] = 0.5;
  }, { normalStrength: 0.4, roughFn: () => 0.12 });
}

export function brick(color = '#8e3b2a', mortar = '#b8ab98', seed = 4) {
  const n = new Noise(seed), c = hexToRgb(color), m = hexToRgb(mortar);
  return generate(`brick:${color}:${mortar}:${seed}`, 512, (u, v, o) => {
    const rows = 16, cols = 8;
    const fv = v * rows, ry = Math.floor(fv);
    const fu = u * cols + (ry & 1 ? 0.5 : 0), rx = Math.floor(fu);
    const lx = fu - rx, ly = fv - ry;
    const mort = lx < 0.05 || ly < 0.1;
    const bv = n.n2(rx * 3.1 + 0.5, ry * 1.7 + 0.5, 64);
    const grit = n.n2(u * 140, v * 140, 140);
    const soot = n.fbm(u * 2, v * 2, 2, 4);
    if (mort) { const k = 0.9 + grit * 0.2; o[0] = m[0] * k; o[1] = m[1] * k; o[2] = m[2] * k; o[3] = 0.05 + grit * 0.05; }
    else {
      const k = (0.75 + bv * 0.45 + grit * 0.12) * (0.8 + soot * 0.3);
      o[0] = c[0] * k; o[1] = c[1] * k; o[2] = c[2] * k * 0.95; o[3] = 0.6 + grit * 0.15;
    }
  }, { normalStrength: 2.5, roughFn: (u, v, o) => 0.85 });
}

export function wood(color = '#8a5a35', seed = 5, planks = 6) {
  const n = new Noise(seed), c = hexToRgb(color);
  return generate(`wood:${color}:${seed}:${planks}`, 512, (u, v, o) => {
    const pv = v * planks, py = Math.floor(pv), ly = pv - py;
    const off = n.n2(py * 3.3 + 0.5, 0.5, 64);
    const fu = (u + off) % 1;
    const pl = Math.floor(fu * 2);
    const seam = ly < 0.03 || ((fu * 2) % 1) < 0.006;
    const grain = Math.sin((ly * 18 + n.fbm(fu * 4, ly + py, 4, 3) * 9) * Math.PI) * 0.5 + 0.5;
    const tone = 0.75 + n.n2(py * 5.1 + pl * 2.3 + 0.5, 0.3, 64) * 0.4;
    const k = (0.82 + grain * 0.22) * tone;
    if (seam) { o[0] = c[0] * 0.35; o[1] = c[1] * 0.35; o[2] = c[2] * 0.35; o[3] = 0; }
    else { o[0] = c[0] * k; o[1] = c[1] * k; o[2] = c[2] * k; o[3] = 0.5 + grain * 0.1; }
  }, { normalStrength: 1.6, roughFn: (u, v, o) => 0.55 });
}

export function metalPlate(color = '#8d9399', seed = 6) {
  const n = new Noise(seed), c = hexToRgb(color);
  return generate(`plate:${color}:${seed}`, 512, (u, v, o) => {
    const cells = 16;
    const fu = u * cells, fv = v * cells;
    const cx = Math.floor(fu), cy = Math.floor(fv);
    const lx = fu - cx - 0.5, ly = fv - cy - 0.5;
    const dir = (cx + cy) & 1;
    const a = dir ? lx + ly : lx - ly, b = dir ? lx - ly : lx + ly;
    const tread = Math.max(0, 1 - Math.hypot(a * 1.0, b * 4.5) * 3.2);
    const scratch = n.n2(u * 200, v * 8, 200) > 0.82 ? 0.12 : 0;
    const dirt = n.fbm(u * 3, v * 3, 3, 4);
    const k = 0.75 + tread * 0.35 + scratch - dirt * 0.25;
    o[0] = c[0] * k; o[1] = c[1] * k; o[2] = c[2] * k; o[3] = tread;
  }, { normalStrength: 4, roughFn: (u, v, o) => 0.35 + (1 - o[3]) * 0.25 });
}

export function paintedMetal(color = '#c8ccd0', seed = 7, wear = 0.3) {
  const n = new Noise(seed), c = hexToRgb(color);
  return generate(`paint:${color}:${seed}:${wear}`, 256, (u, v, o) => {
    const chip = n.fbm(u * 8, v * 8, 8, 4) > 1 - wear * 0.45;
    const fine = n.n2(u * 120, v * 120, 120) * 0.06;
    const streak = n.n2(u * 4, v * 60, 4) * 0.08 * wear;
    const k = 0.92 + fine - streak;
    if (chip) { o[0] = 110 * k; o[1] = 108 * k; o[2] = 104 * k; o[3] = 0; }
    else { o[0] = c[0] * k; o[1] = c[1] * k; o[2] = c[2] * k; o[3] = 0.2; }
  }, { normalStrength: 1.2, roughFn: (u, v, o) => (o[3] === 0 ? 0.45 : 0.4) });
}

export function stone(color = '#7d776e', seed = 8) {
  const n = new Noise(seed), c = hexToRgb(color);
  return generate(`stone:${color}:${seed}`, 512, (u, v, o) => {
    const rows = 6; const fv = v * rows; const ry = Math.floor(fv);
    const w = 3 + (ry % 2);
    const fu = u * w + n.n2(ry * 2.7 + 0.5, 0.5, 32) * 0.7; const rx = Math.floor(fu);
    const lx = fu - rx, ly = fv - ry;
    const edge = Math.min(lx, 1 - lx, ly, 1 - ly);
    const mort = edge < 0.04;
    const bv = n.n2(rx * 4.1 + ry * 1.3 + 0.5, 0.2, 64);
    const rough = n.fbm(u * 16, v * 16, 16, 4);
    const moss = Math.max(0, n.fbm(u * 3 + 5, v * 3, 3, 4) - 0.6) * 2;
    if (mort) { o[0] = 60; o[1] = 56; o[2] = 50; o[3] = 0; }
    else {
      const k = 0.65 + bv * 0.45 + rough * 0.25;
      o[0] = c[0] * k * (1 - moss * 0.4); o[1] = c[1] * k * (1 + moss * 0.1); o[2] = c[2] * k * (1 - moss * 0.5);
      o[3] = Math.min(1, edge * 6) * 0.6 + rough * 0.4;
    }
  }, { normalStrength: 3.5, roughFn: () => 0.9 });
}

export function bamboo(color = '#c9a55a', seed = 9) {
  const n = new Noise(seed), c = hexToRgb(color);
  return generate(`bamboo:${color}:${seed}`, 512, (u, v, o) => {
    const stalks = 10; const fu = u * stalks; const sx = Math.floor(fu); const lx = fu - sx;
    const off = n.n2(sx * 3.7 + 0.5, 0.5, 32);
    const fv = (v * 3 + off) % 1;
    const node = Math.abs(fv - 0.5) < 0.012;
    const round = Math.sin(lx * Math.PI);
    const k = (0.6 + round * 0.5) * (0.9 + n.n2(u * 60, v * 4, 60) * 0.2) * (node ? 0.6 : 1);
    o[0] = c[0] * k; o[1] = c[1] * k; o[2] = c[2] * k * 0.9; o[3] = round * 0.8 + (node ? 0.3 : 0);
  }, { normalStrength: 2.5, roughFn: () => 0.5 });
}

export function scifiPanel(color = '#2a3140', line = '#00e5ff', seed = 10) {
  const n = new Noise(seed), c = hexToRgb(color), l = hexToRgb(line);
  return generate(`scifi:${color}:${line}:${seed}`, 512, (u, v, o) => {
    const p = 4; const fu = u * p, fv = v * p; const px = Math.floor(fu), py = Math.floor(fv);
    const lx = fu - px, ly = fv - py;
    const sub = n.n2(px + 0.5, py + 0.5, 16) > 0.5;
    const edge = Math.min(lx, 1 - lx, ly, 1 - ly);
    const seam = edge < 0.015;
    const inner = sub && Math.min(Math.abs(lx - 0.5), Math.abs(ly - 0.5)) < 0.01;
    const k = 0.85 + n.n2(u * 100, v * 100, 100) * 0.1 + (sub ? 0.08 : 0);
    if (seam) { o[0] = 15; o[1] = 18; o[2] = 24; o[3] = 0; }
    else if (inner) { o[0] = l[0] * 0.5; o[1] = l[1] * 0.5; o[2] = l[2] * 0.5; o[3] = 0.4; }
    else { o[0] = c[0] * k; o[1] = c[1] * k; o[2] = c[2] * k; o[3] = 0.6 + Math.min(edge * 8, 0.3); }
  }, {
    normalStrength: 3, roughFn: () => 0.3,
    emissiveFn: (u, v, o) => (o[3] === 0.4 ? l : [0, 0, 0]),
  });
}

export function ice(color = '#bfe6ff', seed = 11) {
  const n = new Noise(seed), c = hexToRgb(color);
  return generate(`ice:${color}:${seed}`, 512, (u, v, o) => {
    const f = n.fbm(u * 5, v * 5, 5, 5);
    const crack = Math.abs(n.fbm(u * 4 + 3, v * 4, 4, 4) - 0.5) < 0.01 ? 1 : 0;
    const k = 0.85 + f * 0.25 + crack * 0.25;
    o[0] = c[0] * k; o[1] = c[1] * k; o[2] = Math.min(255, c[2] * k * 1.05); o[3] = f * 0.4 - crack * 0.3;
  }, { normalStrength: 1.2, roughFn: () => 0.08 });
}

export function basalt(color = '#2b2523', lava = '#ff5a00', seed = 12) {
  const n = new Noise(seed), c = hexToRgb(color), l = hexToRgb(lava);
  return generate(`basalt:${color}:${lava}:${seed}`, 512, (u, v, o) => {
    const f = n.fbm(u * 6, v * 6, 6, 5);
    const cr = Math.abs(n.fbm(u * 3 + 9, v * 3 + 1, 3, 4) - 0.5);
    const glow = cr < 0.018 ? 1 - cr / 0.018 : 0;
    const k = 0.6 + f * 0.6;
    o[0] = c[0] * k + l[0] * glow * 0.6; o[1] = c[1] * k + l[1] * glow * 0.4; o[2] = c[2] * k; o[3] = f * 0.8 - glow * 0.4;
    o.glow = glow;
  }, {
    normalStrength: 3, roughFn: () => 0.8,
    emissiveFn: (u, v, o) => [l[0] * o.glow, l[1] * o.glow, l[2] * o.glow],
  });
}

export function fabric(seed = 13) {
  const n = new Noise(seed);
  return generate(`fabric:${seed}`, 256, (u, v, o) => {
    const t = 64;
    const wx = Math.sin(u * t * Math.PI * 2) * 0.5 + 0.5;
    const wy = Math.sin(v * t * Math.PI * 2) * 0.5 + 0.5;
    const over = ((Math.floor(u * t) + Math.floor(v * t)) & 1) ? wx : wy;
    const fuzz = n.n2(u * 128, v * 128, 128);
    const k = 200 + over * 40 + fuzz * 15;
    o[0] = o[1] = o[2] = k; o[3] = over * 0.6 + fuzz * 0.2;
  }, { normalStrength: 2.2, roughFn: () => 0.92 });
}

/**
 * Tela de prenda (estilo animado realista): trama fina, pliegues y arrugas
 * largas, dobladillo con costura en los bordes del patrón y leves manchas.
 * El color lo pone cada instancia; aquí sólo luminancia y relieve.
 */
export function cloth(seed = 21) {
  const n = new Noise(seed);
  const rand = rng(seed * 7 + 1);
  // pliegues: crestas sinuosas en direcciones aleatorias
  const folds = [];
  for (let i = 0; i < 9; i++) folds.push({ a: rand() * Math.PI, f: 1.5 + rand() * 3, ph: rand() * 6.28, w: 0.07 + rand() * 0.1, k: 0.35 + rand() * 0.5 });
  return generate(`cloth:${seed}`, 512, (u, v, o) => {
    const t = 128;
    const wx = Math.sin(u * t * Math.PI * 2) * 0.5 + 0.5;
    const wy = Math.sin(v * t * Math.PI * 2) * 0.5 + 0.5;
    const weave = ((Math.floor(u * t) + Math.floor(v * t)) & 1) ? wx : wy;
    let fold = 0;
    for (const f of folds) {
      const d = Math.cos(f.a) * u + Math.sin(f.a) * v;
      const wob = Math.sin((Math.sin(f.a) * u - Math.cos(f.a) * v) * f.f * 6.28 + f.ph) * 0.05;
      const q = ((d + wob + f.ph) % 0.5 + 0.5) % 0.5 - 0.25;
      fold += f.k * Math.exp(-(q * q) / (f.w * f.w * 0.5));
    }
    const fuzz = n.n2(u * 64, v * 64, 64);
    const mottle = n.n2(u * 6, v * 6, 6);
    // dobladillo + costura (los UV de cada prenda cubren su silueta)
    const e = Math.min(u, v, 1 - u, 1 - v);
    const hem = e < 0.035 ? 1 : 0;
    const stitch = e > 0.04 && e < 0.05 && (Math.floor((u + v) * 160) & 1) ? 1 : 0;
    // tela limpia: trama suave, pliegues anchos y poco contraste (nada de vetas de mármol)
    let k = 230 + weave * 12 + fuzz * 5 - fold * 14 + (mottle - 0.5) * 9 - hem * 14 - stitch * 26;
    o[0] = o[1] = o[2] = k;
    o[3] = weave * 0.08 + fold * 0.5 + hem * 0.22 - stitch * 0.06;
  }, { normalStrength: 2.2 });
}

export function asphalt(seed = 14) {
  const n = new Noise(seed);
  return generate(`asphalt:${seed}`, 512, (u, v, o) => {
    const g = n.n2(u * 200, v * 200, 200), f = n.fbm(u * 4, v * 4, 4, 4);
    const k = 45 + g * 30 + f * 25;
    o[0] = k; o[1] = k; o[2] = k * 1.03; o[3] = g * 0.6;
  }, { normalStrength: 2, roughFn: () => 0.9 });
}

export function carpet(color = '#7a1f2b', pattern = '#d4a63a', seed = 15) {
  const n = new Noise(seed), c = hexToRgb(color), p = hexToRgb(pattern);
  return generate(`carpet:${color}:${pattern}:${seed}`, 512, (u, v, o) => {
    const du = (u * 4) % 1 - 0.5, dv = (v * 4) % 1 - 0.5;
    const d = Math.abs(du) + Math.abs(dv);
    const ring = Math.abs(d - 0.32) < 0.03 || Math.abs(d - 0.12) < 0.02;
    const fz = n.n2(u * 256, v * 256, 256) * 0.15;
    const col = ring ? p : c;
    const k = 0.85 + fz;
    o[0] = col[0] * k; o[1] = col[1] * k; o[2] = col[2] * k; o[3] = fz;
  }, { normalStrength: 1.5, roughFn: () => 1 });
}

export function plaster(color = '#e9e2d0', seed = 16) {
  const n = new Noise(seed), c = hexToRgb(color);
  return generate(`plaster:${color}:${seed}`, 256, (u, v, o) => {
    const f = n.fbm(u * 8, v * 8, 8, 4);
    const k = 0.9 + f * 0.15;
    o[0] = c[0] * k; o[1] = c[1] * k; o[2] = c[2] * k; o[3] = f * 0.4;
  }, { normalStrength: 1.2, roughFn: () => 0.85 });
}

export function snow(seed = 17) {
  const n = new Noise(seed);
  return generate(`snow:${seed}`, 256, (u, v, o) => {
    const f = n.fbm(u * 6, v * 6, 6, 4);
    const k = 225 + f * 30;
    o[0] = k * 0.96; o[1] = k * 0.98; o[2] = k; o[3] = f;
  }, { normalStrength: 1.5, roughFn: () => 0.7 });
}

/** Textura de texto/cartel (no tileable). */
export function label(text, { w = 1024, h = 256, bg = '#1b1f2a', fg = '#ffffff', font = '900 150px Inter, Arial Black, sans-serif', stroke = null, accent = null, sub = null } = {}) {
  const key = `label:${text}:${w}:${h}:${bg}:${fg}:${font}:${stroke}:${accent}:${sub}`;
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  if (bg) {
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    if (accent) {
      ctx.fillStyle = accent;
      ctx.fillRect(0, 0, w, h * 0.06); ctx.fillRect(0, h * 0.94, w, h * 0.06);
    }
  }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = font;
  let size = parseInt(font.match(/(\d+)px/)[1], 10);
  while (ctx.measureText(text).width > w * 0.92 && size > 10) { size -= 4; ctx.font = font.replace(/\d+px/, size + 'px'); }
  const y = sub ? h * 0.4 : h / 2;
  if (stroke) { ctx.lineWidth = size * 0.12; ctx.strokeStyle = stroke; ctx.strokeText(text, w / 2, y); }
  ctx.fillStyle = fg; ctx.fillText(text, w / 2, y);
  if (sub) {
    ctx.font = font.replace(/\d+px/, Math.round(size * 0.38) + 'px');
    ctx.fillStyle = accent || fg; ctx.fillText(sub, w / 2, h * 0.78);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  cache.set(key, t);
  return t;
}

/** Sprite circular suave para partículas. */
export function softSprite(kind = 'soft') {
  const key = 'sprite:' + kind;
  if (cache.has(key)) return cache.get(key);
  const s = 128;
  const c = document.createElement('canvas'); c.width = c.height = s;
  const ctx = c.getContext('2d');
  if (kind === 'bubble') {
    const g = ctx.createRadialGradient(s * 0.5, s * 0.5, s * 0.3, s * 0.5, s * 0.5, s * 0.48);
    g.addColorStop(0, 'rgba(255,255,255,0.15)'); g.addColorStop(0.8, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(s / 2, s / 2, s * 0.48, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.beginPath(); ctx.arc(s * 0.36, s * 0.34, s * 0.08, 0, Math.PI * 2); ctx.fill();
  } else if (kind === 'spark') {
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.2, 'rgba(255,255,255,0.8)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(s / 2, 4); ctx.lineTo(s / 2, s - 4); ctx.moveTo(4, s / 2); ctx.lineTo(s - 4, s / 2); ctx.stroke();
  } else {
    const n = new Noise(77);
    const img = ctx.createImageData(s, s);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const dx = x / s - 0.5, dy = y / s - 0.5;
      const d = Math.hypot(dx, dy) * 2;
      const puff = kind === 'smoke' ? 0.6 + n.fbm(x / s * 4, y / s * 4, 4, 4) * 0.8 : 1;
      const a = Math.max(0, 1 - d) ** 1.6 * puff;
      const i = (y * s + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = clamp(a * 255);
    }
    ctx.putImageData(img, 0, 0);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, t);
  return t;
}

/** Chapa grecada de techo industrial (nervios paralelos) con leve suciedad. */
export function deck(color = '#6a6f76', seed = 16) {
  const n = new Noise(seed), c = hexToRgb(color);
  return generate(`deck:${color}:${seed}`, 512, (u, v, o) => {
    const ribs = 16;
    const f = (u * ribs) % 1;
    // perfil trapezoidal: valle plano, flanco, cresta plana
    const h = f < 0.3 ? 0 : f < 0.42 ? (f - 0.3) / 0.12 : f < 0.78 ? 1 : f < 0.9 ? 1 - (f - 0.78) / 0.12 : 0;
    const flank = (f > 0.3 && f < 0.42) ? 0.82 : (f > 0.78 && f < 0.9) ? 1.12 : 1;
    const dirt = n.fbm(u * 2, v * 2, 2, 4);
    const seam = (v * 4) % 1 < 0.012 ? 0.7 : 1;
    const k = (0.86 + h * 0.08 + n.n2(u * 120, v * 120, 120) * 0.04 - dirt * 0.14) * flank * seam;
    o[0] = c[0] * k; o[1] = c[1] * k; o[2] = c[2] * k; o[3] = h;
  }, { normalStrength: 3, roughFn: () => 0.6 });
}
