// MODO HISTORIA · Tienda de mejoras PERMANENTES: lo que compras se queda contigo
// de un capítulo al siguiente (la lavandería cambia, tu equipo no).

/**
 * Sistemas de transporte desbloqueables (nivel 0 = manos).
 * cap = prendas base (se multiplica por stats.transportMul del capítulo).
 * speed = multiplicador de velocidad de movimiento del jugador.
 */
export const TRANSPORT = [
  { id: 'hands', name: 'Manos', icon: '🧤', cap: 0, speed: 1, desc: 'Recoges unas pocas prendas con las manos.' },
  { id: 'cart', name: 'Carrito pequeño', icon: '🛒', cap: 400, speed: 0.95, desc: 'Un carrito de lavandería con bolsa de lona.' },
  { id: 'industrial', name: 'Carrito industrial', icon: '🧺', cap: 800, speed: 0.92, desc: 'Carro de acero con ruedas de goma para cargas pesadas.' },
  { id: 'container', name: 'Contenedor gigante', icon: '🗑️', cap: 1600, speed: 0.9, desc: 'Un contenedor con ruedas donde cabe una montaña entera.' },
  { id: 'vehicle', name: 'Vehículo de carga', icon: '🚜', cap: 4000, speed: 1.25, desc: 'Vehículo eléctrico con caja basculante: rápido y enorme.' },
];

/** Categorías de la tienda (pestañas). */
export const SHOP_TABS = [
  { id: 'worker', name: 'Trabajador', icon: '🧍' },
  { id: 'machines', name: 'Lavadoras', icon: '🌀' },
  { id: 'robots', name: 'Robots', icon: '🤖' },
  { id: 'business', name: 'Negocio', icon: '💼' },
];

/**
 * Mejoras. `from` = capítulo (0-9) a partir del cual se puede comprar.
 * `max(level, chapter)` = nivel máximo (el de las lavadoras depende de los huecos de cada lavandería).
 */
export const UPGRADES = [
  // --- trabajador
  { id: 'transport', tab: 'worker', name: 'Mejor transporte', icon: '🚚', desc: 'Desbloquea el siguiente transporte: carrito → carrito industrial → contenedor → vehículo.', base: 150, growth: 5, max: (l, ch) => Math.min(TRANSPORT.length - 1, 1 + Math.floor(ch / 2)), from: 0 },
  { id: 'armCap', tab: 'worker', name: 'Brazos de acero', icon: '💪', desc: '+40% de prendas en brazos y +15% en el transporte.', base: 90, growth: 2.1, max: () => 5, from: 0 },
  { id: 'pickSpeed', tab: 'worker', name: 'Manos rápidas', icon: '🤲', desc: 'Recoges y descargas un 25% más rápido.', base: 120, growth: 2.1, max: () => 5, from: 0 },
  { id: 'runSpeed', tab: 'worker', name: 'Zapatillas de carreras', icon: '👟', desc: 'Te mueves un 8% más rápido.', base: 150, growth: 2.2, max: () => 4, from: 0 },
  { id: 'back', tab: 'worker', name: 'Faja lumbar', icon: '🦺', desc: 'La carga pesa menos: con los brazos o el carro llenos te frenas un 30% menos.', base: 260, growth: 2.4, max: () => 3, from: 1 },
  { id: 'rake', tab: 'worker', name: 'Rastrillo gigante', icon: '🧹', desc: 'Recoges la ropa del suelo en un radio un 25% mayor.', base: 300, growth: 2.3, max: () => 3, from: 1 },
  // --- lavadoras
  { id: 'washer', tab: 'machines', name: 'Nueva lavadora gigante', icon: '🌀', desc: 'Instala otra lavadora industrial en un hueco libre (se instala también en las siguientes lavanderías).', base: 260, growth: 1.75, max: (l) => l.washers.length - l.startWashers, from: 0 },
  { id: 'washSpeed', tab: 'machines', name: 'Motores turbo', icon: '⚡', desc: 'Ciclos de lavado un 15% más rápidos.', base: 240, growth: 2.2, max: () => 5, from: 0 },
  { id: 'capacity', tab: 'machines', name: 'Tambores gigantes', icon: '🛢️', desc: '+30% de capacidad en todas las lavadoras.', base: 320, growth: 2.2, max: () => 4, from: 1 },
  { id: 'maintenance', tab: 'machines', name: 'Mantenimiento preventivo', icon: '🔧', desc: 'Las lavadoras se averían un 30% menos.', base: 380, growth: 2.3, max: () => 3, from: 1 },
  { id: 'tools', tab: 'machines', name: 'Caja de herramientas', icon: '🧰', desc: 'Reparas las lavadoras averiadas un 50% más rápido.', base: 300, growth: 2.2, max: () => 3, from: 1 },
  // --- robots
  { id: 'robot', tab: 'robots', name: 'Robot recogedor', icon: '🤖', desc: 'Un robot que recoge ropa y la lleva a las lavadoras sin parar.', base: 1400, growth: 1.85, max: () => 12, from: 2 },
  { id: 'robotSpeed', tab: 'robots', name: 'Ruedas de carreras', icon: '🏎️', desc: 'Robots un 20% más rápidos.', base: 1100, growth: 2.2, max: () => 3, from: 2 },
  { id: 'robotCap', tab: 'robots', name: 'Batería XL', icon: '🔋', desc: 'Los robots cargan un 35% más de prendas por viaje.', base: 1300, growth: 2.2, max: () => 3, from: 3 },
  { id: 'mechanic', tab: 'robots', name: 'Robot mecánico', icon: '👷', desc: 'Un robot que repara solo las lavadoras averiadas (tarda un poco más que tú).', base: 4500, growth: 2, max: () => 1, from: 4 },
  // --- negocio
  { id: 'detergent', tab: 'business', name: 'Detergente premium', icon: '🧴', desc: '+20% de monedas por cada prenda lavada.', base: 260, growth: 2.3, max: () => 4, from: 0 },
  { id: 'vip', tab: 'business', name: 'Clientes VIP', icon: '💎', desc: 'Los encargos urgentes pagan un 40% más y te dan 15 s más.', base: 520, growth: 2.3, max: () => 3, from: 1 },
  { id: 'beltSpeed', tab: 'business', name: 'Cinta turbo', icon: '🛤️', desc: 'La cinta transportadora va un 30% más rápida.', base: 340, growth: 2.2, max: () => 2, from: 1 },
  { id: 'bonus', tab: 'business', name: 'Contrato con la ciudad', icon: '📜', desc: '+25% de recompensa al terminar cada capítulo.', base: 900, growth: 2.4, max: () => 3, from: 2 },
];

export const UPGRADE_INDEX = Object.fromEntries(UPGRADES.map((u) => [u.id, u]));

/** Precio global (las mejoras son permanentes: no dependen de la lavandería). */
export function upgradeCost(up, owned) {
  return Math.round(up.base * Math.pow(up.growth, owned));
}

export function computeMods(owned = {}) {
  const g = (k) => owned[k] || 0;
  return {
    transport: g('transport'),
    washTimeMul: Math.pow(0.85, g('washSpeed')),
    capMul: 1 + 0.3 * g('capacity'),
    armMul: 1 + 0.4 * g('armCap'),
    carryMul: 1 + 0.15 * g('armCap'),
    pickMul: 1 + 0.25 * g('pickSpeed'),
    moveMul: 1 + 0.08 * g('runSpeed'),
    robotSpeedMul: 1 + 0.2 * g('robotSpeed'),
    robotCapMul: 1 + 0.35 * g('robotCap'),
    extraWashers: g('washer'),
    robots: g('robot'),
    slowMul: Math.pow(0.7, g('back')),
    floorRadiusMul: 1 + 0.25 * g('rake'),
    breakMul: Math.pow(0.7, g('maintenance')),
    repairMul: 1 + 0.5 * g('tools'),
    mechanic: g('mechanic') > 0,
    coinMul: 1 + 0.2 * g('detergent'),
    vip: g('vip'),
    beltMul: 1 + 0.3 * g('beltSpeed'),
    chapterBonusMul: 1 + 0.25 * g('bonus'),
  };
}
