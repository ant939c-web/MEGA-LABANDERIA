// Panel flotante legible (para el streamer y los espectadores) sobre cada estación.
import * as THREE from 'three';

export class StatusBoard {
  constructor({ width = 1.9, height = 0.62, y = 3.4 } = {}) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 384; this.canvas.height = 128;
    this.ctx = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    const mat = new THREE.SpriteMaterial({ map: this.tex, transparent: true, depthWrite: false, toneMapped: false });
    this.sprite = new THREE.Sprite(mat);
    this.sprite.scale.set(width, height, 1);
    this.sprite.position.y = y;
    this.sprite.renderOrder = 5;
    this.last = '';
  }

  /** title, line, progress (0..1 o null), color, icon */
  draw(title, line, progress, color = '#4fc3ff', icon = '') {
    const key = `${title}|${line}|${progress == null ? '' : Math.round(progress * 60)}|${color}|${icon}`;
    if (key === this.last) return;
    this.last = key;
    const c = this.ctx, w = 384, h = 128;
    c.clearRect(0, 0, w, h);
    const r = 22;
    c.fillStyle = 'rgba(10,14,22,0.82)';
    c.beginPath(); c.roundRect(4, 4, w - 8, h - 8, r); c.fill();
    c.lineWidth = 4; c.strokeStyle = color; c.stroke();
    c.fillStyle = color;
    c.font = '800 34px Inter, Arial, sans-serif';
    c.textBaseline = 'middle';
    c.fillText(`${icon} ${title}`.trim(), 20, 36);
    c.fillStyle = '#e8eef6';
    c.font = '700 28px Inter, Arial, sans-serif';
    c.fillText(line, 20, 76);
    if (progress != null) {
      c.fillStyle = 'rgba(255,255,255,0.12)';
      c.beginPath(); c.roundRect(20, 98, w - 40, 12, 6); c.fill();
      c.fillStyle = color;
      c.beginPath(); c.roundRect(20, 98, Math.max(12, (w - 40) * Math.min(1, progress)), 12, 6); c.fill();
    }
    this.tex.needsUpdate = true;
  }

  dispose() { this.tex.dispose(); this.sprite.material.dispose(); }
}

export const fmt = (n) => String(Math.floor(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); // 8.000 (es-ES no agrupa los de 4 cifras)
export const fmtShort = (n) => {
  n = Math.floor(n);
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 1 : 2).replace('.', ',') + ' M';
  if (n >= 1e4) return Math.round(n / 1e3) + ' mil';
  return fmt(n);
};
