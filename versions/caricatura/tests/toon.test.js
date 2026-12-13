// Pruebas del estilo caricatura: los parches de shader se aplican a TODOS los
// materiales iluminados y el shader de contornos está bien formado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { installToonShading, OutlineShader } from '../src/render/toon.js';

installToonShading();
installToonShading(); // idempotente: no se aplica dos veces
const C = THREE.ShaderChunk;

test('bandas de luz en materiales físicos y Lambert', () => {
  assert.match(C.common, /float toonRamp\( float x \)/);
  assert.equal((C.common.match(/float toonRamp\(/g) || []).length, 1, 'definida una sola vez');
  assert.match(C.lights_physical_pars_fragment, /float dotNL = toonRamp\( saturate\( dot\( geometryNormal, directLight\.direction \) \) \);/);
  assert.match(C.lights_lambert_pars_fragment, /toonRamp\(/);
});

test('sombras proyectadas en dos tonos', () => {
  assert.match(C.lights_fragment_begin, /toonShadowBand\( getShadow\( directionalShadowMap\[ i \]/);
  assert.match(C.lights_fragment_begin, /toonShadowBand\( getShadow\( spotShadowMap\[ i \]/);
});

test('mate, relieve suave, color vivo y borde de luz', () => {
  assert.match(C.roughnessmap_fragment, /roughnessFactor = max\( roughnessFactor, 0\.72 \);/);
  assert.match(C.metalnessmap_fragment, /metalnessFactor \*= 0\.35;/);
  assert.match(C.normal_fragment_maps, /mapN\.xy \*= normalScale \* 0\.3;/);
  assert.match(C.color_fragment, /mix\( vec3\( l \), diffuseColor\.rgb, 1\.22 \)/);
  assert.match(C.lights_fragment_end, /rimF/);
});

test('shader de contornos: uniformes y lectura de profundidad', () => {
  for (const k of ['tDiffuse', 'tDepth', 'uNear', 'uFar', 'uTexel', 'uWidth', 'uInk', 'uStrength', 'uFade', 'uFadeC']) assert.ok(k in OutlineShader.uniforms, k);
  assert.match(OutlineShader.fragmentShader, /texture2D\( tDepth, uv \)/);
  // el borde se desvanece con la distancia (las montañas lejanas no se emborronan)
  assert.match(OutlineShader.fragmentShader, /smoothstep\( uFade\.x, uFade\.y, c \)/);
  const f = OutlineShader.uniforms.uFade.value; assert.ok(f.x < f.y);
});

test('los materiales estándar compilan con los parches (sin funciones sin definir)', () => {
  // el texto final de un MeshStandardMaterial debe contener la definición antes del uso
  const frag = THREE.ShaderLib.standard.fragmentShader
    .replace(/#include <(\w+)>/g, (_, n) => C[n] || '');
  assert.ok(frag.indexOf('float toonRamp(') < frag.indexOf('toonRamp( saturate'), 'toonRamp definida antes de usarse');
  assert.ok(frag.indexOf('float toonShadowBand(') < frag.indexOf('toonShadowBand( getShadow'), 'toonShadowBand definida antes de usarse');
});
