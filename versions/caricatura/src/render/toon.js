// ESTILO CARICATURA — sombreado "cel" global y contornos de tinta.
//
// En lugar de cambiar cada material del juego (cientos, algunos con shaders
// propios), se ajustan los fragmentos de shader comunes de three.js UNA vez al
// arrancar, antes de compilar nada:
//   · la luz directa se reparte en 3 bandas nítidas (luz / media / sombra),
//   · las sombras proyectadas también se vuelven bandas limpias,
//   · nada de brillos metálicos ni reflejos: superficies mate tipo plastilina/pintura,
//   · los relieves (normal maps) se suavizan mucho: dibujos planos,
//   · borde de luz ("rim") cálido que separa las figuras del fondo,
//   · colores más saturados.
// Después, un pase de post-proceso dibuja contornos negros a partir de la
// profundidad (siluetas y pliegues), más finos y suaves con la distancia para
// que las montañas de miles de prendas no se conviertan en un garabato.
import * as THREE from 'three';

let installed = false;

/** Parchea los ShaderChunk de three.js (llamar antes de crear el renderizador). */
export function installToonShading() {
  if (installed) return;
  installed = true;
  const C = THREE.ShaderChunk;
  const rep = (name, from, to) => {
    const src = C[name];
    if (!src || !src.includes(from)) { console.warn('[caricatura] no se pudo parchear', name); return; }
    C[name] = src.replace(from, to);
  };

  // 1) bandas de luz: 0 · 0.5 · 1 con bordes suavizados (sin dientes de sierra)
  const ramp = `
float toonRamp( float x ) {
#ifdef REALISTIC
  return x;
#else
  return 0.5 * smoothstep( 0.02, 0.07, x ) + 0.5 * smoothstep( 0.42, 0.49, x );
#endif
}
float toonShadowBand( float s ) {
#ifdef REALISTIC
  return s;
#else
  return 0.35 + 0.65 * smoothstep( 0.45, 0.6, s );
#endif
}
`;
  // funciones comunes (disponibles en todos los shaders)
  C.common += ramp;
  // físico (MeshStandard / MeshPhysical: casi todo el juego)
  const dl = 'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );';
  const dlT = 'float dotNL = toonRamp( saturate( dot( geometryNormal, directLight.direction ) ) );';
  rep('lights_physical_pars_fragment', dl, dlT);
  // Lambert (partículas, letreros simples)
  if (C.lights_lambert_pars_fragment?.includes(dl)) rep('lights_lambert_pars_fragment', dl, dlT);

  // 2) sombras proyectadas en dos tonos (sin degradados de PCF)
  const sh = C.lights_fragment_begin;
  if (sh) {
    C.lights_fragment_begin = sh
      .replace(/\? getShadow\( directionalShadowMap\[ i \],([^;]*?)\) : 1\.0;/g, '? toonShadowBand( getShadow( directionalShadowMap[ i ],$1) ) : 1.0;')
      .replace(/\? getShadow\( spotShadowMap\[ i \],([^;]*?)\) : 1\.0;/g, '? toonShadowBand( getShadow( spotShadowMap[ i ],$1) ) : 1.0;');
  }

  // 3) mate: nada de metal ni reflejos de espejo
  C.roughnessmap_fragment += '\n#ifndef REALISTIC\nroughnessFactor = max( roughnessFactor, 0.72 );\n#endif\n';
  C.metalnessmap_fragment += '\n#ifndef REALISTIC\nmetalnessFactor *= 0.35;\n#endif\n';

  // 4) relieve suave (aspecto dibujado, no fotográfico)
  rep('normal_fragment_maps', 'mapN.xy *= normalScale;', '\n#ifdef REALISTIC\nmapN.xy *= normalScale;\n#else\nmapN.xy *= normalScale * 0.3;\n#endif\n');

  // 5) colores más vivos
  C.color_fragment += `
#ifndef REALISTIC
{
  float l = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
  diffuseColor.rgb = max( mix( vec3( l ), diffuseColor.rgb, 1.22 ), 0.0 );
}
#endif
`;

  // 7) la ropa (materiales con REALISTIC_CLOTH) se marca en el alfa del buffer
  //    para que el pase de contornos no le dibuje tinta: tela realista, sin cómic
  C.opaque_fragment += '\n#ifdef REALISTIC_CLOTH\ngl_FragColor.a = 0.5;\n#endif\n';

  // 6) borde de luz cálido (rim) en las figuras
  C.lights_fragment_end += `
#if defined( RE_IndirectDiffuse ) && !defined( REALISTIC )
{
  float rimF = pow( 1.0 - saturate( dot( geometryNormal, geometryViewDir ) ), 3.0 );
  reflectedLight.indirectDiffuse += diffuseColor.rgb * smoothstep( 0.35, 0.55, rimF ) * 0.28;
}
#endif
`;
}

/**
 * Contornos de tinta por profundidad: siluetas (salto de profundidad) y
 * pliegues (laplaciano de la profundidad). tDepth = profundidad de la escena.
 */
export const OutlineShader = {
  uniforms: {
    tDiffuse: { value: null },
    tDepth: { value: null },
    uNear: { value: 0.05 }, uFar: { value: 600 },
    uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
    uWidth: { value: 1.0 },
    uInk: { value: new THREE.Color('#1d1328') },
    uStrength: { value: 0.88 },
    uFade: { value: new THREE.Vector2(40, 130) },  // siluetas: se desvanecen lejos (m)
    uFadeC: { value: new THREE.Vector2(9, 30) },   // pliegues: sólo de cerca (m)
    uDebug: { value: 0 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse, tDepth; uniform float uNear, uFar, uWidth, uStrength; uniform vec2 uTexel, uFade, uFadeC; uniform vec3 uInk; uniform float uDebug;
    varying vec2 vUv;
    float lin( vec2 uv ) {
      float z = texture2D( tDepth, uv ).x * 2.0 - 1.0;
      return ( 2.0 * uNear * uFar ) / ( uFar + uNear - z * ( uFar - uNear ) );
    }
    void main(){
      vec4 col = texture2D( tDiffuse, vUv );
      vec2 o = uTexel * uWidth;
      float c = lin( vUv );
      // silueta: muestreo en cruz y en diagonal (líneas más llenas y uniformes)
      float l = lin( vUv - vec2( o.x, 0.0 ) ), r = lin( vUv + vec2( o.x, 0.0 ) );
      float d = lin( vUv - vec2( 0.0, o.y ) ), u = lin( vUv + vec2( 0.0, o.y ) );
      float a1 = lin( vUv + o ), a2 = lin( vUv - o ), a3 = lin( vUv + vec2( o.x, -o.y ) ), a4 = lin( vUv + vec2( -o.x, o.y ) );
      float far = max( max( max( l, r ), max( d, u ) ), max( max( a1, a2 ), max( a3, a4 ) ) );
      float sil = smoothstep( 0.035, 0.09, ( far - c ) / c );
      sil *= 1.0 - smoothstep( uFade.x, uFade.y, c );
      // pliegue: cambio brusco de pendiente (sólo cerca, para no ensuciar las montañas)
      float lap = abs( l + r + d + u - 4.0 * c ) / c;
      float crease = smoothstep( 0.02, 0.06, lap ) * 0.55 * ( 1.0 - smoothstep( uFadeC.x, uFadeC.y, c ) );
      float e = max( sil, crease );
      // ropa realista (alfa 0.5): sin tinta sobre la tela ni en su contorno con el suelo
      float cl = step( col.a, 0.75 );
      cl = max( cl, step( texture2D( tDiffuse, vUv + vec2( o.x, 0.0 ) ).a, 0.75 ) * 0.7 );
      cl = max( cl, step( texture2D( tDiffuse, vUv - vec2( o.x, 0.0 ) ).a, 0.75 ) * 0.7 );
      cl = max( cl, step( texture2D( tDiffuse, vUv + vec2( 0.0, o.y ) ).a, 0.75 ) * 0.7 );
      cl = max( cl, step( texture2D( tDiffuse, vUv - vec2( 0.0, o.y ) ).a, 0.75 ) * 0.7 );
      e *= 1.0 - cl;
      gl_FragColor = vec4( mix( col.rgb, uInk, e * uStrength ), 1.0 );
      if ( uDebug > 0.5 ) gl_FragColor = vec4( vec3( e, fract( c / 10.0 ), 0.0 ), 1.0 );
    }`,
};
