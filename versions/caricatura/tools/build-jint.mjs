#!/usr/bin/env node
// Genera la carpeta del juego oficial para JINT.live.
//
//   npm run build:jint -- <ruta a JINT.live>/oficiales/mega-lavanderia [--publicar]
//
// Compila el juego (dist/), lo copia en <destino>/archivos y escribe <destino>/juego.json
// con las acciones de src/live/Jint.js (así los ids de JINT y del juego no se desincronizan).
// Sin --publicar queda como «Próximamente»: sólo el administrador de JINT.live puede jugarlo.
// La portada (portada.jpg) se conserva si ya existe.
//
//   npm run build:jint -- <ruta a JINT.live>/jint-servidor --servidor [--portada <imagen.jpg>]
//
// Para www.jint.live (servidor «jint-servidor»): deja el juego en jint-servidor/juegos-web/mega-lavanderia con el
// SDK (<script src="/sdk/jint.js">) en el <head> y, con --portada, la copia en public/portadas/mega-lavanderia.jpg.
// La ficha del juego y sus acciones están en lib/juegos-oficiales.js y lib/acciones-juegos.js de ese servidor.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JINT_RULES } from '../src/live/Jint.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const dest = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--portada');
if (!dest) { console.error('Uso: npm run build:jint -- <ruta>/oficiales/mega-lavanderia [--publicar]'); process.exit(1); }
const out = path.resolve(dest);

execSync('npm run build', { cwd: root, stdio: 'inherit' });

if (args.includes('--servidor')) {
  const juegoDir = path.join(out, 'juegos-web', 'mega-lavanderia');
  fs.rmSync(juegoDir, { recursive: true, force: true });
  fs.cpSync(path.join(root, 'dist'), juegoDir, { recursive: true });
  fs.rmSync(path.join(juegoDir, 'config'), { recursive: true, force: true });
  const html = path.join(juegoDir, 'index.html');
  fs.writeFileSync(html, fs.readFileSync(html, 'utf8').replace('<head>', '<head>\n  <script src="/sdk/jint.js"></script>'));
  const portada = args[args.indexOf('--portada') + 1];
  if (args.includes('--portada') && portada) fs.copyFileSync(path.resolve(portada), path.join(out, 'public', 'portadas', 'mega-lavanderia.jpg'));
  console.log('Listo: ' + juegoDir);
  process.exit(0);
}
fs.rmSync(path.join(out, 'archivos'), { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
fs.cpSync(path.join(root, 'dist'), path.join(out, 'archivos'), { recursive: true });
// en JINT los regalos se eligen en su configurador: el mapa del puente propio no se usa
fs.rmSync(path.join(out, 'archivos', 'config'), { recursive: true, force: true });

// texto, tipo, icono y regalo predeterminado de cada acción (el streamer puede cambiar el regalo en jint.live)
const META = {
  lavar_200: ['Lava 200 prendas', 'ayuda', '🧺', ''],
  lavar_500: ['Lava 500 prendas', 'ayuda', '🧼', 'Rose'],
  robot: ['Robot recogedor (60 s)', 'ayuda', '🤖', 'GG'],
  turbo: ['Lavadoras turbo x2 (30 s)', 'ayuda', '⚡', 'Finger Heart'],
  robots_3: ['3 robots recogedores (2 min)', 'ayuda', '🦾', 'Hand Hearts'],
  terminar_lavados: ['Todas las lavadoras terminan ya', 'ayuda', '✅', 'Confetti'],
  lavar_25000: ['Lava 25.000 prendas', 'ayuda', '🫧', 'Sunglasses'],
  lavar_500000: ['Lava medio millón de prendas', 'ayuda', '🌟', 'Universe'],
  cinta_1500: ['+1.500 prendas en la cinta', 'sabotaje', '🧦', 'TikTok'],
  cinta_3000: ['+3.000 prendas en la cinta', 'sabotaje', '👕', 'Ice Cream Cone'],
  montana_8000: ['Nueva montaña de 8.000 prendas', 'sabotaje', '⛰️', 'Perfume'],
  espuma: ['Explosión de espuma (+5.000)', 'sabotaje', '💥', 'Doughnut'],
  camion_25000: ['Camión de calzoncillos (+25.000)', 'sabotaje', '🚛', 'Corgi'],
  camion_50000: ['Camión gigante (+50.000)', 'sabotaje', '🚚', 'Money Gun'],
  cinta_100000: ['100.000 prendas en la cinta', 'sabotaje', '🌀', 'Galaxy'],
  camion_250000: ['Mega camión (+250.000)', 'sabotaje', '🦁', 'Lion'],
};
for (const id of Object.keys(JINT_RULES)) if (!META[id]) throw new Error('Falta el texto de la acción ' + id);

const juego = {
  titulo: 'Mega Lavandería 3D',
  genero: 'Simulación',
  etiquetas: ['3d', 'caricatura', 'lavandería', 'ropa', 'ayuda o sabotaje', 'regalos'],
  ...(args.includes('--publicar') ? {} : { proximamente: true }),
  lema: 'Un millón de prendas sucias en 3D de caricatura: tu público te manda robots… o camiones de calzoncillos.',
  descripcion: [
    'Cada lavandería empieza con 1.000.000 de prendas sucias: montañas hasta el techo, montones junto a las paredes y ropa regada por todo el piso. Juegas en primera persona (o en tercera, con V): recoges la ropa y la llevas a las lavadoras gigantes. Estilo dibujo animado: colores vivos, contornos de tinta e interfaz de cómic. Tu público elige bando con sus regalos.',
    '',
    '• AYUDAN: lavan cientos o miles de prendas al momento, mandan robots recogedores con el nombre de quien los envía, ponen las lavadoras en turbo o terminan todos los lavados de golpe.',
    '• ESTORBAN: ropa en la cinta transportadora (si se llena, se desborda), montañas nuevas, la explosión de espuma que revienta una lavadora y el camión de calzoncillos que entra marcha atrás por el muelle y vuelca su carga.',
    '• Contador grande ROPA PENDIENTE DE LAVAR y dos clasificaciones en pantalla: «Más ropa enviada» y «Más ayuda lavando».',
    '• Tienda con las monedas que ganas lavando: carrito, carrito industrial, contenedor, vehículo de carga, lavadoras nuevas, motores turbo y robots permanentes.',
    '• 10 lavanderías (Barrio, Hotel, Hospital, Fábrica, Polar, Tropical, Espacial, Castillo, Neón y Volcán), cada una con sus objetivos.',
    '',
    'Entra directo a la partida. Controles: WASD + ratón, Shift correr, Espacio saltar, mantén E para recoger y meter en la lavadora, F aparcar el transporte, Q soltar, V cámara, B tienda, Tab estadísticas, Esc pausa (cambiar de nivel y ajustes).',
  ].join('\n'),
  acciones: Object.keys(JINT_RULES).map((id) => {
    const [texto, tipo, icono, regalo] = META[id];
    return { id, texto, tipo, icono, regalo };
  }),
  interacciones: {
    like: { accion: 'lavar_200', cada: 300 },
    follow: 'robot',
    share: 'cinta_1500',
  },
};
fs.writeFileSync(path.join(out, 'juego.json'), JSON.stringify(juego, null, 2) + '\n');
console.log(`Listo: ${out}${juego.proximamente ? ' (Próximamente)' : ' (publicado)'}`);
