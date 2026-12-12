// Renderizador principal: WebGL + sombras + tonemapping ACES + post-proceso
// (bloom). La "capa de manos" (viewmodel) se dibuja en una segunda pasada
// con el depth limpio, para que las manos nunca atraviesen paredes.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export const QUALITY = {
  low: { pixelRatio: 0.75, shadowMap: 1024, shadows: true, bloom: false, smaa: false, mound: 4000, heaps: 2000, mini: 3500, physics: 400, loose: 700 },
  medium: { pixelRatio: 1, shadowMap: 2048, shadows: true, bloom: true, smaa: false, mound: 9000, heaps: 3000, mini: 5000, physics: 700, loose: 1300 },
  high: { pixelRatio: 1.5, shadowMap: 4096, shadows: true, bloom: true, smaa: true, mound: 15000, heaps: 4200, mini: 7000, physics: 900, loose: 1800 },
};

export class Renderer {
  constructor(container, quality = 'high') {
    this.container = container;
    this.q = QUALITY[quality] || QUALITY.high;
    this.qualityName = quality;
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
    const r = this.renderer;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = this.q.shadows;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.q.pixelRatio));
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
    this.worldPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.worldPass);
    this.handsPass = new RenderPass(this.overlayScene, this.camera);
    this.handsPass.clear = false;
    this.handsPass.clearDepth = true;
    this.composer.addPass(this.handsPass);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.45, 0.6, 0.86);
    this.bloom.enabled = this.q.bloom;
    this.composer.addPass(this.bloom);
    this.output = new OutputPass();
    this.composer.addPass(this.output);
    this.smaa = null;
    if (this.q.smaa) { this.smaa = new SMAAPass(); this.composer.addPass(this.smaa); }

    this.onResize = [];
    this._resize = () => this.resize();
    window.addEventListener('resize', this._resize);
    this.resize();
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
    this.height = h * this.renderer.getPixelRatio();
    for (const f of this.onResize) f(w, h, this.height);
  }

  render() {
    this.composer.render();
  }

  get info() { return this.renderer.info; }
}
