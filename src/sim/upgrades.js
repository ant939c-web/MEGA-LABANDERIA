// Tienda de mejoras / expansiones. Cada nivel tiene su propio progreso de mejoras.

export const UPGRADES = [
  { id: 'washer', name: 'Nueva lavadora industrial', icon: '🌀', desc: 'Instala otra lavadora en un hueco libre.', base: 900, growth: 1.55, max: (lvl) => lvl.washers.length - lvl.startMachines.washers },
  { id: 'dryer', name: 'Nueva secadora industrial', icon: '🔥', desc: 'Instala otra secadora en un hueco libre.', base: 800, growth: 1.55, max: (lvl) => lvl.dryers.length - lvl.startMachines.dryers },
  { id: 'robot', name: 'Robot trabajador permanente', icon: '🤖', desc: 'Un robot que lava, seca, dobla y almacena sin parar.', base: 1600, growth: 1.7, max: () => 8 },
  { id: 'washSpeed', name: 'Motores turbo (lavado)', icon: '⚡', desc: 'Ciclos de lavado un 15% más rápidos.', base: 700, growth: 1.8, max: () => 5 },
  { id: 'drySpeed', name: 'Resistencias turbo (secado)', icon: '♨️', desc: 'Ciclos de secado un 15% más rápidos.', base: 650, growth: 1.8, max: () => 5 },
  { id: 'capacity', name: 'Tambores gigantes', icon: '🛢️', desc: '+25% de capacidad en lavadoras y secadoras.', base: 1200, growth: 1.9, max: () => 4 },
  { id: 'armCap', name: 'Brazos de acero', icon: '💪', desc: '+50% de prendas por brazada.', base: 400, growth: 1.8, max: () => 4 },
  { id: 'cartCap', name: 'Carritos XXL', icon: '🛒', desc: '+40% de capacidad de los carritos.', base: 600, growth: 1.8, max: () => 4 },
  { id: 'foldSpeed', name: 'Técnica de doblado ninja', icon: '🧺', desc: '+50% de velocidad al doblar y clasificar.', base: 500, growth: 1.8, max: () => 4 },
  { id: 'autoDetergent', name: 'Dosificador automático', icon: '🧴', desc: 'Las lavadoras se dosifican solas con detergente.', base: 2500, growth: 1, max: () => 1 },
  { id: 'robotSpeed', name: 'Ruedas de carreras', icon: '🏎️', desc: 'Robots un 25% más rápidos.', base: 900, growth: 1.9, max: () => 3 },
];

export const UPGRADE_INDEX = Object.fromEntries(UPGRADES.map((u) => [u.id, u]));

export function upgradeCost(up, owned, levelIndex) {
  return Math.round(up.base * Math.pow(up.growth, owned) * (1 + levelIndex * 0.45));
}

export function computeMods(owned = {}) {
  const g = (k) => owned[k] || 0;
  return {
    washTimeMul: Math.pow(0.85, g('washSpeed')),
    dryTimeMul: Math.pow(0.85, g('drySpeed')),
    capMul: 1 + 0.25 * g('capacity'),
    armMul: 1 + 0.5 * g('armCap'),
    cartMul: 1 + 0.4 * g('cartCap'),
    workMul: 1 + 0.5 * g('foldSpeed'),
    autoDetergent: g('autoDetergent') > 0,
    robotSpeedMul: 1 + 0.25 * g('robotSpeed'),
    extraWashers: g('washer'),
    extraDryers: g('dryer'),
    robots: g('robot'),
  };
}
