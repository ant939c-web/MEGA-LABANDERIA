// Interacción del jugador: recoger ropa (montañas, montones, cinta) y meterla
// en las lavadoras. La ropa por donde pasa el jugador se recoge sola;
// mantener E/clic = acción continua (meter en la lavadora, recoger a distancia). F = aparcar/coger el
// transporte. Q = soltar la carga en el suelo.
import * as THREE from 'three';
import { fmt } from '../world/StatusBoard.js';
import { TRANSPORT } from '../sim/upgrades.js';
import { beltNearest } from '../sim/levels.js';
import { buildMixTable, pickFromMix } from '../sim/garments.js';
import { CARRIER_OFFSET } from '../world/Carrier.js';

const ray = new THREE.Raycaster();
const FLOOR_R = 1.8; // radio de recogida de la ropa del suelo
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _hit = new THREE.Vector3();

export class Interaction {
  constructor({ sim, world, player, hands, audio, ui, fx, input, camera }) {
    Object.assign(this, { sim, world, player, hands, audio, ui, fx, input, camera });
    this.target = null;
    this.action = null;
    this.acc = 0;
    this.fxAcc = 0;
    this.sfxT = 0;
    this.handTarget = new THREE.Vector3();
    this.bedTarget = new THREE.Vector3();
    this.mixTable = buildMixTable(world.level.mix);
  }

  setWorld(world, sim) { Object.assign(this, { world, sim }); this.target = null; this.action = null; this.mixTable = buildMixTable(world.level.mix); }

  get slot() { return this.sim.playerSlot; }
  get load() { return this.sim.playerLoad; }

  _reach() { const t = this.sim.carrier.tier; return this.sim.usingCarrier ? (t === 4 ? 6.4 : 4.4 + t * 0.4) : 3.6; }

  _pick() {
    ray.setFromCamera({ x: 0, y: 0 }, this.camera);
    ray.far = this._reach();
    let best = null, bd = Infinity;
    const list = this.world.getInteractables();
    for (const it of list) {
      if (!ray.ray.intersectBox(it.box, _hit)) continue;
      const d = _hit.distanceTo(ray.ray.origin);
      const score = d + (it.type === 'pile' ? 0.5 : 0);
      if (d <= ray.far && score < bd) { bd = score; best = it; }
    }
    if (best) return best;
    // sin apuntar exactamente: montón al que estás pegado o tramo de cinta junto a ti
    const px = this.player.x, pz = this.player.z;
    let bp = null, bdist = Infinity;
    for (const it of list) {
      if (it.type !== 'pile') continue;
      const p = it.pile;
      const d = Math.hypot(px - p.x, pz - p.z) - this.sim.pileRadius(p);
      if (d < 1.4 + (this.sim.usingCarrier ? 1.2 : 0) && d < bdist) { bdist = d; bp = it; }
    }
    if (bp) return bp;
    const bn = beltNearest(this.sim.beltGeo, px, pz);
    if (bn.d < this.sim.beltGeo.width / 2 + 1.6) return { type: 'belt', i: -1, box: null };
    // ropa regada por el suelo: donde mira el jugador (o a sus pies)
    const fp = this._floorPoint(this._floorV || (this._floorV = new THREE.Vector3()));
    if (this.sim.floorNear(fp.x, fp.z, FLOOR_R) > 0) return { type: 'floor', point: fp, box: null };
    return null;
  }

  /** Punto del suelo al que apunta la cámara (dentro del alcance) o justo delante del jugador. */
  _floorPoint(out) {
    ray.setFromCamera({ x: 0, y: 0 }, this.camera);
    const o = ray.ray.origin, d = ray.ray.direction;
    if (d.y < -0.15) {
      const t = (0.1 - o.y) / d.y;
      if (t > 0 && t < this._reach() + 1.5) return out.set(o.x + d.x * t, 0, o.z + d.z * t);
    }
    const f = this.player.forward(_w);
    return out.set(this.player.x + f.x * 1.1, 0, this.player.z + f.z * 1.1);
  }

  _carrierName() { return TRANSPORT[this.sim.carrier.tier].name.toLowerCase(); }

  /** Acción disponible para el objetivo: { label, continuous, tick } o { info }. */
  _resolve(it) {
    if (!it) return null;
    const sim = this.sim, L = this.load;
    const where = sim.usingCarrier ? `al ${this._carrierName()}` : 'en brazos';
    switch (it.type) {
      case 'pile': {
        const p = it.pile;
        if (!p || p.count <= 0) return null;
        const what = p.kind === 'boxers' ? 'calzoncillos' : p.kind === 'foam' ? 'ropa con espuma' : 'ropa sucia';
        if (L.space <= 0) return { info: `¡Carga llena (${fmt(L.count)})! Llévala a una lavadora` };
        return {
          label: `Recoger ${what} ${where} · ${fmt(p.count)} en el montón`, continuous: true,
          tick: (dt) => this._pickPile(p, dt),
        };
      }
      case 'floor': {
        const fp = it.point;
        const n = sim.floorNear(fp.x, fp.z, FLOOR_R);
        if (n <= 0) return null;
        if (L.space <= 0) return { info: `¡Carga llena (${fmt(L.count)})! Llévala a una lavadora` };
        return { label: `Recoger ropa del suelo ${where} · ${fmt(n)} alrededor`, continuous: true, tick: (dt) => this._pickFloor(dt) };
      }
      case 'belt': {
        const n = sim.beltAvailableNear(this.player.x, this.player.z, 2.6);
        if (n <= 0) return { info: `Cinta transportadora · ${fmt(sim.beltCount)} prendas en camino` };
        if (L.space <= 0) return { info: '¡Carga llena! Llévala a una lavadora' };
        return { label: `Coger ropa de la cinta ${where} · ${fmt(n)} al alcance`, continuous: true, tick: (dt) => this._pickBelt(dt) };
      }
      case 'washer': {
        const w = sim.washers[it.i];
        if (!w.active) return { info: 'Hueco libre: compra otra lavadora gigante en la tienda (B)' };
        if (sim.now < w.foamUntil) return { info: `¡Lavadora ${it.i + 1} desbordada de espuma! Vuelve en ${Math.ceil(w.foamUntil - sim.now)} s` };
        if (w.state === 'running') return { info: `Lavadora ${it.i + 1}: ${it.model.phase || 'lavando'}… ${Math.ceil(w.cycle - w.t)} s` };
        const space = sim.washerSpace(it.i);
        if (space <= 0) return { info: 'Lavadora llena: arrancando…' };
        if (L.count <= 0) {
          if (!sim.usingCarrier && sim.carrier.tier && sim.carrier.holder.count) return { info: `Tu ${this._carrierName()} está aparcado con ${fmt(sim.carrier.holder.count)} prendas (F para cogerlo)` };
          return { info: `Lavadora ${it.i + 1} · ${w.load ? `${fmt(w.load)} cargadas · ` : ''}trae ropa sucia` };
        }
        return {
          label: `Meter ropa en la lavadora ${it.i + 1} · ${fmt(Math.min(L.count, space))}`, continuous: true,
          tick: (dt) => this._deposit(it, dt),
        };
      }
      case 'carrier':
        return { info: `F: usar ${this._carrierName()} (${fmt(sim.carrier.holder.count)} / ${fmt(sim.carrier.holder.cap)})` };
      default: return null;
    }
  }

  _amount(dt, mul = 1) {
    this.acc += this.sim.pickRate(this.load) * dt * mul;
    const n = Math.floor(this.acc);
    this.acc -= n;
    return n;
  }

  _destPoint(out) {
    if (this.sim.usingCarrier) return this.world.carrier.bedWorld(out);
    const f = this.player.forward(_w);
    return out.set(this.camera.position.x + f.x * 0.6, this.camera.position.y - 0.45, this.camera.position.z + f.z * 0.6);
  }

  _fly(from, to, opts = {}) {
    this.world.physics.spawn({
      type: pickFromMix(this.mixTable, Math.random()), variant: Math.random() < 0.5 ? 0 : 1,
      x: from.x + (Math.random() - 0.5) * 0.5, y: from.y, z: from.z + (Math.random() - 0.5) * 0.5,
      vx: (Math.random() - 0.5) * 2, vy: 2.5 + Math.random() * 2, vz: (Math.random() - 0.5) * 2,
      target: to, swirl: opts.swirl ?? 1.5, homing: 3, life: 1.6, kind: 'dirty', scale: opts.scale ?? 0.8,
    });
  }

  _pickPile(p, dt) {
    const n = this._amount(dt);
    if (n <= 0) return;
    const got = this.sim.pickFromPile(p.id, this.slot, n);
    if (!got) return;
    // la montaña pierde ropa por donde cavas: se abre un hueco y de ahí salen las prendas hacia las manos
    const hole = this.world.piles.dig(p, this.player.pos, got, this._hole || (this._hole = new THREE.Vector3()));
    const piles = this.world.piles;
    this._pickedFx(got, () => {
      if (!hole) return piles.surfacePoint(p, _v, this.player.pos);
      _v.set(hole.x + (Math.random() - 0.5) * 0.8, 0, hole.z + (Math.random() - 0.5) * 0.8);
      _v.y = piles.heightAt(_v.x, _v.z) + 0.1;
      return _v;
    }, p);
  }

  _pickFloor(dt) {
    const n = this._amount(dt, 1.1);
    if (n <= 0) return;
    const fp = this._floorPoint(this._floorV || (this._floorV = new THREE.Vector3()));
    const got = this.sim.pickFromFloor(fp.x, fp.z, FLOOR_R, this.slot, n);
    if (!got) return;
    this._pickedFx(got, () => _v.set(fp.x + (Math.random() - 0.5) * 1.6, 0.15, fp.z + (Math.random() - 0.5) * 1.6), null);
  }

  _pickBelt(dt) {
    const n = this._amount(dt, 1.15);
    if (n <= 0) return;
    const got = this.sim.pickFromBelt(this.player.x, this.player.z, 2.6, this.slot, n);
    if (!got) return;
    const bn = beltNearest(this.sim.beltGeo, this.player.x, this.player.z);
    this._pickedFx(got, () => _v.set(bn.x, this.sim.beltGeo.height + 0.2, bn.z), null);
  }

  /** Prendas volando del origen a las manos/transporte + prendas que resbalan. */
  _pickedFx(got, fromFn, pile) {
    this.fxAcc += got;
    const per = Math.max(1, this.sim.pickRate(this.load) / 14); // ~14 prendas visibles por segundo
    let k = Math.min(4, Math.floor(this.fxAcc / per));
    if (k > 0) {
      this.fxAcc -= k * per;
      const dest = this.sim.usingCarrier ? this.bedTarget : this.handTarget;
      while (k-- > 0) {
        this._fly(fromFn(), dest);
        // la montaña reacciona: alguna prenda resbala ladera abajo
        if (pile && Math.random() < 0.45) {
          const s = this.world.piles.surfacePoint(pile, _w);
          const dx = s.x - pile.x, dz = s.z - pile.z, d = Math.hypot(dx, dz) || 1;
          this.world.physics.spawn({ type: pickFromMix(this.mixTable, Math.random()), x: s.x, y: s.y + 0.1, z: s.z, vx: dx / d * 1.5, vy: 0.5, vz: dz / d * 1.5, kind: 'dirty', flutter: 0.4, bounce: 0.2, life: 8 });
        }
      }
    }
    if (--this.sfxT <= 0) { this.audio.play('pickup', { gain: 0.8 }); this.sfxT = 8; }
    if (!this.hands.action && !this.sim.usingCarrier) this.hands.play('grab', 0.35); // con el carrito las manos siguen en el asa
    this.ui.floatText(`+${fmt(got)}`, '#ffd23f', true);
  }

  _deposit(it, dt) {
    const sim = this.sim;
    const n = this._amount(dt, 1.6);
    if (n <= 0) return;
    const got = sim.depositToWasher(it.i, this.slot, n, null);
    if (!got) return;
    const m = it.model;
    m.feed();
    this.fxAcc += got;
    const per = Math.max(1, sim.pickRate(this.load) * 1.6 / 16);
    let k = Math.min(4, Math.floor(this.fxAcc / per));
    if (k > 0) {
      this.fxAcc -= k * per;
      const mouth = m.mouth(it._mouth || (it._mouth = new THREE.Vector3()));
      while (k-- > 0) this._fly(this._destPoint(_v), mouth, { swirl: 0.5, scale: 0.7 });
    }
    if (--this.sfxT <= 0) { this.audio.play('drop', { gain: 0.9 }); this.sfxT = 7; }
    if (!this.hands.action) this.hands.play('deposit', 0.35);
    this.ui.floatText(`🫧 ${fmt(got)} a lavar`, '#5cff8a', true);
  }

  /** Bucle de interacción. Devuelve el estado para la UI. */
  update(dt) {
    const inp = this.input;
    const sim = this.sim;
    // objetivos de vuelo (se actualizan cada fotograma: las prendas persiguen las manos)
    this._destPoint(this.handTarget);
    if (sim.carrier.tier) this.world.carrier.bedWorld(this.bedTarget);
    if (!this.player.frozen) {
      if (inp.hit('KeyF')) this._toggleCarrier();
      if (inp.hit('KeyQ') && this.load.count) {
        const f = this.player.forward(_v);
        const d = sim.usingCarrier ? (sim.carrier.tier === 4 ? 5.5 : 3) : 1.2;
        const n = sim.dropToFloor(this.slot, this.player.x + f.x * d, this.player.z + f.z * d);
        if (n) { this.audio.play('drop'); this.hands.play('deposit'); this.ui.floatText(`Soltadas: ${fmt(n)}`, '#ff9a3c'); }
      }
    }
    this.target = this.player.frozen ? null : this._pick();
    const act = this._resolve(this.target);
    this.action = act;
    const pressing = !this.player.frozen && (inp.down('KeyE') || inp.down('Mouse0'));
    let progress = 0;
    if (act && act.label && pressing) { act.tick(dt); progress = -1; }
    else if (!this.player.frozen && this._autoPick(dt)) {
      // recogida automática: no hace falta pulsar nada
      const L = this.load;
      this.action = { info: `🧺 Recogiendo sola… ${fmt(L.count)} / ${fmt(L.cap)}${L.space <= 0 ? ' · ¡lleno! llévala a una lavadora' : ''}` };
    } else { this.acc = 0; this.fxAcc = 0; }
    this.hands.setCarry('dirty', sim.usingCarrier ? 0 : sim.hands.count, sim.armCap);
    return { target: this.target, action: this.action, progress };
  }

  /**
   * Recogida automática: la ropa que hay por donde pasa el jugador (suelo bajo el
   * carrito, montaña o montón que toca, cinta a su lado) entra sola en la carga.
   * Devuelve true si este fotograma recogió algo.
   */
  _autoPick(dt) {
    const sim = this.sim, L = this.load;
    if (L.space <= 0) return false;
    const p = this.player, f = p.forward(_w);
    // punto de recogida: la boca del carrito (o justo delante de los pies)
    const off = sim.usingCarrier ? CARRIER_OFFSET[sim.carrier.tier] || 1.2 : 0.8;
    const cx = p.x + f.x * off, cz = p.z + f.z * off;
    // 1) montaña o montón que toca el jugador o su carrito
    let best = null, bd = Infinity;
    for (const pl of sim.piles) {
      if (pl.count <= 0) continue;
      const r = sim.pileRadius(pl);
      const d = Math.min(Math.hypot(cx - pl.x, cz - pl.z), Math.hypot(p.x - pl.x, p.z - pl.z)) - r;
      if (d < 0.9 && d < bd) { bd = d; best = pl; }
    }
    if (best) { const before = L.count; this._pickPile(best, dt); return L.count > before || this.acc > 0; }
    // 2) cinta transportadora pegada al jugador
    const bn = beltNearest(sim.beltGeo, p.x, p.z);
    if (bn.d < sim.beltGeo.width / 2 + 1.0 && sim.beltAvailableNear(p.x, p.z, 2.6) > 0) { this._pickBelt(dt); return true; }
    // 3) ropa regada por el suelo bajo el carrito
    const R = sim.usingCarrier ? FLOOR_R + 0.4 : FLOOR_R;
    if (sim.floorNear(cx, cz, R) > 0) {
      const n = this._amount(dt, 1.1);
      if (n > 0) {
        const got = sim.pickFromFloor(cx, cz, R, this.slot, n);
        if (got) this._pickedFx(got, () => _v.set(cx + (Math.random() - 0.5) * 1.6, 0.15, cz + (Math.random() - 0.5) * 1.6), null);
      }
      return true;
    }
    return false;
  }

  _toggleCarrier() {
    const sim = this.sim, p = this.player, c = sim.carrier;
    if (!c.tier) { this.ui.toast('Aún no tienes transporte: cómpralo en la tienda (B)', 'warn'); return; }
    if (c.attached) { sim.parkCarrier(); this.audio.play('click'); this.ui.toast(`${TRANSPORT[c.tier].name} aparcado (F para cogerlo)`, 'info'); return; }
    if (Math.hypot(c.x - p.x, c.z - p.z) > CARRIER_OFFSET[c.tier] + 3.2) { this.ui.toast(`Tu ${this._carrierName()} está lejos: acércate a él`, 'warn'); return; }
    if (!sim.attachCarrier()) { this.ui.toast('No cabe lo que llevas: suéltalo (Q) o mételo en una lavadora', 'warn'); return; }
    // colocarse en el asa (o en el asiento) mirando en la dirección del transporte
    const off = CARRIER_OFFSET[c.tier];
    p.yaw = c.yaw + Math.PI;
    p.pos.x = c.x - Math.sin(c.yaw) * off; p.pos.z = c.z - Math.cos(c.yaw) * off;
    this.audio.play('click');
  }
}
