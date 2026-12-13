# MEGA LAVANDERÍA 3D · Dirección artística

> **Edición Caricatura:** este documento describe la dirección artística de la versión original (3D animado realista), de la que parte esta. El estilo propio de esta versión está en [`ESTILO_CARICATURA.md`](ESTILO_CARICATURA.md).

**Estilo: 3D animado realista.** Es el estándar visual obligatorio de los 10 niveles. Busca el punto medio entre una película de animación y un juego realista: volumen, profundidad, materiales creíbles y luz de cine, con colores vivos y animaciones fluidas. Nunca debe parecer un dibujo infantil ni plástico, y tampoco un fotorrealismo apagado.

> **Escena de referencia:** menú principal → **🎨 Escena de referencia** (`src/world/ReferenceScene.js`). Reúne todos los elementos con el estilo definitivo y una cámara cinematográfica de 7 planos. Antes de dar por bueno un cambio visual en un nivel, hay que compararlo con esta escena.

---

## 1. Principios

1. **Volumen antes que detalle.** Cada objeto se lee por su luz y su sombra (luz clave, contraluz, oclusión) antes que por su textura.
2. **Materiales creíbles, color con intención.** Tela mate con brillo de fibra (*sheen*), metal con reflejos, pintura con barniz, cristal transparente. La gradación final es sutil (saturación +5 %): el aspecto debe ser **natural, sin brillos exagerados**.
3. **Luz motivada.** Cada luz tiene una fuente visible: ventanales, claraboyas, lámparas, neones o pantallas.
4. **Todo se mueve.** Nada está totalmente quieto: máquinas que vibran, cintas que avanzan, prendas que caen y rebotan, luces que parpadean, partículas de polvo y espuma.
5. **Coherencia.** Las mismas reglas de material, luz y paleta en los 10 niveles. Lo que cambia por nivel es la decoración y el matiz del color (sección 7), nunca el estilo.

## 2. Paleta oficial

| Uso | Color | Uso | Color |
|---|---|---|---|
| Uniforme | `#2A4472` | Acento de marca | `#1D74D8` |
| Pantalón | `#1D2E4F` | Cian TikTok | `#25F4EE` |
| Chaleco de alta visibilidad | `#D4EF1C` | Rosa TikTok | `#FF3B6B` |
| Ribete del chaleco | `#FF7A1A` | Oro (premios, nº 1) | `#FFD23F` |
| Acero | `#CFD5DC` | Agua | `#3FA4FF` |
| Pintura de máquina | `#DEDEDE` × color del tema | Espuma | `#F4FBFF` |
| Luz clave (cálida) | `#FFE0B8` | Contraluz (frío) | `#8FB8FF` |
| Sombras (*split-tone*) | `#2B3F66` | Luces (*split-tone*) | `#FFD9A8` |

Ropa: cada tipo de prenda tiene su paleta en `src/sim/garments.js`. La ropa **sucia** es la misma prenda oscurecida un 8–20 % y teñida un 10–18 % hacia el marrón `#5A4630`, nunca gris plano. El muestrario de la escena de referencia enseña las dos filas, limpia y sucia.

## 3. Iluminación (rig cinematográfico)

| Capa | Implementación | Valores de referencia |
|---|---|---|
| Luz clave | `DirectionalLight` cálida con sombras PCF suaves (`shadow.radius` 2/3/4 según calidad) | `#FFE0B8`, intensidad 1.1–1.3 en interiores |
| Contraluz | `DirectionalLight` fría opuesta a la clave; separa las siluetas del fondo | `#8FB8FF` (o el color ambiental del nivel), 0.55–0.65 |
| Relleno | `HemisphereLight` (cielo cálido / suelo oscuro) + ambiente muy bajo | 0.4–0.55 / 0.08–0.14 |
| Prácticas | Lámparas, neones y pantallas emisivas con `PointLight` de caída física (decay 2), como máximo 10 | 9–14 |
| IBL | `RoomEnvironment` (PMREM) **atenuado** (`ENV_K = 0.28` en `props.js`) | metales 0.7–1.0, barniz 0.4–0.6, cristal 1.2–1.6 (antes del factor) |
| Oclusión ambiental | GTAO (calidad alta) + AO por vértice en cada prenda | mezcla 0.85 |

**Postproceso** (`src/render/Renderer.js`, en este orden): render → GTAO → manos → bloom muy suave (solo luces reales: umbral ≥ 0.97, fuerza 0.1–0.35) → salida ACES → gradación (`GradeShader`: saturación 1.05, contraste 1.03, *split-tone* frío/cálido 0.04, viñeta 0.24) → SMAA.

**Prohibido:** brillos sobresalientes; bloom con umbral menor de 0.97 (lava la imagen); luces puntuales con decay < 1.5 cerca de superficies barnizadas (manchas quemadas); entorno a intensidad completa sobre barniz (reflejos blancos en ángulos rasantes).

## 4. Materiales

| Familia | Material | Claves |
|---|---|---|
| Tela (prendas, uniforme) | `MeshPhysicalMaterial` + textura `cloth()` (trama, pliegues, pelusa, dobladillo y costura) | rugosidad 0.9–0.93, *sheen* ≤ 0.25 (tela mate), normal 0.6–0.9, doble cara |
| Metal | estándar con `envMap` | acero (metalness 0.95, rugosidad 0.24), cromo, latón, cobre |
| Pintura industrial | `MeshPhysicalMaterial` satinada | metalness ≤ 0.15, rugosidad 0.48–0.58, clearcoat ≤ 0.2 |
| Cristal | físico transparente | opacidad 0.24, clearcoat 0.4, rugosidad 0.08 |
| Agua | shader propio (nivel, agitación, espuma) | color `#3FA4FF` (lava y neón tienen su propio color) |
| Espuma | `InstancedMesh` de icosferas deformadas | emisivo azulado suave 0.18, se funde al desaparecer |
| Suelos | hormigón / baldosa con normal + barniz ligero | clearcoat ≤ 0.45 |

## 5. Ropa y montañas

- **Prendas:** 11 siluetas reales (camisa, pantalón, short, vestido, calcetín, ropa interior, calzoncillo, toalla, sábana, chaqueta, uniforme), subdivididas y arrugadas con ruido, pliegues largos de tela caída (crestas redondeadas, valles marcados) y caída de bordes. Hay 2 variantes por tipo más un LOD. Los valles de los pliegues se oscurecen con **AO por vértice** (0.58 → 1).
- **Montañas:** un núcleo con contorno lobulado (ninguna es una cúpula perfecta) cubierto por la textura "montón de ropa": siluetas reales superpuestas en capas, con sombra proyectada, volumen, pliegues, costuras y su propio mapa normal. Encima van miles de prendas 3D instanciadas que se deslizan y encogen al recoger ropa.
- **Movimiento:** las prendas en vuelo usan física selectiva (caer, rebotar, revolotear) y se asientan sobre la superficie real de la montaña.
- **Escala:** alrededor de una prenda por metro en la textura del núcleo, sea cual sea el radio de la montaña.
- **Contenido:** los calzoncillos y la ropa interior son prendas normales. Sin contenido sexual ni desnudos.

## 6. Máquinas y personaje

**Lavadoras industriales (escala 1.6):**
- Carcasa con pintura barnizada y puerta de cristal con aro de acero.
- Pantalla digital real con la fase y el tiempo en mm:ss o el % de carga.
- Anillo LED que cambia de color según el estado y botón animado al arrancar.
- Mandos cromados, cajetín de detergente que se abre solo, tambor perforado.
- Agua con espuma, vibración durante el centrifugado, partículas de espuma y salpicaduras, y aviso de peligro intermitente antes de la explosión de espuma.

**Trabajador (`src/world/Worker.js`):**
- Uniforme azul marino de tela con *sheen*.
- Chaleco de alta visibilidad con bandas reflectantes y ribete naranja.
- Identificación con el logo e impresión "LAVANDERÍA" en la espalda.
- Guantes de trabajo con puño, botas de seguridad con puntera barnizada, suela y cordones, y casco amarillo barnizado.
- Animaciones procedurales:
  - reposo: respiración, balanceo del peso y mirada;
  - caminar y correr: rebote, giro de cadera y braceo opuesto;
  - cargar un fardo de ropa, empujar el carrito y saludar.
- Las **manos en primera persona usan los mismos materiales**. Con la tecla **V** el jugador cambia a tercera persona y ve al trabajador completo.

## 7. Variación por nivel (dentro del estilo)

Cada nivel conserva el rig y los materiales de la referencia y solo cambia lo siguiente:

| Nivel | Decoración | Matiz de gradación | Contraluz |
|---|---|---|---|
| 1 Barrio | ladrillo, ventanales | base (sat 1.14) | `#9CC4FF` |
| 2 Hotel | mármol, latón, alfombra | sat 1.10 | base |
| 3 Hospital | baldosa blanca, acero | sat 1.06, *split* suave | `#CFE8FF` |
| 4 Fábrica | chapa, vigas, tuberías | contraste 1.10 | base |
| 5 Polar | hielo, nieve, luz fría | sat 1.05, *split* 0.03 | `#A8D4FF` |
| 6 Tropical | bambú, palmeras, sol | sat 1.20 | `#A0E8FF` |
| 7 Espacial | paneles sci-fi, neón cian | contraste 1.08 | `#7FD0FF` |
| 8 Castillo | piedra, antorchas, estandartes | *split* cálido 0.10 | `#FFB070` |
| 9 Neón | carteles neón, lluvia | sat 1.22, viñeta 0.34 | `#FF4FD8` |
| 10 Volcán | basalto, lava, brasas | sat 1.18, *split* 0.10 | `#FF9A5A` |

Los valores están en `LEVEL_GRADE` y `LEVEL_RIM` (`src/world/World.js`) y en cada tema (`src/world/themes.js`).

## 8. Rendimiento sin perder el estilo

- La ropa nunca son objetos sueltos: todo va en `BatchedMesh`/`InstancedMesh` (1 *draw call* por capa).
- Las texturas del núcleo de las montañas se comparten (3 variantes por nivel).
- Calidad **baja**: sin bloom, AO ni SMAA, sombras de 1024. **Media**: bloom y sombras de 2048. **Alta**: GTAO, SMAA y sombras de 4096 con radio 4.

## 9. Lista de comprobación de un cambio visual

- [ ] ¿Se ve igual de bien en la escena de referencia y en el nivel?
- [ ] ¿Hay zonas quemadas (blanco puro) fuera de las fuentes de luz? → baja la intensidad de las luces prácticas o la del entorno, no la exposición.
- [ ] ¿La ropa se lee como tela (pliegues, sombra en los valles, brillo de fibra)?
- [ ] ¿Las siluetas se separan del fondo (contraluz)?
- [ ] ¿Hay algo totalmente quieto que debería moverse?
- [ ] ¿Funciona en calidad baja?
