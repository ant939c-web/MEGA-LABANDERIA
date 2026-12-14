// Entrada de teclado y ratón (pointer lock).
export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.pressed = new Set();
    this.released = new Set();
    this.dx = 0; this.dy = 0;
    this.locked = false;
    this.mouseDown = false;
    this.enabled = true;
    this.wheel = 0;
    window.addEventListener('keydown', (e) => {
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if (['Tab', 'Space', 'F1', 'F2', 'F3', 'F4'].includes(e.code)) e.preventDefault();
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => { this.keys.delete(e.code); this.released.add(e.code); });
    window.addEventListener('blur', () => { this.keys.clear(); });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.dx += e.movementX || 0; this.dy += e.movementY || 0;
    });
    document.addEventListener('mousedown', (e) => { if (this.locked && e.button === 0) { this.mouseDown = true; this.pressed.add('Mouse0'); this.keys.add('Mouse0'); } });
    document.addEventListener('mouseup', (e) => { if (e.button === 0) { this.mouseDown = false; this.keys.delete('Mouse0'); this.released.add('Mouse0'); } });
    document.addEventListener('wheel', (e) => { if (this.locked) this.wheel += Math.sign(e.deltaY); });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
      this.onLockChange?.(this.locked);
    });
  }
  lock() { try { const p = this.canvas.requestPointerLock(); if (p?.catch) p.catch(() => {}); } catch { /* navegador sin soporte */ } }
  unlock() { if (document.pointerLockElement) document.exitPointerLock(); }
  down(code) { return this.enabled && this.keys.has(code); }
  hit(code) { return this.enabled && this.pressed.has(code); }
  anyHit(...codes) { return codes.some((c) => this.hit(c)); }
  endFrame() { this.pressed.clear(); this.released.clear(); this.dx = 0; this.dy = 0; this.wheel = 0; }
}
