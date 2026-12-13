// Catálogo de prendas. La simulación cuenta cantidades exactas; estos datos
// definen cómo se REPRESENTAN visualmente (forma, tamaño, colores, mezcla).

export const GARMENT_TYPES = [
  { id: 'shirt',     name: 'Camisas',             size: 0.75, colors: ['#e8e8ea', '#4f7cc4', '#c94a4a', '#3f9e6b', '#f2c84b', '#2c2f3a', '#8a5bc2', '#f08a5d'] },
  { id: 'pants',     name: 'Pantalones',          size: 1.05, colors: ['#2e4a7a', '#1f2430', '#6b5a45', '#8c8c8c', '#3d5c3a', '#5a3a2e'] },
  { id: 'shorts',    name: 'Pantalones cortos',   size: 0.55, colors: ['#d98c3f', '#3c7bd1', '#5aa469', '#d64f6b', '#e3d3a8', '#2d2d2d'] },
  { id: 'dress',     name: 'Vestidos',            size: 1.0,  colors: ['#d94b7a', '#6b4fc9', '#f2a541', '#34a0a4', '#fafafa', '#b8243f'] },
  { id: 'socks',     name: 'Medias',              size: 0.32, colors: ['#f2f0ea', '#1d1d1d', '#9e9e9e', '#e94f4f', '#4fa3e9', '#ffd23f'] },
  { id: 'underwear', name: 'Ropa interior',       size: 0.34, colors: ['#ffffff', '#f4b6c2', '#a3c4f3', '#2b2b2b', '#c3e6a7'] },
  { id: 'boxers',    name: 'Calzoncillos',        size: 0.42, colors: ['#3a6fd8', '#e84545', '#2fbf71', '#f5c518', '#ffffff', '#8e44ad', '#ff7f2a', '#22313f'] },
  { id: 'towel',     name: 'Toallas',             size: 0.9,  colors: ['#f4f1ea', '#7ec8e3', '#f7d794', '#e57fb8', '#8fa6bf', '#3fb59a', '#c96f4a', '#5a6fa8'] },
  { id: 'sheet',     name: 'Sábanas',             size: 1.6,  colors: ['#f3f1ec', '#9fbbe0', '#e6cfae', '#a9cdb3', '#c7a9d6', '#6f86a8', '#d99a8b', '#c9c3b6'] },
  { id: 'jacket',    name: 'Chaquetas',           size: 0.9,  colors: ['#3b3b3b', '#7a4b2a', '#2b4c7e', '#6b7a2f', '#9b1d20', '#d1a03a'] },
  { id: 'uniform',   name: 'Uniformes',           size: 0.85, colors: ['#1f3b73', '#5e7d4a', '#ff6b1a', '#e0e0e0', '#47b5c7', '#384048'] },
];

export const GARMENT_INDEX = Object.fromEntries(GARMENT_TYPES.map((g, i) => [g.id, i]));

// Mezcla por defecto (pesos relativos) — cada nivel puede sobrescribirla.
export const DEFAULT_MIX = {
  shirt: 14, pants: 10, shorts: 7, dress: 6, socks: 12, underwear: 9,
  boxers: 8, towel: 10, sheet: 6, jacket: 5, uniform: 6,
};

// Estados (tipos de carga) por los que pasa la ropa.
export const KINDS = {
  dirty: { name: 'Sucia', color: '#a0784a' },
  sorted: { name: 'Clasificada', color: '#d8a24a' },
  wet: { name: 'Lavada (mojada)', color: '#4aa8e0' },
  dry: { name: 'Seca', color: '#9fe07a' },
  folded: { name: 'Doblada', color: '#f0f0f0' },
};

export function buildMixTable(mix = DEFAULT_MIX) {
  const entries = Object.entries(mix).filter(([k, w]) => w > 0 && k in GARMENT_INDEX);
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let acc = 0;
  return entries.map(([k, w]) => {
    acc += w / total;
    return { type: GARMENT_INDEX[k], cum: acc };
  });
}

export function pickFromMix(table, r) {
  for (let i = 0; i < table.length; i++) if (r <= table[i].cum) return table[i].type;
  return table[table.length - 1].type;
}
