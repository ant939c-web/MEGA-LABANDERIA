// Renderizador principal — EDICIÓN CARICATURA: sombreado por bandas (cel),
// contornos de tinta por profundidad, tonemapping neutro (colores vivos) y bloom. La "capa de manos" (viewmodel) se dibuja en una segunda pasada
// con el depth limpio, para que las manos nunca atraviesen paredes.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { installToonShading, OutlineShader } from './toon.js';

// el estilo caricatura se instala antes de compilar ningún material
installToonShading();

/**
 * Gradación de color de la dirección artística ("animado realista"):
 * saturación viva sin quemar, curva de contraste suave, sombras ligeramente
 * frías y luces cálidas (split-toning) y viñeta. Se aplica tras el tonemapping,
 * igual en los 10 niveles para que todo pertenezca al mismo universo visual.
 */
export const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSat: { value: 1.18 }, uContrast: { value: 1.05 }, uVignette: { value: 0.2 },
    uShadowTint: { value: new THREE.Color('#2b3f66') }, uHighTint: { value: new THREE.Color('#ffd9a8') }, uSplit: { value: 0.07 },
    uLift: { value: 0.012 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uSat, uContrast, uVignette, uSplit, uLift; uniform vec3 uShadowTint, uHighTint;
    varying vec2 vUv;
    void main(){
      vec4 t = texture2D(tDiffuse, vUv);
      vec3 c = t.rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, uSat);                                  // saturación
      c = (c - 0.5) * uContrast + 0.5;                            // contraste
      c = c * (1.0 - uLift) + uLift;                              // negros no aplastados
      c += uSplit * (mix(uShadowTint, uHighTint, smoothstep(0.15, 0.85, l)) - 0.5) * 0.6; // split-toning
      vec2 d = vUv - 0.5;
      c *= 1.0 - uVignette * smoothstep(0.35, 0.95, length(d * vec2(1.15, 1.0)) * 1.4); // viñeta
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), t.a);
    }`,
};

export const QUALITY = {
  low: { pixelRatio: 0.75, shadowMap: 1024, shadows: true, bloom: false, smaa: false, ao: false, shadowRadius: 2, mound: 4000, heaps: 2000, mini: 3500, physics: 400, loose: 700, floor: 3000, floorR: 20 },
  medium: { pixelRatio: 1, shadowMap: 2048, shadows: true, bloom: true, smaa: false, ao: false, shadowRadius: 3, mound: 9000, heaps: 3000, mini: 5000, physics: 700, loose: 1300, floor: 6000, floorR: 28 },
  high: { pixelRatio: 1.5, shadowMap: 4096, shadows: true, bloom: true, smaa: true, ao: true, shadowRadius: 4, mound: 15000, heaps: 4200, mini: 7000, physics: 900, loose: 1800, floor: 9000, floorR: 34 },
};

export class Renderer {
  constructor(container, quality = 'high') {
    this.container = container;
    this.q = QUALITY[quality] || QUALITY.high;
    this.qualityName = quality;
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
    const r = this.renderer;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NeutralToneMapping; // conserva el color: nada de tonos lavados
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = this.q.shadows;
    r.shadowMap.type = THREE.PCFShadowMap;
    // las sombras se recalculan cada 2 fotogramas (3 si el equipo va justo): casi todo lo que las proyecta
    // está quieto y es la pasada más cara de la escena
    r.shadowMap.autoUpdate = false;
    r.shadowMap.needsUpdate = true;
    this.shadowEvery = 2;
    this.frameN = 0;
    // resolución adaptable: si el equipo no llega a ~48 FPS se baja un poco (nunca de 0,8×) para que el
    // juego vaya fluido en el directo (con OBS / TikTok LIVE Studio abiertos a la vez)
    this.baseRatio = Math.min(window.devicePixelRatio || 1, this.q.pixelRatio);
    this.scale = 1;
    this.adaptAcc = 0; this.adaptN = 0; this.adaptHold = 6; this.goodWindows = 0; this.downgraded = false;
    r.setPixelRatio(this.baseRatio);
    container.appendChild(r.domElement);
    r.domElement.id = 'game-canvas';

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(72, 1, 0.05, 600);
    this.overlayScene = new THREE.Scene(); // manos
    this.overlayScene.add(new THREE.HemisphereLight(0xffffff, 0x404050, 1.4));
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(0.5, 1, 0.8);
    this.overlayScene.add(key);
    this.overlayKey = key;

    const pmrem = new THREE.PMREMGenerator(r);
    this.envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envMap;
    this.overlayScene.environment = this.envMap;
    pmrem.dispose();

    this.composer = new EffectComposer(r);
    // profundidad de la escena para los contornos
    for (const rt of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      rt.depthTexture = new THREE.DepthTexture(rt.width, rt.height);
      rt.depthTexture.type = THREE.UnsignedIntType;
    }
    this.worldPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.worldPass);
    // contornos de tinta (justo tras pintar el mundo, antes de las manos)
    this.outline = new ShaderPass(OutlineShader);
    const outlineRender = this.outline.render.bind(this.outline);
    this.outline.render = (renderer, writeBuffer, readBuffer, dt, mask) => {
      const u = this.outline.uniforms;
      u.tDepth.value = readBuffer.depthTexture;
      u.uNear.value = this.camera.near; u.uFar.value = this.camera.far;
      u.uTexel.value.set(1 / readBuffer.width, 1 / readBuffer.height);
      u.uWidth.value = Math.max(1.5, readBuffer.height / 420); // trazo de tinta ~1,7 px a 720p
      outlineRender(renderer, writeBuffer, readBuffer, dt, mask);
    };
    this.composer.addPass(this.outline);
    // oclusión ambiental: volumen y contacto entre prendas, máquinas y suelo
    this.ao = null;
    if (this.q.ao) {
      try {
        this.ao = new GTAOPass(this.scene, this.camera, 512, 512);
        this.ao.blendIntensity = 0.85;
        this.ao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.4, thickness: 1.5, scale: 1.0, samples: 12 });
        this.ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
        this.composer.addPass(this.ao);
      } catch (e) { console.warn('GTAO no disponible', e); this.ao = null; }
    }
    this.handsPass = new RenderPass(this.overlayScene, this.camera);
    this.handsPass.clear = false;
    this.handsPass.clearDepth = true;
    this.composer.addPass(this.handsPass);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.45, 0.6, 0.86);
    this.bloom.enabled = this.q.bloom;
    // seguridad: un píxel no válido (NaN/Inf) no puede extenderse por el bloom y
    // dejar toda la pantalla en negro
    {
      const hp = this.bloom.materialHighPassFilter;
      hp.fragmentShader = hp.fragmentShader.replace('vec4 texel = texture2D( tDiffuse, vUv );',
        'vec4 texel = texture2D( tDiffuse, vUv ); if ( any( isnan( texel ) ) || any( isinf( texel ) ) ) texel = vec4( 0.0 );');
      hp.needsUpdate = true;
    }
    this.composer.addPass(this.bloom);
    this.output = new OutputPass();
    this.composer.addPass(this.output);
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    this.smaa = null;
    if (this.q.smaa) { this.smaa = new SMAAPass(); this.composer.addPass(this.smaa); }

    this.onResize = [];
    this._resize = () => this.resize();
    window.addEventListener('resize', this._resize);
    this.resize();
  }

  /** Ajustes de gradación por nivel (siempre dentro del mismo estilo). */
  setGrade({ sat = 1.05, contrast = 1.03, vignette = 0.24, split = 0.04 } = {}) {
    const u = this.grade.uniforms;
    sat *= 1.12; vignette *= 0.7; // caricatura: más color, menos viñeta
    u.uSat.value = sat; u.uContrast.value = contrast; u.uVignette.value = vignette; u.uSplit.value = split;
  }

  setBloom(strength, threshold = 0.86) {
    this.bloom.strength = strength;
    this.bloom.threshold = threshold;
  }

  resize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    // en vertical (TikTok 9:16) se abre un poco el FOV horizontal
    this.camera.fov = w / h < 0.8 ? 82 : 72;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.bloom.resolution.set(w / 2, h / 2);
    if (this.ao) this.ao.setSize(Math.round(w * this.renderer.getPixelRatio() * 0.6), Math.round(h * this.renderer.getPixelRatio() * 0.6));
    this.height = h * this.renderer.getPixelRatio();
    for (const f of this.onResize) f(w, h, this.height);
  }

  /** Espera unos segundos antes de juzgar el rendimiento (carga de nivel, compilación de materiales). */
  holdAdapt(sec = 5) { this.adaptHold = Math.max(this.adaptHold, sec); this.adaptAcc = 0; this.adaptN = 0; }

  /** Mide el tiempo por fotograma y ajusta la calidad para mantener el juego fluido. */
  adapt(dt) {
    if (document.hidden) return;
    if (this.adaptHold > 0) { this.adaptHold -= dt; return; }
    this.adaptAcc += dt; this.adaptN++;
    if (this.adaptAcc < 2.5) return;
    const ms = (this.adaptAcc / this.adaptN) * 1000;
    this.adaptAcc = 0; this.adaptN = 0;
    this.lastMs = ms;
    if (ms > 21) { // por debajo de ~48 FPS: se quita primero lo más caro y menos visible
      this.goodWindows = 0;
      this.downgraded = true;
      if (this.ao?.enabled) { this.ao.enabled = false; return; }
      if (this.shadowEvery < 3) { this.shadowEvery = 3; return; }
      if (this.scale > 0.8) { this.scale = Math.max(0.8, +(this.scale - 0.1).toFixed(2)); this._applyScale(); }
    } else if (this.scale < 1 && ms < (this.downgraded ? 12 : 16.9) && ++this.goodWindows >= 4) {
      this.goodWindows = 0;
      this.scale = Math.min(1, +(this.scale + 0.1).toFixed(2));
      this._applyScale();
    }
  }

  _applyScale() {
    this.renderer.setPixelRatio(this.baseRatio * this.scale);
    this.resize();
    this.holdAdapt(3);
  }

  render() {
    if (this.renderer.shadowMap.enabled && ++this.frameN % this.shadowEvery === 0) this.renderer.shadowMap.needsUpdate = true;
    this.composer.render();
  }

  /** Hay que recalcular las sombras ya (algo grande apareció o se movió de golpe). */
  refreshShadows() { this.renderer.shadowMap.needsUpdate = true; }

  get info() { return this.renderer.info; }
}
