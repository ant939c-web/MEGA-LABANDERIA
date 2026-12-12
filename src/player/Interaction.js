// Interacción del jugador con las estaciones (tecla E / clic, F carrito, Q soltar).
import * as THREE from 'three';
import { fmt } from '../world/StatusBoard.js';
import { KIND_NAMES } from '../world/World.js';

const ray = new THREE.Raycaster();
const _v = new THREE.Vector3();
const _hit = new THREE.Vector3();

export class Interaction {
  constructor({ sim, world, player, hands, audio, ui, fx, input, camera }) {
    Object.assign(this, { sim, world, player, hands, audio, ui, fx, input, camera });
    this.target = null;
    this.action = null;
    this.holdT = 0;
    this.working = null;
    this.workAcc = 0;
  }

  setWorld(world, sim) { this.world = world; this.sim = sim; this.target = null; this.action = null; }

  get hand() { return { t: 'hands' }; }
  get cartSlot() { return this.player.cartIndex >= 0 ? { t: 'cart', i: this.player.cartIndex } : null; }

  _pick() {
    ray.setFromCamera({ x: 0, y: 0 }, this.camera);
    const pushing = this.player.cartIndex >= 0;
    ray.far = pushing ? 4.6 : 3.4;
    let best = null, bd = Infinity;
    for (const it of this.world.getInteractables()) {
      if (it.type === 'cart' && it.i === this.player.cartIndex) continue;
      if (!ray.ray.intersectBox(it.box, _hit)) continue;
      const d = _hit.distanceTo(ray.ray.origin);
      // el montón tiene prioridad baja si hay algo más cerca
      const score = d + (it.type === 'pile' ? 0.6 : 0);
      if (d <= ray.far && score < bd) { bd = score; best = it; }
    }
    // montón: también al estar pegado a él mirando hacia abajo
    if (!best) {
      const p = this.world.level.pile;
      const r = this.world.mound.radius();
      const dist = Math.hypot(this.player.x - p.x, this.player.z - p.z);
      if (dist < r + 1.2 && this.sim.pile > 0) best = this.world.interactables.find((i) => i.type === 'pile');
    }
    return best;
  }

  /** Devuelve la acción disponible para el objetivo: {label, hold, continuous?, run, info?} */
  _resolve(it) {
    if (!it) return null;
    const sim = this.sim, H = sim.hands, C = this.cartSlot;
    const cart = C ? sim.carts[C.i].holder : null;
    const hand = this.hand;
    const can = (from, to) => { const a = sim.avail(from); return a.count > 0 && sim.space(to, a.kind) > 0; };
    const move = (from, to, label, opts = {}) => ({
      label, hold: opts.hold ?? 0.25, anim: opts.anim || 'grab',
      run: () => { const n = sim.transfer(from, to, opts.max); if (n) this._feedback(n, opts.verb || label, to, it); else this.audio.play('error'); return n; },
    });
    const pileBox = () => null;
    switch (it.type) {
      case 'pile': {
        if (sim.pile <= 0) return { info: '¡El montón está vacío!' };
        if (C) {
          if (sim.space(C, 'dirty') <= 0) return { info: cart.count ? 'Carrito lleno o con otro tipo de ropa' : null };
          return { label: `Llenar carrito (${fmt(sim.space(C, 'dirty'))} libres)`, continuous: true, work: null, tick: (dt) => this._stream({ t: 'pile' }, C, sim.cartCap * dt / 1.6, it) };
        }
        if (H.count && H.kind !== 'dirty') return { info: `Llevas ropa ${KIND_NAMES[H.kind]} (Q para soltar)` };
        if (sim.space(hand, 'dirty') <= 0) return { info: 'Tienes los brazos llenos' };
        return move({ t: 'pile' }, hand, `Coger brazada (${fmt(Math.min(sim.pile, sim.space(hand, 'dirty')))})`, { verb: 'Recogidas', hold: 0.35 });
      }
      case 'hopper':
        if (C && cart.kind === 'dirty' && cart.count) return move(C, { t: 'hopper' }, 'Vaciar carrito en la tolva', { hold: 0.5, anim: 'deposit', verb: 'A clasificar' });
        if (H.kind === 'dirty' && H.count) return move(hand, { t: 'hopper' }, 'Echar a la tolva', { anim: 'deposit', verb: 'A clasificar' });
        if (sim.hopper > 0 && !C) return { label: `Clasificar (${fmt(sim.hopper)} en tolva) — mantén`, continuous: true, work: 'sort', tick: (dt) => { const n = sim.sortWork(dt); if (n) { this.world.sorter.pulse(); this._sortFx(n); } } };
        return { info: 'Tolva vacía: trae ropa sucia para clasificar' };
      case 'bins':
        if (sim.bins <= 0) return { info: 'No hay ropa clasificada todavía' };
        if (C) return sim.space(C, 'sorted') > 0 ? { label: 'Cargar ropa clasificada en el carrito', continuous: true, tick: (dt) => this._stream({ t: 'bins' }, C, sim.cartCap * dt / 1.2, it) } : { info: 'El carrito no admite esta ropa' };
        if (H.count && H.kind !== 'sorted') return { info: `Llevas ropa ${KIND_NAMES[H.kind]}` };
        return move({ t: 'bins' }, hand, 'Coger ropa clasificada', { verb: 'Recogidas' });
      case 'washer': {
        const w = sim.washers[it.i];
        if (!w.active) return { info: 'Hueco libre: compra una lavadora en la tienda (B)' };
        const slot = { t: 'washer', i: it.i };
        if (w.state === 'running') return { info: `${it.model.phase || 'Lavando'}… ${Math.ceil(w.cycle - w.t)} s` };
        if (w.state === 'done') {
          if (C) return can(slot, C) ? move(slot, C, 'Sacar ropa lavada al carrito', { hold: 0.5, verb: 'Al carrito' }) : { info: 'El carrito tiene otro tipo de ropa' };
          if (H.count && H.kind !== 'wet') return { info: `Llevas ropa ${KIND_NAMES[H.kind]}` };
          return move(slot, hand, 'Sacar ropa lavada', { verb: 'Recogidas' });
        }
        // vacía o cargada
        if (C && cart.count && (cart.kind === 'dirty' || cart.kind === 'sorted') && sim.space(slot, cart.kind) > 0) return move(C, slot, `Cargar lavadora desde el carrito`, { hold: 0.5, anim: 'deposit', verb: 'A la lavadora' });
        if (H.count && (H.kind === 'dirty' || H.kind === 'sorted') && sim.space(slot, H.kind) > 0) return move(hand, slot, 'Meter ropa en la lavadora', { anim: 'deposit', verb: 'A la lavadora' });
        if (w.state === 'loaded') {
          if (!w.detergent && !sim.mods.autoDetergent) {
            if (sim.detergentDoses <= 0) return { info: 'Falta detergente: recárgalo en el estante 🧴' };
            return { label: `Añadir detergente (${sim.detergentDoses} dosis)`, hold: 0.2, anim: 'pour', run: () => { if (sim.addDetergent(it.i)) { it.model.openDrawer(); this.audio.play('detergent'); this._bubbles(it.model); } } };
          }
          return { label: `▶ Iniciar ciclo de lavado (${fmt(w.load)})`, hold: 0.15, anim: 'press', run: () => { if (sim.startWasher(it.i)) this.audio.play('washerStart'); } };
        }
        return { info: 'Lavadora vacía: carga ropa sucia o clasificada' };
      }
      case 'dryer': {
        const d = sim.dryers[it.i];
        if (!d.active) return { info: 'Hueco libre: compra una secadora en la tienda (B)' };
        const slot = { t: 'dryer', i: it.i };
        if (d.state === 'running') return { info: `Secando… ${Math.ceil(d.cycle - d.t)} s` };
        if (d.state === 'done') {
          if (C) return can(slot, C) ? move(slot, C, 'Sacar ropa seca al carrito', { hold: 0.5, verb: 'Al carrito' }) : { info: 'El carrito tiene otro tipo de ropa' };
          if (H.count && H.kind !== 'dry') return { info: `Llevas ropa ${KIND_NAMES[H.kind]}` };
          return move(slot, hand, 'Sacar ropa seca', { verb: 'Recogidas' });
        }
        if (C && cart.kind === 'wet' && cart.count && sim.space(slot, 'wet') > 0) return move(C, slot, 'Cargar secadora desde el carrito', { hold: 0.5, anim: 'deposit', verb: 'A la secadora' });
        if (H.kind === 'wet' && H.count && sim.space(slot, 'wet') > 0) return move(hand, slot, 'Meter ropa mojada', { anim: 'deposit', verb: 'A la secadora' });
        if (d.state === 'loaded') return { label: `▶ Iniciar secado (${fmt(d.load)})`, hold: 0.15, anim: 'press', run: () => { if (sim.startDryer(it.i)) this.audio.play('washerStart'); } };
        return { info: 'Secadora vacía: trae ropa lavada (mojada)' };
      }
      case 'foldIn': {
        const f = sim.folds[it.i];
        const slot = { t: 'foldIn', i: it.i };
        if (C && cart.kind === 'dry' && cart.count) return move(C, slot, 'Descargar ropa seca en la mesa', { hold: 0.5, anim: 'deposit', verb: 'A doblar' });
        if (H.kind === 'dry' && H.count) return move(hand, slot, 'Dejar ropa seca en la mesa', { anim: 'deposit', verb: 'A doblar' });
        if (f.input > 0 && !C) return { label: `Doblar ropa (${fmt(f.input)}) — mantén`, continuous: true, work: 'fold', tick: (dt) => { const n = sim.foldWork(it.i, dt); if (n) { this.audio.play('fold'); this._float(`+${fmt(n)} dobladas`, '#ffffff'); } } };
        return { info: 'Trae ropa seca para doblar' };
      }
      case 'foldOut': {
        const f = sim.folds[it.i];
        const slot = { t: 'foldOut', i: it.i };
        if (f.output <= 0) return this._resolve({ ...it, type: 'foldIn' });
        if (C) return sim.space(C, 'folded') > 0 ? move(slot, C, 'Cargar ropa doblada al carrito', { hold: 0.4, verb: 'Al carrito' }) : { info: 'El carrito tiene otro tipo de ropa' };
        if (H.count && H.kind !== 'folded') return { info: `Llevas ropa ${KIND_NAMES[H.kind]}` };
        return move(slot, hand, 'Coger ropa doblada', { verb: 'Recogidas' });
      }
      case 'storage':
        if (C && cart.kind === 'folded' && cart.count) return move(C, { t: 'storage' }, 'Almacenar todo el carrito', { hold: 0.5, anim: 'deposit', verb: 'Almacenadas' });
        if (H.kind === 'folded' && H.count) return move(hand, { t: 'storage' }, 'Almacenar ropa doblada', { anim: 'deposit', verb: 'Almacenadas' });
        return { info: `Almacén: ${fmt(sim.stored)} prendas limpias` };
      case 'detergent':
        if (sim.detergentDoses >= 10) return { info: 'Ya tienes el detergente lleno (10 dosis)' };
        return { label: 'Coger detergente (10 dosis)', hold: 0.3, anim: 'grab', run: () => { sim.refillDetergent(); this.audio.play('pickup'); this._float('🧴 Detergente 10/10', '#4fc3ff'); } };
      case 'cart': {
        const c = sim.carts[it.i].holder;
        const slot = { t: 'cart', i: it.i };
        if (H.count && sim.space(slot, H.kind) > 0) return { ...move(hand, slot, 'Echar al carrito', { anim: 'deposit', verb: 'Al carrito' }), alt: 'F: empujar' };
        if (!H.count && c.count) return { ...move(slot, hand, 'Coger brazada del carrito', { verb: 'Recogidas' }), alt: 'F: empujar' };
        return { info: 'F: empujar carrito', alt: 'F: empujar' };
      }
      case 'floor': {
        const f = sim.floor.find((q) => q.id === it.id);
        if (!f) return null;
        const to = C || hand;
        if (sim.space(to, f.kind) <= 0) return { info: `Ropa ${KIND_NAMES[f.kind]} en el suelo (${fmt(f.count)})` };
        return move({ t: 'floor', i: f.id }, to, `Recoger ropa del suelo (${fmt(f.count)})`, { verb: 'Recogidas' });
      }
      default: return pileBox();
    }
  }

  _stream(from, to, amount, it) {
    this.workAcc += amount;
    const n = Math.floor(this.workAcc);
    if (n <= 0) return;
    this.workAcc -= n;
    const got = this.sim.transfer(from, to, n);
    if (got) { this.audio.play('pickup'); this._float(`+${fmt(got)}`, '#ffd23f', true); }
  }

  _feedback(n, verb, to, it) {
    this.audio.play(to.t === 'hands' ? 'pickup' : 'drop');
    this._float(`${verb}: ${fmt(n)}`, to.t === 'storage' ? '#5cff8a' : '#ffd23f');
    if (to.t === 'storage') { this.audio.play('coin'); const c = it.model?.center?.(_v); if (c) this.fx.spark.emit({ x: c.x, y: c.y, z: c.z, count: 40, spread: [2.5, 1, 0.5], vel: [0, 1.5, 0], velSpread: 1.5, life: 1, size: 0.2, sizeEnd: 0.02, palette: ['#5cff8a', '#ffd23f', '#ffffff'] }); }
  }

  _float(text, color, merge = false) { this.ui.floatText(text, color, merge); }

  _sortFx(n) {
    if (Math.random() > 0.35) return;
    const s = this.world.sorter;
    const from = s.hopperWorld(new THREE.Vector3());
    const bin = Math.floor(Math.random() * 3);
    const to = s.binWorld(bin, new THREE.Vector3());
    const type = Math.floor(Math.random() * 11);
    this.world.physics.spawn({ type, x: from.x, y: from.y, z: from.z, vx: (to.x - from.x) * 1.4, vy: 3.5, vz: (to.z - from.z) * 1.4, kind: 'dirty', flutter: 0.3, life: 1.2, scale: 0.6 });
    this.audio.play('sort');
  }

  _bubbles(model) {
    const p = model.worldPoint(-0.75, 2.6, 1.2);
    this.fx.foam.emit({ x: p.x, y: p.y, z: p.z, count: 30, vel: [0, 0.8, 0], velSpread: 0.5, life: 2, size: 0.08, sizeEnd: 0.16, alpha: 0.9 });
  }

  /** Bucle de interacción. Devuelve el estado para la UI. */
  update(dt) {
    const inp = this.input;
    const sim = this.sim;
    if (!this.player.frozen) {
      // F: agarrar / soltar carrito
      if (inp.hit('KeyF')) this._toggleCart();
      // Q: soltar lo que llevas
      if (inp.hit('KeyQ') && sim.hands.count) {
        const f = this.player.forward(_v);
        const n = sim.dropToFloor(this.hand, this.player.x + f.x * 1.2, this.player.z + f.z * 1.2);
        if (n) { this.audio.play('drop'); this.hands.play('deposit'); this._float(`Soltadas: ${fmt(n)}`, '#ff9a3c'); }
      }
    }
    this.target = this.player.frozen ? null : this._pick();
    const act = this._resolve(this.target);
    this.action = act;
    const pressing = !this.player.frozen && (inp.down('KeyE') || inp.down('Mouse0'));
    this.working = null;
    let progress = 0;
    if (act && act.label && pressing) {
      if (act.continuous) {
        this.working = act.work || null;
        act.tick(dt);
        progress = -1;
      } else {
        this.holdT += dt;
        progress = Math.min(1, this.holdT / Math.max(0.01, act.hold));
        if (this.holdT >= act.hold && !this.fired) {
          this.fired = true;
          this.hands.play(act.anim || 'grab');
          act.run();
        }
      }
    } else { this.holdT = 0; this.fired = false; this.workAcc = 0; }
    if (!pressing) this.fired = false;
    // estado de las manos
    const H = sim.hands;
    this.hands.setCarry(H.kind, H.count, sim.armCap);
    return { target: this.target, action: act, progress };
  }

  _toggleCart() {
    const sim = this.sim, p = this.player;
    if (p.cartIndex >= 0) { p.cartIndex = -1; this.audio.play('click'); return; }
    // carrito al que se apunta o el más cercano
    let idx = this.target?.type === 'cart' ? this.target.i : -1;
    if (idx < 0) {
      let bd = 2.6;
      sim.carts.forEach((c, i) => { const d = Math.hypot(c.x - p.x, c.z - p.z); if (d < bd) { bd = d; idx = i; } });
    }
    if (idx < 0) { this.ui.toast('No hay ningún carrito cerca', 'warn'); return; }
    // las manos deben estar libres: lo que llevas va al carrito si cabe
    if (sim.hands.count) {
      const n = sim.transfer(this.hand, { t: 'cart', i: idx });
      if (sim.hands.count) { this.ui.toast('Suelta lo que llevas (Q) o échalo al carrito', 'warn'); return; }
      if (n) this._float(`Al carrito: ${fmt(n)}`, '#ffd23f');
    }
    p.cartIndex = idx;
    this.audio.play('click');
  }
}
