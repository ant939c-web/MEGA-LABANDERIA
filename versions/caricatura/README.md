# MEGA LAVANDERÍA 3D · Edición Caricatura

> **Versión estilo dibujo animado** del juego MEGA LAVANDERÍA 3D. Es un proyecto
> **completo e independiente** (su propio `package.json`, `index.html`, Vite, código,
> pruebas y puente de TikTok): se puede copiar tal cual a otro repositorio.
> Ver [Cómo moverla a otro repositorio](#cómo-moverla-a-otro-repositorio).

Juego 3D en primera persona para **TikTok LIVE**. Cada una de las 10 lavanderías empieza con **1.000.000 de prendas sucias** repartidas por todo el edificio: montañas en las esquinas que llegan al techo, montones junto a las paredes, en los pasillos y bajo las máquinas, y ropa regada por todo el piso (100.000 prendas en el suelo). Tu trabajo es recogerlas y llevarlas a las lavadoras gigantes. Los seguidores del directo deciden lo que pasa con sus regalos: ayudan a lavar o te llenan la lavandería de ropa, camiones de calzoncillos, cinta transportadora desbordada y explosiones de espuma.

Estilo visual **caricatura**: sombreado por bandas (cel shading), contornos de tinta, colores de caramelo, texturas pintadas e interfaz de cómic. Ver [`docs/ESTILO_CARICATURA.md`](docs/ESTILO_CARICATURA.md). La jugabilidad, los 10 niveles, el millón de prendas por nivel, los regalos y el directo son los mismos que en la versión original.

## Puesta en marcha

```bash
npm install
```

```bash
npm run dev
```

Abre `http://localhost:5173`. Para el directo:

```bash
npm run bridge -- --user tu_usuario_de_tiktok
```

Para la versión compilada con el puente incluido (`http://localhost:8080`):

```bash
npm run build && npm start
```

En TikTok LIVE Studio u OBS, captura la ventana del navegador.

Por seguridad, el puente sólo acepta conexiones de este mismo ordenador y del propio juego. Si OBS está en otro equipo de tu red, arráncalo con `--host 0.0.0.0` (por ejemplo `npm start -- --host 0.0.0.0`); entonces cualquiera en esa red puede conectarse.

## Controles

| Tecla | Acción |
|---|---|
| WASD / Shift / Espacio | moverse / correr / saltar |
| **mantener E** | recoger ropa de una montaña o de la cinta / meterla en una lavadora |
| F | aparcar o enganchar el transporte (carro, carro industrial, contenedor, vehículo) |
| Q | soltar la carga |
| **V** | primera o tercera persona (se ve al trabajador completo) |
| B / Tab | tienda / estadísticas |
| F2 | simulador de regalos (pruebas sin directo) |
| F3 / F4 | rendimiento / saltar cinemática |
| Esc | pausa |

## Mecánica

- **Recoger y transportar.** Las montañas encogen y se deslizan a medida que recoges. La capacidad depende del transporte: manos → carro → carro industrial → contenedor → vehículo de carga (se compra en la tienda).
- **Ropa por el suelo.** El piso se lleva en celdas de 2×2 m con su número real de prendas. Se recoge apuntando al suelo y pulsando E. Cuando un seguidor añade ropa, el 60 % llueve **donde sea**: sobre todo donde aún se ve el piso, hasta taparlo por completo; el resto va a las montañas.
- **Lavadoras gigantes.** Arrancan solas al llenarse o tras unos segundos de carga. Tienen pantalla digital, anillo LED de estado, agua con espuma y centrifugado con vibración. Los contadores se actualizan al momento.
- **Cinta infinita.** Los regalos echan ropa por la tolva. Si la cinta se llena, la ropa se desborda en una nueva montaña.
- **Explosión de espuma.** Primero suena la alarma, aparece un aviso y la máquina vibra. Después la puerta revienta y la espuma, con el nombre del seguidor, cubre una zona. Es temporal: ralentiza, pero nunca bloquea.
- **Camión de calzoncillos.** El camión entra marcha atrás por el muelle y vuelca una montaña. Los calzoncillos son ropa normal: sin contenido sexual ni desnudos.
- **Clasificaciones en pantalla.** Hay dos: **Más ropa enviada** y **Más ayuda lavando**, con animación al subir de puesto y al cambiar el nº 1.
- **10 niveles:** Barrio, Hotel, Hospital, Fábrica, Polar, Tropical, Espacial, Castillo, Neón y Volcán, cada uno con objetivos propios.

## Regalos y panel de administración

El mapa de regalos está en `public/config/gifts.json` y se edita desde el juego: **⚙️ Ajustes → Panel de administración**. Desde ahí se puede:

- elegir regalo, acción, cantidad y multiplicador;
- configurar likes, follows, shares y suscripciones;
- activar o desactivar cada evento y fijar sus límites;
- ver y reiniciar las clasificaciones.

Un mismo regalo no puede asignarse dos veces: el panel avisa antes de guardar. Los eventos grandes (camión, espuma, terminar todas las lavadoras) no se solapan entre sí.

Acciones disponibles: `wash`, `add_clothes`, `conveyor_drop`, `truck_underwear`, `foam_explosion`, `activate_washers`, `boost_washers`, `spawn_robot`, `coins`, `celebrate`.

## Arquitectura

```
src/
  sim/         simulación pura con enteros exactos (sin Three.js), testeada con node:test
  live/        cliente WebSocket + enrutador de eventos (deduplicación y límites)
  render/      Renderer (postproceso: GTAO, bloom, gradación, SMAA), ropa instanciada, texturas
  world/       World, temas de los 10 niveles, máquinas, cinta, transporte, espuma,
               clasificaciones, trabajador (Worker.js) y escena de referencia
  player/      jugador, interacción, manos en primera persona
  cinematics/  camiones, lluvias de ropa, secuencia de espuma
  ui/          interfaz, tienda, panel de administración
server/bridge.js   puente TikTok LIVE → WebSocket
```

**Rendimiento:** nunca se dibuja una prenda como objeto suelto. Las montañas son un núcleo más miles de instancias (`BatchedMesh`, 1 *draw call*) con LOD por distancia. La ropa del suelo es un único plano de tela con máscara de cobertura (bordes orgánicos) más prendas 3D sueltas sólo cerca de la cámara. Las prendas en vuelo usan física selectiva con un número de cuerpos acotado. Hay tres calidades: baja, media y alta.

## Pruebas

```bash
npm test
```

Cubren la simulación (el millón exacto, la conservación de prendas, el transporte, la cinta, la espuma, las clasificaciones y el guardado) y la capa en vivo (deduplicación, mapa de regalos y límites). `tests/toon.test.js` comprueba además el estilo caricatura: que el sombreado por bandas, las sombras a dos tonos, el acabado mate y el contorno de tinta se aplican a todos los materiales y que los shaders quedan bien formados.

## Cómo moverla a otro repositorio

Esta carpeta no depende de nada de fuera de ella:

```bash
cp -r versions/caricatura /ruta/al/nuevo-repo
```

```bash
cd /ruta/al/nuevo-repo && git init && npm install && npm run dev
```

Las partidas y la configuración de regalos se guardan con claves propias
(`megalavanderia3d-caricatura:*`), así que la versión original y la caricatura
pueden jugarse en el mismo navegador sin pisarse. Si se ejecutan las dos a la vez,
usa otro puerto: `npx vite --port 5174`.
