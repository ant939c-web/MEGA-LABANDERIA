# Dirección artística · Edición Caricatura

Misma lavandería, mismo millón de prendas por nivel y mismos 10 niveles, pero
con aspecto de dibujo animado. Todo el estilo vive en unas pocas piezas, para
poder ajustarlo sin tocar la jugabilidad.

## Piezas

| Pieza | Archivo | Qué hace |
|---|---|---|
| Sombreado "cel" | `src/render/toon.js` → `installToonShading()` | Parchea los shaders comunes de three.js antes de compilar: la luz directa se reparte en 3 bandas nítidas (luz, media sombra, sombra), las sombras proyectadas pasan a dos tonos, no hay metal ni reflejos de espejo, los relieves se suavizan mucho, los colores se avivan y aparece un borde de luz cálido (rim) que separa figuras y montañas del fondo. Afecta a TODOS los materiales sin tener que tocarlos uno a uno. |
| Contornos de tinta | `src/render/toon.js` → `OutlineShader` y `src/render/Renderer.js` | Pase de post-proceso sobre la profundidad: siluetas (saltos de profundidad) y pliegues (laplaciano). Grosor según la resolución y desvanecido con la distancia (18–70 m) para que las montañas de miles de prendas no se conviertan en un garabato. Se aplica antes de dibujar las manos. |
| Tonemapping | `src/render/Renderer.js` | `NeutralToneMapping`: conserva el tono y la saturación (ACES apagaba los colores). Gradación con más saturación y menos viñeta. |
| Texturas pintadas | `src/render/textures.js` → `toonFlatten()` | Todas las texturas procedurales pierden el grano fino (desenfoque de caja repetible), reducen la variación de color y ganan saturación. Ladrillos, baldosas y tablones se mantienen. |
| Paleta de los niveles | `src/world/themes.js` (final del archivo) | Los colores de los 10 temas se avivan (cielos más luminosos) y la luz ambiente sube un 20 %: sombras de dibujo, no de foto. |
| Interfaz de cómic | `src/ui/cartoon.css` + `public/fonts/Fredoka.ttf` | Tipografía redondeada Fredoka (licencia OFL, `public/fonts/Fredoka-OFL.txt`), paneles tipo pegatina con borde de tinta y sombra sólida, botones de caramelo que se hunden al pulsar, contador con trazo y animaciones con rebote. Sello "¡EDICIÓN CARICATURA!" en el título. |

## Reglas del estilo

- **Tinta**: `#1d1328` (morado casi negro) para contornos y bordes de la interfaz, nunca negro puro.
- **Bandas**: como mucho tres tonos por superficie; los bordes de banda se suavizan unos píxeles para que no haya dientes de sierra.
- **Sin brillo fotográfico**: rugosidad mínima 0,72 y metal al 35 %.
- **Contornos con medida**: sólo siluetas y pliegues marcados; el detalle de lejos queda limpio.
- **Rendimiento**: el sombreado no añade pasadas; los contornos son un único pase a pantalla completa (9 lecturas de profundidad por píxel).

## Ajustes rápidos

- Grosor de las líneas: `uWidth` en `Renderer.js` (por defecto, 1 px a 720p).
- Intensidad de las líneas: `OutlineShader.uniforms.uStrength`.
- Distancia de desvanecido: `OutlineShader.uniforms.uFade` (metros).
- Posición de las bandas: `toonRamp()` en `toon.js`.
