// Tienda de mejoras y sistemas de transporte. Cada nivel tiene su propio progreso.

/**
 * Sistemas de transporte desbloqueables (nivel 0 = manos).
 * cap = prendas base (se multiplica por stats.transportMul del nivel).
 * speed = multiplicador de velocidad de movimiento del jugador.
 */
/** El jugador empieza ya con el carrito de mano (nivel 1 de TRANSPORT). */
export const BASE_TRANSPORT = 1;

export const TRANSPORT = [
  { id: 'hands', name: 'Manos', icon: '🧤', cap: 0, speed: 1, desc: 'Recoges unas pocas prendas con las manos.' },
  { id: 'cart', name: 'Carrito pequeño', icon: '🛒', cap: 450, speed: 0.95, desc: 'Un carrito de lavandería con bolsa de lona.' },
  { id: 'industrial', name: 'Carrito industrial', icon: '🧺', cap: 1600, speed: 0.92, desc: 'Carro de acero con ruedas de goma para cargas pesadas.' },
  { id: 'container', name: 'Contenedor gigante', icon: '🗑️', cap: 5000, speed: 0.9, desc: 'Un contenedor con ruedas donde cabe una montaña entera.' },
  { id: 'vehicle', name: 'Vehículo de carga', icon: '🚜', cap: 16000, speed: 1.45, desc: 'Vehículo eléctrico con caja basculante: rápido y enorme.' },
];

export const UPGRADES = [
  { id: 'transport', name: 'Mejor transporte', icon: '🚚', desc: 'Desbloquea el siguiente sistema de transporte (más capacidad).', base: 350, growth: 3.2, max: () => TRANSPORT.length - 1 - BASE_TRANSPORT },
  { id: 'washer', name: 'Nueva lavadora gigante', icon: '🌀', desc: 'Instala otra lavadora industrial en un hueco libre.', base: 900, growth: 1.45, max: (lvl) => lvl.washers.length - lvl.startWashers },
  { id: 'washSpeed', name: 'Motores turbo', icon: '⚡', desc: 'Ciclos de lavado un 15% más rápidos.', base: 700, growth: 1.8, max: () => 5 },
  { id: 'capacity', name: 'Tambores gigantes', icon: '🛢️', desc: '+30% de capacidad en todas las lavadoras.', base: 1100, growth: 1.9, max: () => 4 },
  { id: 'armCap', name: 'Brazos de acero', icon: '💪', desc: '+50% de prendas en brazos y +20% en el transporte.', base: 400, growth: 1.8, max: () => 4 },
  { id: 'pickSpeed', name: 'Manos rápidas', icon: '🤲', desc: 'Recoges y descargas un 35% más rápido.', base: 500, growth: 1.8, max: () => 4 },
  { id: 'runSpeed', name: 'Zapatillas de carreras', icon: '👟', desc: 'Te mueves un 10% más rápido.', base: 600, growth: 1.9, max: () => 3 },
  { id: 'robot', name: 'Robot recogedor permanente', icon: '🤖', desc: 'Un robot que recoge ropa y la lleva a las lavadoras sin parar.', base: 1600, growth: 1.7, max: () => 8 },
  { id: 'robotSpeed', name: 'Ruedas de carreras (robots)', icon: '🏎️', desc: 'Robots un 25% más rápidos.', base: 900, growth: 1.9, max: () => 3 },
];

export const UPGRADE_INDEX = Object.fromEntries(UPGRADES.map((u) => [u.id, u]));

export function upgradeCost(up, owned, levelIndex) {
  return Math.round(up.base * Math.pow(up.growth, owned) * (1 + levelIndex * 0.45));
}

export function computeMods(owned = {}) {
  const g = (k) => owned[k] || 0;
  return {
    transport: Math.min(TRANSPORT.length - 1, BASE_TRANSPORT + g('transport')),
    washTimeMul: Math.pow(0.85, g('washSpeed')),
    capMul: 1 + 0.3 * g('capacity'),
    armMul: 1 + 0.5 * g('armCap'),
    carryMul: 1 + 0.2 * g('armCap'),
    pickMul: 1 + 0.35 * g('pickSpeed'),
    moveMul: 1 + 0.1 * g('runSpeed'),
    robotSpeedMul: 1 + 0.25 * g('robotSpeed'),
    extraWashers: g('washer'),
    robots: g('robot'),
  };
}
