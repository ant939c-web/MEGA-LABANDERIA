// Catálogo de prendas. La simulación cuenta cantidades exactas; estos datos
// definen cómo se REPRESENTAN visualmente (forma, tamaño, colores, mezcla).

export const GARMENT_TYPES = [
  { id: 'shirt',     name: 'Camisas',             size: 0.75, colors: ['#f1efe9', '#c9d6e8', '#7d9cc4', '#2f3e5c', '#b84a4a', '#d8c9a8', '#6f8f6a', '#e7c9c2', '#9a9a96'] },
  { id: 'pants',     name: 'Pantalones',          size: 1.05, colors: ['#2b3f63', '#3b5378', '#1e2330', '#5a4a38', '#8a8576', '#46503a', '#6a6f78'] },
  { id: 'shorts',    name: 'Pantalones cortos',   size: 0.55, colors: ['#c4a574', '#3d5f8e', '#58705a', '#a84d4d', '#e2d8c3', '#2f2f33'] },
  { id: 'dress',     name: 'Vestidos',            size: 1.0,  colors: ['#b3445e', '#4c5a8c', '#d9a25a', '#3f7f7e', '#f2eee6', '#7a2c3a', '#2a2a30'] },
  { id: 'socks',     name: 'Medias',              size: 0.32, colors: ['#efede6', '#1f1f22', '#8e8e8c', '#3a4a6a', '#9b3b3b', '#c9b48e'] },
  { id: 'underwear', name: 'Ropa interior',       size: 0.34, colors: ['#f4f2ec', '#e8c1c6', '#a9bcd6', '#26262a', '#c9b9a6'] },
  { id: 'boxers',    name: 'Calzoncillos',        size: 0.42, colors: ['#3a5c9c', '#a8343a', '#3d7a58', '#d1b15a', '#efede6', '#5b3f7a', '#c2683a', '#26313f'] },
  { id: 'towel',     name: 'Toallas',             size: 0.9,  colors: ['#f2efe8', '#8fbcd4', '#e9d2a0', '#d49ab3', '#9aa7b8', '#5aa391', '#b9744f', '#4f5f8c'] },
  { id: 'sheet',     name: 'Sábanas',             size: 1.6,  colors: ['#f2f0ea', '#b5c8e0', '#e3d4bb', '#b8cfbd', '#c9b8d6', '#8597b3', '#d7a99d', '#cdc8bd'] },
  { id: 'jacket',    name: 'Chaquetas',           size: 0.9,  colors: ['#2d2d30', '#6b4428', '#27405f', '#545c32', '#7e2124', '#b38a3e'] },
  { id: 'uniform',   name: 'Uniformes',           size: 0.85, colors: ['#22396b', '#566b48', '#e2662a', '#d8d8d4', '#4a93a3', '#373d45'] },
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
