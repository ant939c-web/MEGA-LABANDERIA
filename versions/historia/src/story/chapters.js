// MODO HISTORIA · «El Millón de Doña Rosa»
//
// 10 capítulos, uno por lavandería. Cada capítulo tiene una CUOTA de prendas que
// lavar; las diez cuotas suman EXACTAMENTE 1.000.000 (la meta de la historia).
// Parte de la cuota ya está en la lavandería al llegar y el resto llega durante
// el capítulo (camiones de clientes y la cinta transportadora).
//
// En este modo los espectadores sólo miran: no hay regalos ni eventos del directo.

export const STORY_GOAL = 1_000_000;

/** Personajes (retrato = emoji, color del nombre). */
export const CAST = {
  rosa: { name: 'Doña Rosa', face: '👵', color: '#ffd23f' },
  tu: { name: 'Tú', face: '🧑‍🔧', color: '#7cd8ff' },
  alcaldesa: { name: 'Alcaldesa Marina', face: '👩‍💼', color: '#b48cff' },
  gerardo: { name: 'Gerardo · LavaCorp', face: '🕴️', color: '#ff5c5c' },
  armando: { name: 'Sr. Armando', face: '🤵', color: '#f2c84b' },
  luz: { name: 'Dra. Luz', face: '👩‍⚕️', color: '#5cffc8' },
  tono: { name: 'Capataz Toño', face: '👷', color: '#ffae42' },
  nieves: { name: 'Ingeniera Nieves', face: '🧑‍🔬', color: '#a8e6ff' },
  coco: { name: 'Coco', face: '🏄', color: '#7dff8a' },
  vega: { name: 'Comandante Vega', face: '👩‍🚀', color: '#25f4ee' },
  isolda: { name: 'Lady Isolda', face: '👸', color: '#ff9ad5' },
  kenji: { name: 'Kenji', face: '🧑‍💻', color: '#ff4fd8' },
  radio: { name: 'Radio', face: '📻', color: '#9aa8bd' },
};

/** Ajustes por dificultad (multiplicadores sobre los del capítulo). */
export const DIFFICULTY = {
  facil: { id: 'facil', name: 'Fácil', icon: '🌱', desc: 'Para disfrutar de la historia: averías raras, la carga pesa poco y se gana más.', pick: 1.25, move: 1.08, breaks: 0.4, slow: 0.5, coins: 1.35, rushTime: 1.35, deliveryEvery: 1.3 },
  normal: { id: 'normal', name: 'Normal', icon: '🧺', desc: 'La experiencia pensada: hay que organizarse, reparar y mejorar con cabeza.', pick: 1, move: 1, breaks: 1, slow: 1, coins: 1, rushTime: 1, deliveryEvery: 1 },
  dificil: { id: 'dificil', name: 'Difícil', icon: '🔥', desc: 'Para expertos: más averías, la carga pesa mucho, se gana menos y los encargos aprietan.', pick: 0.88, move: 0.95, breaks: 1.7, slow: 1.35, coins: 0.8, rushTime: 0.8, deliveryEvery: 0.8 },
};

const L = (who, text) => ({ who, text });

/**
 * Capítulos. `level` = índice de la lavandería (0-9).
 * quota: prendas a lavar · arrive: parte de la cuota que llega durante el capítulo
 * deliveryEvery: s entre entregas · breakChance: probabilidad de avería al terminar un ciclo
 * rush: encargos urgentes (cada `every` s) · slow: cuánto frena la carga llena (0-1)
 */
export const CHAPTERS = [
  {
    level: 0, title: 'La lavandería de la abuela', quota: 8000, arrive: 0.15, deliveryEvery: 150, breakChance: 0, rush: null, slow: 0.18, reward: 400,
    goalText: 'Lava {cuota} prendas y salva la Lavandería del Barrio',
    intro: [
      L('rosa', '¡Por fin llegas! Mira esto… {cuota} prendas y yo ya no tengo edad para cargar montañas.'),
      L('gerardo', 'Doña Rosa, mi oferta sigue en pie: LavaCorp le compra el local y se acabaron los problemas.'),
      L('rosa', '¡Ni hablar! La alcaldesa ha prometido el Gran Contrato de la ciudad a quien lave UN MILLÓN de prendas.'),
      L('rosa', 'Empezamos aquí. Coge la ropa (mantén E) y llévala a las lavadoras. Cada prenda lavada da monedas.'),
      L('rosa', 'Con las monedas compra mejoras en la tienda (B). Lo que compres te lo llevas a todas las lavanderías.'),
    ],
    outro: [
      L('rosa', '¡El barrio vuelve a oler a jabón! {cuota}… ¡y sólo es el principio!'),
      L('alcaldesa', 'Impresionante. Pero un millón es otra cosa. El Hotel Gran Palacio tiene un problema enorme…'),
      L('gerardo', 'Disfrutad mientras podáis. LavaCorp ya ha hablado con el hotel.'),
    ],
    tips: ['Mantén E sobre un montón para recoger y sobre una lavadora para meter la ropa.', 'Compra pronto el carrito (B → Trabajador): cabe mucha más ropa.'],
  },
  {
    level: 1, title: 'El banquete del Gran Palacio', quota: 20000, arrive: 0.25, deliveryEvery: 140, breakChance: 0.06, rush: null, slow: 0.24, reward: 700,
    goalText: 'Lava {cuota} manteles, sábanas y uniformes antes del banquete',
    intro: [
      L('armando', 'Bienvenidos al Gran Palacio. Esta noche hay banquete y no tenemos ni un mantel limpio.'),
      L('armando', 'Y nuestras lavadoras son… antiguas. Se averían cada dos por tres.'),
      L('rosa', 'Si una lavadora se avería, acércate y mantén E para repararla. Sin miedo.'),
      L('radio', 'Durante el día llegarán camiones de clientes con más ropa. ¡Organízate!'),
    ],
    outro: [
      L('armando', '¡El banquete ha sido un éxito! Ni una mancha. Cuente con el hotel para el contrato.'),
      L('gerardo', 'Unos manteles… Veremos qué hacéis con un hospital entero.'),
    ],
    tips: ['Una lavadora averiada echa humo: mantén E sobre ella para repararla.', 'La Faja lumbar evita que la carga te frene tanto.'],
  },
  {
    level: 2, title: 'Urgencias en el Hospital Central', quota: 40000, arrive: 0.3, deliveryEvery: 130, breakChance: 0.07, rush: { every: 150, dur: 120 }, slow: 0.28, reward: 1100,
    goalText: 'Lava {cuota} batas y sábanas del Hospital Central',
    intro: [
      L('luz', 'Gracias por venir. Necesitamos batas y sábanas limpias, y algunas MUY urgentes.'),
      L('luz', 'Cuando llegue un encargo urgente tendrás un tiempo límite. Si lo cumples, el hospital paga extra.'),
      L('rosa', 'Y a partir de ahora puedes comprar robots recogedores. ¡Te van a salvar la espalda!'),
    ],
    outro: [
      L('luz', 'Planta por planta, todo limpio. Has salvado más de una mañana de quirófano.'),
      L('alcaldesa', 'Ya vais por {acum}. La Fábrica del puerto lleva semanas parada… es vuestra.'),
    ],
    tips: ['Los encargos urgentes aparecen arriba: lava esa cantidad antes de que acabe el tiempo.', 'Los robots recogen y lavan solos. Más robots = menos viajes para ti.'],
  },
  {
    level: 3, title: 'La fábrica del puerto', quota: 60000, arrive: 0.3, deliveryEvery: 125, breakChance: 0.08, rush: { every: 145, dur: 110 }, slow: 0.32, reward: 1600,
    goalText: 'Lava {cuota} monos de trabajo llenos de grasa',
    intro: [
      L('tono', 'Aquí la ropa pesa el doble: aceite, grasa, polvo de hierro… Cargar te va a costar.'),
      L('tono', 'Y las máquinas de esta nave son duras pero tozudas. Ten la caja de herramientas a mano.'),
      L('gerardo', 'He hablado con el sindicato: LavaCorp les ofrece máquinas nuevas si os echan.'),
      L('tono', 'Pues que vengan. Aquí manda quien trabaja.'),
    ],
    outro: [
      L('tono', '¡La fábrica vuelve a funcionar! Los muchachos dicen que nunca vieron a nadie cargar así.'),
      L('rosa', '{acum} prendas… Nos toca viajar lejos: la Estación Polar ha pedido ayuda.'),
    ],
    tips: ['La Batería XL hace que cada robot lleve muchas más prendas por viaje.', 'Las lavadoras nuevas que compras se instalan también en las siguientes lavanderías.'],
  },
  {
    level: 4, title: 'Hielo en la Estación Polar', quota: 80000, arrive: 0.3, deliveryEvery: 120, breakChance: 0.09, rush: { every: 140, dur: 105 }, slow: 0.34, reward: 2200,
    goalText: 'Lava {cuota} prendas térmicas antes de la tormenta',
    intro: [
      L('nieves', '¡Rápido, que se congelan hasta los calcetines! Viene una tormenta y el avión de suministros no aterriza.'),
      L('nieves', 'Con este frío las lavadoras fallan más. Si te lo puedes permitir, contrata al robot mecánico.'),
      L('rosa', 'Un robot que repara solo… ¡en mis tiempos lo hacíamos con un destornillador y paciencia!'),
    ],
    outro: [
      L('nieves', 'La tormenta ha pasado y todo el equipo está abrigado y limpio. ¡Gracias!'),
      L('alcaldesa', 'Ya vais por {acum}. La ciudad entera habla de vosotros.'),
      L('gerardo', 'Y LavaCorp también. Esto se va a poner interesante.'),
    ],
    tips: ['El robot mecánico repara averías por ti (Robots).', 'Los motores turbo acortan los ciclos: las lavadoras quedan libres antes.'],
  },
  {
    level: 5, title: 'Temporada alta en el Trópico', quota: 105000, arrive: 0.32, deliveryEvery: 115, breakChance: 0.09, rush: { every: 130, dur: 100 }, slow: 0.34, reward: 2900,
    goalText: 'Lava {cuota} toallas, bañadores y camisetas de playa',
    intro: [
      L('coco', '¡Hola, hola! Temporada alta: diez hoteles de playa nos mandan sus toallas. ¡Y no paran!'),
      L('coco', 'Los camiones llegan más seguido. Si te descuidas, las montañas crecen más rápido de lo que lavas.'),
      L('rosa', 'Arena por todas partes… Mantén la calma y piensa la ruta: montón cercano, lavadora cercana.'),
    ],
    outro: [
      L('coco', '¡Las toallas más blancas del Caribe! Toma, te has ganado un coco… y el apoyo de la isla.'),
      L('rosa', '¿{acum} prendas? Mira, me tiemblan las manos… ¡de la emoción!'),
    ],
    tips: ['Planifica: deja que los robots limpien lejos y tú trabaja cerca de las lavadoras.'],
  },
  {
    level: 6, title: 'Gravedad cero en Órbita-7', quota: 125000, arrive: 0.32, deliveryEvery: 110, breakChance: 0.1, rush: { every: 125, dur: 95 }, slow: 0.36, reward: 3700,
    goalText: 'Lava {cuota} trajes y uniformes de la base espacial',
    intro: [
      L('vega', 'Aquí Comandante Vega. Llevamos seis meses sin lavandería y huele a… a misión larga.'),
      L('vega', 'El cohete de carga trae más ropa cada pocos minutos. Prioriza los encargos urgentes de la tripulación.'),
      L('gerardo', 'Curioso: los repuestos de vuestras lavadoras llegaron tarde. Qué mala suerte.'),
    ],
    outro: [
      L('vega', 'Misión cumplida. Desde aquí arriba se ve la ciudad… y una lavandería que no se rinde.'),
      L('alcaldesa', '{acum} prendas. Os quedan tres lavanderías y las más grandes.'),
    ],
    tips: ['Con el vehículo de carga (Trabajador) mueves montañas enteras en un viaje.'],
  },
  {
    level: 7, title: 'El torneo del Castillo', quota: 150000, arrive: 0.33, deliveryEvery: 105, breakChance: 0.11, rush: { every: 120, dur: 90 }, slow: 0.38, reward: 4600,
    goalText: 'Lava {cuota} capas, estandartes y armaduras de tela',
    intro: [
      L('isolda', 'Bienvenido al castillo. El gran torneo empieza pronto y los caballeros… huelen a caballo.'),
      L('isolda', 'Las lavadoras se instalaron en las mazmorras. Son grandes, pero se rompen como espadas viejas.'),
      L('rosa', 'Ánimo, que ya queda menos. Y no te olvides del Contrato con la ciudad: paga más por capítulo.'),
    ],
    outro: [
      L('isolda', 'Los estandartes brillan, los caballeros desfilan limpios. Te nombro Caballero de la Orden del Jabón.'),
      L('gerardo', '{acum}… Esto no estaba en mis planes. LavaCorp hará una última oferta.'),
    ],
    tips: ['El Contrato con la ciudad (Negocio) aumenta la recompensa de cada capítulo.'],
  },
  {
    level: 8, title: 'Neo-Tokio no duerme', quota: 180000, arrive: 0.34, deliveryEvery: 100, breakChance: 0.12, rush: { every: 115, dur: 85 }, slow: 0.4, reward: 5800,
    goalText: 'Lava {cuota} prendas en la lavandería 24 h',
    intro: [
      L('kenji', 'Konbanwa. Esta lavandería nunca cierra: la ciudad entera trae la ropa de noche.'),
      L('kenji', 'Gerardo ha comprado medio barrio y nos manda TODA su ropa para hundirnos. Es mucha.'),
      L('rosa', 'Que mande lo que quiera. Nosotros lavamos.'),
    ],
    outro: [
      L('kenji', 'Amanece y no queda ni un calcetín sucio. Esto se va a hacer viral.'),
      L('alcaldesa', '{acum}. Sólo queda una: la MEGA LAVANDERÍA del Volcán. Ahí se decide todo.'),
    ],
    tips: ['Los encargos urgentes pagan muy bien: con Clientes VIP, todavía más.'],
  },
  {
    level: 9, title: 'El millón del Volcán', quota: 232000, arrive: 0.35, deliveryEvery: 95, breakChance: 0.13, rush: { every: 110, dur: 80 }, slow: 0.42, reward: 8000,
    goalText: 'Lava las últimas {cuota} prendas y llega al MILLÓN',
    intro: [
      L('gerardo', 'Última oferta: os compro todas las lavanderías. Nadie lava un millón de prendas.'),
      L('rosa', 'Gerardo, hijo… llevamos {antes}. Mira bien.'),
      L('alcaldesa', 'Es la lavandería más grande del país. Si llegáis al millón aquí, el Gran Contrato es vuestro.'),
      L('rosa', 'Ha sido un viaje largo. Ve a por la última prenda. Yo te espero con un café.'),
    ],
    outro: [
      L('alcaldesa', '¡UN MILLÓN DE PRENDAS! El Gran Contrato de la ciudad es oficialmente vuestro.'),
      L('gerardo', '… Está bien. LavaCorp se retira. Y… ¿me lavarían esta corbata?'),
      L('rosa', 'Mi lavandería, mi barrio, mi ciudad… Gracias. Ahora la familia eres tú.'),
    ],
    tips: ['¡Última lavandería! Todo lo que has comprado está aquí contigo.'],
  },
];

/** Rellena {cuota}, {antes} (lavadas antes del capítulo) y {acum} (al terminarlo). */
export function storyText(text, ch) {
  const f = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); // 8.000 (no «8000»)
  const q = CHAPTERS[ch]?.quota || 0, before = quotaBefore(ch);
  return String(text).replace(/\{cuota\}/g, f(q)).replace(/\{antes\}/g, f(before)).replace(/\{acum\}/g, f(before + q));
}

/** Cuota acumulada antes del capítulo `ch`. */
export function quotaBefore(ch) { let n = 0; for (let i = 0; i < ch; i++) n += CHAPTERS[i].quota; return n; }
