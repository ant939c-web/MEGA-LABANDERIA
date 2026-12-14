# MEGA LAVANDERÍA 3D · Modo Historia

**«El Millón de Doña Rosa»**: un modo historia en primera persona de 10 capítulos. La meta es
lavar **1.000.000 de prendas** en total para que Doña Rosa conserve su lavandería y gane el
Gran Contrato de la ciudad frente a LavaCorp.

En este modo **los espectadores del directo sólo miran**: no hay regalos, likes ni eventos en
vivo, ni rankings de seguidores. Es un proyecto **independiente** de las otras dos versiones
(la original de TikTok LIVE y la caricatura): tiene su propio `package.json`, sus pruebas y su
partida guardada (`megalavanderia3d-historia:profile:v1`), así que no toca ni lee sus datos.

## Puesta en marcha

```bash
npm install
```

```bash
npm run dev
```

Abre `http://localhost:5175`. Para la versión compilada (carpeta `dist/`):

```bash
npm run build
```

Pruebas (simulación, cuotas, entregas, averías, encargos, guardado):

```bash
npm test
```

## La historia

| # | Capítulo | Lavandería | Cuota | Acumulado |
|---|----------|------------|------:|----------:|
| 1 | La lavandería de la abuela | Lavandería del Barrio | 8.000 | 8.000 |
| 2 | El banquete del Gran Palacio | Hotel Gran Palacio | 20.000 | 28.000 |
| 3 | Urgencias en el Hospital Central | Hospital Central | 40.000 | 68.000 |
| 4 | La fábrica del puerto | Fábrica Industrial | 60.000 | 128.000 |
| 5 | Hielo en la Estación Polar | Estación Polar | 80.000 | 208.000 |
| 6 | Temporada alta en el Trópico | Lavandería Tropical | 105.000 | 313.000 |
| 7 | Gravedad cero en Órbita-7 | Base Espacial Órbita-7 | 125.000 | 438.000 |
| 8 | El torneo del Castillo | Castillo Medieval | 150.000 | 588.000 |
| 9 | Neo-Tokio no duerme | Neo-Tokio Lavandería 24h | 180.000 | 768.000 |
| 10 | El millón del Volcán | MEGA LAVANDERÍA del Volcán | 232.000 | **1.000.000** |

Cada capítulo empieza con un diálogo (Doña Rosa, la alcaldesa, Gerardo de LavaCorp y los
clientes de cada lavandería) y una tarjeta con la meta. Parte de la cuota ya está en la
lavandería; el resto llega durante el capítulo en **camiones de clientes** (al muelle) y por la
**cinta transportadora**. El capítulo termina cuando ya no queda nada por lavar.

## Dificultad

- **La carga pesa**: con los brazos o el transporte llenos vas más lento (hasta un 42 % en el
  último capítulo; la *Faja lumbar* lo alivia).
- **Averías**: desde el capítulo 2, una lavadora puede romperse al acabar un ciclo. Echa humo,
  no admite ropa y hay que **mantener E** sobre ella para repararla.
- **Encargos urgentes**: desde el capítulo 3, un cliente pide lavar cierta cantidad en poco
  tiempo (se ajusta a tu ritmo). Si lo cumples, paga mucho más.
- **3 niveles**: 🌱 Fácil, 🧺 Normal y 🔥 Difícil (averías, peso, monedas y tiempos).

El reloj sólo avanza mientras juegas (se para en pausa, menús y diálogos). Duración medida con
un bot que juega sobre la simulación real: un jugador muy bueno tarda unos **90 minutos** en
Normal; lo habitual es entre **1 h 30 y 2 h**.

## Mejoras permanentes

La tienda (**B**) tiene 4 secciones y **19 mejoras** que te acompañan el resto de la historia
(algunas se desbloquean en capítulos posteriores):

- **Trabajador**: transporte (carrito → carrito industrial → contenedor → vehículo de carga,
  según el capítulo), brazos de acero, manos rápidas, zapatillas, faja lumbar, rastrillo gigante.
- **Lavadoras**: lavadoras nuevas, motores turbo, tambores gigantes, mantenimiento preventivo,
  caja de herramientas.
- **Robots**: robot recogedor (hasta 12), ruedas de carreras, batería XL, robot mecánico (repara solo).
- **Negocio**: detergente premium (+monedas), clientes VIP (encargos), cinta turbo, contrato con
  la ciudad (+recompensa de capítulo).

## Controles

**WASD** moverse · **Shift** correr · **C** agacharse · **Espacio** saltar · mantener **E** (o clic)
recoger / meter en la lavadora / reparar · **F** aparcar o coger el transporte · **Q** soltar la
carga · **B** tienda · **Tab** estadísticas · **V** tercera persona · **Esc** pausa ·
**F4** saltar la escena del camión · **F3** rendimiento. En los diálogos: clic / Enter / E
para seguir y Esc para saltar.

## Arquitectura (lo propio de esta versión)

- `src/story/chapters.js`: personajes, capítulos, cuotas, diálogos y dificultades.
- `src/sim/levels.js` → `makeStoryLevel()`: genera la lavandería de cada capítulo con su parte
  inicial exacta de la cuota (menos montañas cuando hay poca ropa y ropa del suelo en manchas).
- `src/sim/LaundrySim.js`: entregas, averías y reparación, encargos urgentes, peso de la carga
  (contabilidad exacta como en el juego original).
- `src/sim/upgrades.js`: mejoras permanentes por pestañas y capítulo de desbloqueo.
- `src/core/Game.js`, `src/ui/UI.js`: flujo de la historia, diálogos, tienda y pantallas.
- `src/world/StoryBoard.js`: la pantalla gigante con el progreso hacia el millón.
