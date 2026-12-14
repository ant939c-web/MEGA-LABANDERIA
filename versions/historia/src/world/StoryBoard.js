// MODO HISTORIA · Pantalla gigante dentro de la lavandería: el progreso hacia el
// MILLÓN, la cuota del capítulo, el encargo urgente y la próxima entrega.
// (Sustituye a las clasificaciones de seguidores: en este modo sólo se mira.)
import * as THREE from 'three';
import { M, box } from './props.js';
import { fmt, fmtShort } from './StatusBoard.js';
import { STORY_GOAL } from '../story/chapters.js';

const CW = 1600, CH = 900;

export class StoryBoard {
  /** `info()` devuelve { before, chapter, title } (lo lavado en capítulos anteriores). */
  constructor(sim, info, { w = 14, frame = '#1a1d24', accent = '#ffd23f' } = {}) {
    this.sim = sim; this.info = info;
    this.canvas = document.createElement('canvas');
    this.canvas.width = CW; this.canvas.height = CH;
    this.g = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 8;
    const h = w * CH / CW;
    this.root = new THREE.Group(); this.root.name = 'story-board';
    this.root.userData.dynamic = true;
    this.mat = new THREE.MeshBasicMaterial({ map: this.tex, toneMapped: false });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(w, h), this.mat);
    screen.position.z = 0.16;
    this.root.add(screen);
    this.root.add(box(w + 0.6, h + 0.6, 0.3, M.color(frame, 0.5, 0.5), { cast: false }));
    this.glowMat = new THREE.MeshBasicMaterial({ color: accent, toneMapped: false });
    for (const [x, y, ww, hh] of [[0, h / 2 + 0.32, w + 0.7, 0.08], [0, -h / 2 - 0.32, w + 0.7, 0.08], [w / 2 + 0.32, 0, 0.08, h + 0.7], [-w / 2 - 0.32, 0, 0.08, h + 0.7]]) {
      const bar = new THREE.Mesh(new THREE.PlaneGeometry(ww, hh), this.glowMat); bar.position.set(x, y, 0.17); this.root.add(bar);
    }
    this.w = w; this.h = h;
    this.accent = new THREE.Color(accent);
    this.time = 0; this.lastDraw = 99;
  }

  notify() { this.lastDraw = 99; }

  _bar(x, y, w, h, k, c1, c2) {
    const g = this.g;
    g.fillStyle = 'rgba(255,255,255,0.08)';
    g.beginPath(); g.roundRect(x, y, w, h, h / 2); g.fill();
    if (k > 0) {
      const grd = g.createLinearGradient(x, 0, x + w, 0);
      grd.addColorStop(0, c1); grd.addColorStop(1, c2);
      g.fillStyle = grd;
      g.beginPath(); g.roundRect(x, y, Math.max(h, w * Math.min(1, k)), h, h / 2); g.fill();
    }
  }

  draw() {
    const g = this.g, sim = this.sim, st = sim.story, inf = this.info() || {};
    const grd = g.createLinearGradient(0, 0, 0, CH);
    grd.addColorStop(0, '#10131c'); grd.addColorStop(1, '#070910');
    g.fillStyle = grd; g.fillRect(0, 0, CW, CH);
    g.strokeStyle = 'rgba(255,255,255,0.035)'; g.lineWidth = 2;
    for (let x = 0; x < CW; x += 40) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, CH); g.stroke(); }
    g.textBaseline = 'middle';
    // el millón
    const total = (inf.before || 0) + sim.washed;
    g.textAlign = 'left'; g.fillStyle = '#ffd23f'; g.font = '900 50px Inter, Arial Black, sans-serif';
    g.fillText('🏆 EL GRAN CONTRATO', 70, 90);
    g.textAlign = 'right'; g.fillStyle = '#ffffff'; g.font = '900 52px Inter, Arial Black, sans-serif';
    g.fillText(`${fmt(total)} / 1.000.000`, CW - 70, 90);
    const kk = Math.min(1, total / STORY_GOAL), fw = Math.max(54, (CW - 140) * kk);
    this._bar(70, 140, CW - 140, 54, kk, '#ffb300', '#ffe680');
    // porcentaje: dentro de la barra si cabe; si no, justo a su derecha
    g.font = '900 32px Inter, Arial, sans-serif';
    const pct = `${(kk * 100).toFixed(1).replace('.', ',')}%`;
    if (fw > 170) { g.textAlign = 'right'; g.fillStyle = '#10131c'; g.fillText(pct, 70 + fw - 22, 168); }
    else { g.textAlign = 'left'; g.fillStyle = '#ffe680'; g.fillText(pct, 70 + fw + 16, 168); }
    // capítulo
    const quota = st?.quota || 1, done = Math.max(0, quota - sim.storyLeft);
    g.textAlign = 'left'; g.fillStyle = '#9fb0c8'; g.font = '800 36px Inter, Arial, sans-serif';
    g.fillText(`CAPÍTULO ${(inf.chapter ?? 0) + 1} · ${String(inf.title || '').toUpperCase()}`, 70, 270);
    g.fillStyle = '#5cff8a'; g.font = '900 52px Inter, Arial Black, sans-serif';
    g.fillText(`Cuota: ${fmtShort(done)} de ${fmtShort(quota)}`, 70, 335);
    this._bar(70, 375, CW - 140, 36, done / quota, '#1fd16a', '#9dffbf');
    // encargo urgente
    let y = 480;
    if (st?.rush) {
      const r = st.rush, left = Math.max(0, r.t0 + r.dur - sim.now), got = Math.min(r.target, sim.washed - r.start);
      const blink = left < 15 && Math.sin(this.time * 10) > 0;
      g.fillStyle = blink ? 'rgba(255,60,60,0.28)' : 'rgba(255,92,138,0.14)';
      g.beginPath(); g.roundRect(60, y - 10, CW - 120, 150, 26); g.fill();
      g.fillStyle = '#ff5c8a'; g.font = '900 46px Inter, Arial Black, sans-serif';
      g.fillText('⏱️ ENCARGO URGENTE', 90, y + 35);
      g.textAlign = 'right'; g.fillStyle = left < 15 ? '#ff6b6b' : '#ffffff';
      g.fillText(`${Math.ceil(left)} s`, CW - 90, y + 35);
      g.textAlign = 'left';
      this._bar(90, y + 80, CW - 180, 34, got / r.target, '#ff5c8a', '#ffc2d4');
      g.fillStyle = '#ffffff'; g.font = '800 28px Inter, Arial, sans-serif'; g.textAlign = 'center';
      g.fillText(`${fmtShort(got)} / ${fmtShort(r.target)} prendas`, CW / 2, y + 98);
      y += 175;
    }
    g.textAlign = 'left';
    // entregas y averías
    const broken = sim.washers.filter((w) => w.active && w.broken).length;
    g.font = '800 40px Inter, Arial, sans-serif';
    if (st && st.arriveLeft > 0) {
      g.fillStyle = '#ffb347';
      g.fillText(`🚛 Faltan por llegar ${fmtShort(st.arriveLeft)} prendas · próxima entrega en ${Math.max(0, Math.ceil(st.nextDelivery - sim.now))} s`, 70, y + 30);
      y += 70;
    } else if (st) {
      g.fillStyle = '#7fd7ff';
      g.fillText('🚛 Ya llegó todo el cargamento del capítulo', 70, y + 30);
      y += 70;
    }
    if (broken) {
      g.fillStyle = Math.sin(this.time * 6) > 0 ? '#ff6b6b' : '#ffaaaa';
      g.fillText(`🔧 ${broken} lavadora${broken > 1 ? 's' : ''} averiada${broken > 1 ? 's' : ''}: ¡repárala${broken > 1 ? 's' : ''}!`, 70, y + 30);
    }
    this.tex.needsUpdate = true;
  }

  update(dt) {
    this.time += dt;
    this.lastDraw += dt;
    if (this.lastDraw > 0.5) { this.draw(); this.lastDraw = 0; }
    const alarm = this.sim.story?.rush || this.sim.washers.some((w) => w.active && w.broken);
    const k = alarm ? 1.4 + Math.sin(this.time * 8) * 0.8 : 1.3;
    this.glowMat.color.copy(alarm ? new THREE.Color('#ff5c8a') : this.accent).multiplyScalar(k);
  }

  dispose() { this.tex.dispose(); this.mat.dispose(); }
}
