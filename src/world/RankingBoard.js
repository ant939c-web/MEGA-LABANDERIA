// Pantalla gigante dentro de la lavandería con las dos clasificaciones de
// seguidores: quién ha enviado más ropa y quién ha ayudado más a lavar.
// Se redibuja sólo cuando cambia algo; destaca subidas y nuevos líderes.
import * as THREE from 'three';
import { M, box } from './props.js';
import { fmtShort } from './StatusBoard.js';

const CW = 1600, CH = 900;
const MEDALS = ['🥇', '🥈', '🥉'];

function clip(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

export class RankingBoard {
  constructor(rankings, { w = 14, frame = '#1a1d24', accent = '#ff3b6b' } = {}) {
    this.rankings = rankings;
    this.canvas = document.createElement('canvas');
    this.canvas.width = CW; this.canvas.height = CH;
    this.g = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 8;
    const h = w * CH / CW;
    this.root = new THREE.Group(); this.root.name = 'ranking-board';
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
    this.flashes = []; // {board, id, t}
    this.celebrate = 0; this.celebrateBoard = null;
    this.dirty = true; this.time = 0; this.lastDraw = 0;
  }

  /** Notificación de un cambio (resultado de Rankings.credit). */
  notify(res) {
    if (!res) return;
    this.dirty = true;
    if (res.climbed || res.newLeader) this.flashes.push({ board: res.board, id: res.entry.uniqueId, t: 3.5 });
    if (res.newLeader) { this.celebrate = 6; this.celebrateBoard = res.board; }
    if (this.flashes.length > 12) this.flashes.shift();
  }

  _col(x, title, sub, board, color) {
    const g = this.g;
    const top = this.rankings.top(board, 7);
    g.fillStyle = color; g.font = '900 62px Inter, Arial Black, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillText(title, x, 105);
    g.fillStyle = '#9fb0c8'; g.font = '700 32px Inter, Arial, sans-serif';
    g.fillText(sub, x, 160);
    const rowH = 92, W = CW / 2 - 90;
    top.forEach((e, i) => {
      const y = 215 + i * rowH;
      const fl = this.flashes.find((f) => f.board === board && f.id === e.uniqueId);
      const pulse = fl ? 0.5 + 0.5 * Math.sin(this.time * 14) : 0;
      const lead = i === 0;
      g.fillStyle = lead ? `rgba(255,210,63,${0.22 + (this.celebrate > 0 && this.celebrateBoard === board ? 0.25 * (0.5 + 0.5 * Math.sin(this.time * 10)) : 0)})` : fl ? `rgba(255,255,255,${0.1 + pulse * 0.25})` : 'rgba(255,255,255,0.06)';
      g.beginPath(); g.roundRect(x - 10, y, W, rowH - 12, 22); g.fill();
      if (fl) { g.strokeStyle = color; g.lineWidth = 5; g.stroke(); }
      g.font = '900 48px Inter, Arial Black, sans-serif';
      g.fillStyle = lead ? '#ffd23f' : '#e8eef6';
      g.textAlign = 'center';
      g.fillText(i < 3 ? MEDALS[i] : String(i + 1), x + 40, y + (rowH - 12) / 2 + 2);
      g.textAlign = 'left';
      g.font = `${lead ? 900 : 800} ${lead ? 46 : 42}px Inter, Arial, sans-serif`;
      g.fillStyle = '#ffffff';
      g.fillText(clip(e.nickname, 16), x + 95, y + (rowH - 12) / 2 + 2);
      g.textAlign = 'right';
      g.fillStyle = color; g.font = '900 44px Inter, Arial Black, sans-serif';
      g.fillText(fmtShort(e.total), x + W - 30, y + (rowH - 12) / 2 + 2);
      if (fl && fl.t > 2.5) { g.fillStyle = '#5cff8a'; g.font = '900 36px Inter, Arial, sans-serif'; g.fillText('▲', x + W - 30 - g.measureText(fmtShort(e.total)).width - 70, y + (rowH - 12) / 2); }
    });
    if (!top.length) {
      g.fillStyle = '#6f7f95'; g.font = '700 38px Inter, Arial, sans-serif'; g.textAlign = 'left';
      g.fillText('¡Sé el primero con un regalo!', x, 280);
    }
  }

  draw() {
    const g = this.g;
    const grd = g.createLinearGradient(0, 0, 0, CH);
    grd.addColorStop(0, '#10131c'); grd.addColorStop(1, '#070910');
    g.fillStyle = grd; g.fillRect(0, 0, CW, CH);
    // rejilla sutil
    g.strokeStyle = 'rgba(255,255,255,0.035)'; g.lineWidth = 2;
    for (let x = 0; x < CW; x += 40) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, CH); g.stroke(); }
    g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(CW / 2 - 2, 60, 4, CH - 120);
    this._col(60, '🧺 MÁS ROPA ENVIADA', 'prendas sucias añadidas', 'sent', '#ff5c8a');
    this._col(CW / 2 + 50, '🫧 MÁS AYUDA LAVANDO', 'prendas lavadas gracias a ti', 'helped', '#25f4ee');
    if (this.celebrate > 0) {
      const a = Math.min(1, this.celebrate) * (0.6 + 0.4 * Math.sin(this.time * 8));
      g.fillStyle = `rgba(255,210,63,${a})`;
      g.font = '900 54px Inter, Arial Black, sans-serif'; g.textAlign = 'center';
      g.fillText('👑 ¡NUEVO NÚMERO 1! 👑', CW / 2, CH - 42);
    }
    this.tex.needsUpdate = true;
  }

  update(dt) {
    this.time += dt;
    for (const f of this.flashes) f.t -= dt;
    const had = this.flashes.length;
    this.flashes = this.flashes.filter((f) => f.t > 0);
    if (had !== this.flashes.length) this.dirty = true;
    if (this.celebrate > 0) { this.celebrate -= dt; this.dirty = true; }
    const animating = this.flashes.length > 0 || this.celebrate > 0;
    this.lastDraw += dt;
    // redibujar: al cambiar, y a ~12 fps mientras hay animaciones
    if (this.dirty && (!animating || this.lastDraw > 1 / 12)) { this.draw(); this.dirty = animating; this.lastDraw = 0; }
    const k = this.celebrate > 0 ? 1.5 + Math.sin(this.time * 12) * 1.5 : 1.4;
    this.glowMat.color.copy(this.celebrate > 0 ? new THREE.Color('#ffd23f') : this.accent).multiplyScalar(k);
  }

  dispose() { this.tex.dispose(); this.mat.dispose(); }
}
