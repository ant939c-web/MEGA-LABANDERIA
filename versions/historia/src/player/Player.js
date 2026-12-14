// Controlador en primera persona.
import * as THREE from 'three';
import { CARRIER_OFFSET, CARRIER_RADIUS } from '../world/Carrier.js';

const PI = Math.PI;
const RADIUS = 0.35;

export class Player {
  constructor(camera, input, world, sim, audio) {
    this.camera = camera; this.input = input; this.world = world; this.sim = sim; this.audio = audio;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0;
    this.eye = 1.7; this.crouch = 0;
    this.onGround = true; this.vy = 0;
    this.bob = 0; this.bobAmt = 0; this.stepPhase = 0;
    this.sens = 0.0022; this.invertY = false;
    this.frozen = false;
    this.speedNow = 0;
    this.running = false;
    this.landKick = 0;
  }

  get x() { return this.pos.x; }
  get z() { return this.pos.z; }

  spawn(level) {
    this.pos.set(level.spawn.x, 0, level.spawn.z);
    // se empieza mirando hacia el centro de la lavandería (las montañas), no a la pared
    const { x, z } = level.spawn;
    this.yaw = Math.hypot(x, z) > 2 ? Math.atan2(x, z) : level.spawn.yaw; this.pitch = 0.02;
    this.vel.set(0, 0, 0); this.vy = 0;
  }

  /** ¿Conduce el vehículo de carga? */
  get ridingVehicle() { return this.sim.usingCarrier && this.sim.carrier.tier === 4; }
  get pushing() { return this.sim.usingCarrier; }

  forward(out = new THREE.Vector3()) { return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }

  _collide(p, r, colliders, footY) {
    for (let it = 0; it < 3; it++) {
      let any = false;
      for (const c of colliders) {
        if (c.maxY <= footY + 0.45) continue; // se puede pisar
        const cx = Math.max(c.minX, Math.min(p.x, c.maxX));
        const cz = Math.max(c.minZ, Math.min(p.z, c.maxZ));
        const dx = p.x - cx, dz = p.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        any = true;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          p.x = cx + (dx / d) * r; p.z = cz + (dz / d) * r;
        } else {
          // centro dentro de la caja: empujar por el eje más corto
          const ox = Math.min(p.x - c.minX, c.maxX - p.x), oz = Math.min(p.z - c.minZ, c.maxZ - p.z);
          if (ox < oz) p.x = p.x - c.minX < c.maxX - p.x ? c.minX - r : c.maxX + r;
          else p.z = p.z - c.minZ < c.maxZ - p.z ? c.minZ - r : c.maxZ + r;
        }
      }
      if (!any) break;
    }
  }

  update(dt) {
    const inp = this.input;
    if (!this.frozen && inp.locked) {
      this.yaw -= inp.dx * this.sens;
      this.pitch -= inp.dy * this.sens * (this.invertY ? -1 : 1);
      this.pitch = Math.max(-1.45, Math.min(1.4, this.pitch));
    }
    let mx = 0, mz = 0;
    if (!this.frozen) {
      if (inp.down('KeyW') || inp.down('ArrowUp')) mz -= 1;
      if (inp.down('KeyS') || inp.down('ArrowDown')) mz += 1;
      if (inp.down('KeyA') || inp.down('ArrowLeft')) mx -= 1;
      if (inp.down('KeyD') || inp.down('ArrowRight')) mx += 1;
    }
    const crouching = !this.frozen && (inp.down('KeyC') || inp.down('ControlLeft'));
    this.crouch += ((crouching ? 1 : 0) - this.crouch) * Math.min(1, dt * 10);
    const sim = this.sim;
    const pushing = sim.usingCarrier;
    const tier = sim.carrier.tier;
    const riding = pushing && tier === 4;
    this.running = !crouching && !riding && inp.down('ShiftLeft') && mz < 0;
    let speed = crouching ? 2.3 : this.running ? 8.2 : 4.6;
    if (riding) speed = inp.down('ShiftLeft') ? 9.5 : 7.2;
    // mejoras de velocidad, peso del transporte y espuma resbaladiza
    speed *= (riding ? sim.mods.moveMul * (sim.S.diffMove || 1) : sim.moveMul) * sim.foamSlow(this.pos.x, this.pos.z) * sim.carrySlow(); // la carga pesa
    const len = Math.hypot(mx, mz) || 1;
    const sx = Math.sin(this.yaw), cz = Math.cos(this.yaw);
    const wx = (mx * cz + mz * sx) / len * speed;
    const wz = (-mx * sx + mz * cz) / len * speed;
    const accel = this.onGround ? (riding ? 5 : 14) : 3;
    this.vel.x += (wx * (mx || mz ? 1 : 0) - this.vel.x) * Math.min(1, dt * accel);
    this.vel.z += (wz * (mx || mz ? 1 : 0) - this.vel.z) * Math.min(1, dt * accel);
    // salto
    if (!this.frozen && this.onGround && inp.hit('Space') && !pushing) { this.vy = 5.2; this.onGround = false; this.audio?.play('step', { gain: 1.4 }); }
    const prev = this.pos.clone();
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    // colisiones (el transporte aparcado también es un obstáculo)
    const cols = this.world.solidColliders();
    let all = cols;
    if (tier > 0 && !sim.carrier.attached) {
      const b = this.world.carrier.box;
      all = cols.concat([{ minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z, maxY: Math.max(1.2, b.max.y) }]);
    }
    this._collide(this.pos, RADIUS, all, this.pos.y);
    // transporte empujado (o conducido): su caja también choca con el entorno
    if (pushing) {
      const c = sim.carrier;
      const f = this.forward();
      const off = CARRIER_OFFSET[tier], rad = CARRIER_RADIUS[tier];
      const cOff = riding ? 1.4 : off;
      const cp = new THREE.Vector3(this.pos.x + f.x * cOff, 0, this.pos.z + f.z * cOff);
      const before = cp.clone();
      this._collide(cp, rad, cols, 0);
      const corr = cp.sub(before);
      this.pos.x += corr.x; this.pos.z += corr.z;
      this._collide(this.pos, RADIUS, all, this.pos.y);
      c.x = this.pos.x + f.x * off; c.z = this.pos.z + f.z * off;
      c.yaw = Math.atan2(f.x, f.z);
    }
    // suelo (incluida la montaña de ropa: ¡se puede escalar!)
    const g = this.world.heightAt(this.pos.x, this.pos.z);
    // techo: no se puede subir a donde la cabeza tocaría el techo (o una lámpara/viga)
    const eyeH = (riding ? 2.05 : 1.7) - this.crouch * 0.75;
    const topAt = (x, z) => Math.min(this.world.H - 0.3, this.world.headAt ? this.world.headAt(x, z) - 0.05 : this.world.H);
    const tooHigh = g > topAt(this.pos.x, this.pos.z) - eyeH - 0.2 && g > this.pos.y + 0.02;
    if ((g - this.pos.y > 0.9 && this.onGround) || (pushing && g > 0.7) || tooHigh) { // demasiado empinado, con el transporte o bajo el techo
      this.pos.x = prev.x; this.pos.z = prev.z;
      if (pushing) { const f = this.forward(); const off = CARRIER_OFFSET[tier]; sim.carrier.x = this.pos.x + f.x * off; sim.carrier.z = this.pos.z + f.z * off; }
    }
    // límites de seguridad
    const W = this.world.W / 2 - 0.4, D = this.world.D / 2 - 0.4;
    this.pos.x = Math.max(-W, Math.min(W, this.pos.x));
    this.pos.z = Math.max(-D, Math.min(D, this.pos.z));
    const ground = this.world.heightAt(this.pos.x, this.pos.z);
    this.vy -= 15 * dt;
    this.pos.y += this.vy * dt;
    if (this.pos.y <= ground) {
      if (!this.onGround && this.vy < -4) { this.landKick = Math.min(0.15, -this.vy * 0.02); this.audio?.play('step', { gain: 1.6 }); }
      this.pos.y = this.onGround ? ground + (this.pos.y - ground) * 0 : ground;
      this.vy = 0; this.onGround = true;
    } else if (this.pos.y > ground + 0.05) this.onGround = this.vy <= 0 && this.pos.y - ground < 0.08;
    // balanceo de cabeza y pasos
    const sp = Math.hypot(this.vel.x, this.vel.z);
    this.speedNow = sp;
    this.bobAmt += ((this.onGround && sp > 0.5 ? 1 : 0) - this.bobAmt) * Math.min(1, dt * 8);
    const prevPhase = this.stepPhase;
    this.stepPhase += sp * dt * (this.running ? 1.25 : 1.6);
    if (Math.floor(prevPhase / PI) !== Math.floor(this.stepPhase / PI) && this.onGround && sp > 0.5) this.audio?.play('step', { gain: g > 0.1 ? 0.5 : 1 });
    this.landKick *= Math.exp(-dt * 8);
    // la cámara nunca atraviesa el techo: al saltar se topa; si una montaña crece
    // bajo el jugador, la vista se agacha en vez de salir por arriba
    const top = topAt(this.pos.x, this.pos.z);
    if (this.pos.y + eyeH + 0.15 > top && this.pos.y > ground + 0.01) { this.pos.y = Math.max(ground, top - eyeH - 0.15); this.vy = Math.min(this.vy, 0); }
    const eye = Math.max(0.55, Math.min(eyeH, top - this.pos.y - 0.15));
    const bobY = Math.abs(Math.sin(this.stepPhase)) * 0.06 * this.bobAmt * (this.running ? 1.6 : 1);
    const bobX = Math.cos(this.stepPhase) * 0.035 * this.bobAmt;
    this.camera.position.set(this.pos.x + Math.cos(this.yaw) * bobX, Math.min(top - 0.1, this.pos.y + eye + bobY - this.landKick), this.pos.z - Math.sin(this.yaw) * bobX);
    this.camera.rotation.set(this.pitch, this.yaw, Math.cos(this.stepPhase) * 0.006 * this.bobAmt, 'YXZ');
  }
}
