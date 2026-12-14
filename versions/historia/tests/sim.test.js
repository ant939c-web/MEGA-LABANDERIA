import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, START_CLOTHES, footprintAABB, beltGeometry, beltRects, washerAccess, makeStoryLevel } from '../src/sim/levels.js';
import { CHAPTERS, DIFFICULTY } from '../src/story/chapters.js';
import { LaundrySim, pileRadius } from '../src/sim/LaundrySim.js';
import { TRANSPORT } from '../src/sim/upgrades.js';

const ok = (sim, msg = '') => {
  const a = sim.audit();
  assert.ok(a.ok, `Auditoría fallida ${msg}: ${JSON.stringify(a)}`);
};
const biggest = (sim) => sim.piles.reduce((m, p) => (!m || p.count > m.count ? p : m), null);

test('los 10 niveles empiezan con 1.000.000 de prendas repartidas por toda la lavandería', () => {
  assert.equal(LEVELS.length, 10);
  for (const lvl of LEVELS) {
    const sim = new LaundrySim(lvl);
    assert.equal(lvl.startClothes, START_CLOTHES);
    assert.equal(sim.pending, 1_000_000);
    assert.equal(sim.pileTotal, 1_000_000);
    const big = sim.piles.filter((p) => p.role !== 'scatter');
    const small = sim.piles.filter((p) => p.role === 'scatter');
    assert.ok(big.length >= 10, `${lvl.name}: montañas ${big.length}`);
    assert.ok(small.length >= 40, `${lvl.name}: ropa por los pasillos ${small.length}`);
    // repartida: hay montones en los cuatro cuadrantes
    const quads = new Set(sim.piles.map((p) => (p.x > 0 ? 1 : 0) + (p.z > 0 ? 2 : 0)));
    assert.equal(quads.size, 4, `${lvl.name}: cuadrantes`);
    // montañas grandes: alguna supera la mitad de la altura del techo
    assert.ok(big.some((p) => p.H > lvl.height * 0.5), `${lvl.name}: montañas altas`);
    ok(sim, lvl.name);
  }
});

test('mecánica principal: recoger de un montón → llevar a la lavadora → arranca sola y cuenta como lavada', () => {
  const sim = new LaundrySim(LEVELS[0]);
  const p = biggest(sim);
  const before = p.count;
  const got = sim.pickFromPile(p.id, { t: 'hands' });
  assert.equal(got, sim.armCap);
  assert.equal(p.count, before - got);
  assert.equal(sim.pending, 1_000_000); // aún no está lavada
  ok(sim, 'en brazos');
  const n = sim.depositToWasher(0, { t: 'hands' });
  assert.equal(n, got);
  assert.equal(sim.hands.count, 0);
  assert.equal(sim.washed, got);
  assert.equal(sim.pending, 1_000_000 - got); // el contador baja al instante
  assert.ok(sim.coins > 0);
  const w = sim.washers[0];
  assert.equal(w.state, 'filling');
  sim.tick(0.25); sim.tick(0.25);
  for (let i = 0; i < 12; i++) sim.tick(0.25);
  assert.equal(w.state, 'running'); // arranque automático
  // mientras lava no admite más ropa
  sim.pickFromPile(p.id, { t: 'hands' });
  assert.equal(sim.depositToWasher(0, { t: 'hands' }), 0);
  for (let t = 0; t < 40; t += 0.25) sim.tick(0.25);
  assert.equal(w.state, 'idle');
  assert.equal(sim.stats.washCycles, 1);
  ok(sim, 'ciclo');
});

test('sistemas de transporte: más capacidad por nivel desbloqueado', () => {
  // Modo Historia: el vehículo de carga se desbloquea en el capítulo 7
  const sim = new LaundrySim(makeStoryLevel(8, CHAPTERS, DIFFICULTY.normal));
  sim.coins = 1e9;
  const caps = [sim.playerLoad.cap];
  for (let t = 1; t < TRANSPORT.length; t++) {
    assert.ok(sim.buy('transport'));
    assert.equal(sim.carrier.tier, t);
    assert.ok(sim.usingCarrier);
    caps.push(sim.playerLoad.cap);
  }
  for (let i = 1; i < caps.length; i++) assert.ok(caps[i] > caps[i - 1], `capacidades ${caps}`);
  assert.equal(sim.canBuy('transport'), false);
  // con el vehículo se recoge muchísimo de una vez y se reparte en varias lavadoras
  const p = biggest(sim);
  const got = sim.pickFromPile(p.id, sim.playerSlot);
  assert.equal(got, sim.carrierCap);
  let left = got;
  for (const w of sim.washers) if (w.active && left > 0) left -= sim.depositToWasher(w.id, sim.playerSlot);
  assert.equal(sim.carrier.holder.count, left);
  ok(sim, 'vehículo');
  // aparcar el transporte: se vuelve a usar las manos
  sim.carrier.attached = false;
  assert.equal(sim.playerSlot.t, 'hands');
});

test('cinta transportadora: transporta, entrega al montón final, se puede recoger y se desborda', () => {
  const sim = new LaundrySim(LEVELS[0]);
  const end = sim.piles.find((p) => p.role === 'belt');
  assert.ok(end, 'montón al final de la cinta');
  const endBefore = end.count;
  const r = sim.addToBelt(3000, 'Ana');
  assert.equal(r.onBelt, 3000);
  assert.equal(sim.beltCount, 3000);
  assert.equal(sim.introduced, 1_003_000);
  ok(sim, 'en la cinta');
  // recoger de la cinta cuando pasa por delante
  for (let t = 0; t < 3; t += 0.1) sim.tick(0.1);
  const front = sim.belt.items[0];
  const pt = sim.beltPoint(front.s);
  const got = sim.pickFromBelt(pt.x + 1.5, pt.z, 2, { t: 'hands' });
  assert.ok(got > 0, 'recoge de la cinta');
  assert.equal(sim.stats.beltPicked, got);
  ok(sim, 'recogida');
  // el resto llega al montón del final
  for (let t = 0; t < 120; t += 0.25) sim.tick(0.25);
  assert.equal(sim.beltCount, 0);
  assert.equal(end.count, endBefore + 3000 - got);
  ok(sim, 'entregada');
  // desbordamiento
  const big = sim.addToBelt(sim.beltCap + 5000);
  assert.equal(big.onBelt, sim.beltCap);
  assert.equal(big.spill, 5000);
  assert.ok(big.spillPile && big.spillPile.count === 5000);
  ok(sim, 'desborde');
});

test('acciones de regalos mantienen la contabilidad exacta', () => {
  const sim = new LaundrySim(LEVELS[3]);
  const piles0 = sim.piles.length;
  const a = sim.addClothes(5000, { newPile: true, owner: 'Luis' });
  assert.equal(a.n, 5000);
  assert.equal(sim.piles.length, piles0 + 1);
  sim.addClothes(25000, { truck: true, kind: 'boxers' });
  assert.equal(sim.piles.find((p) => p.role === 'dock').count > 25000, true);
  assert.equal(sim.introduced, 1_030_000);
  const w = sim.washInstant(40000, 'Eva');
  assert.equal(w.n, 40000);
  assert.ok(w.parts.length >= 1);
  assert.equal(sim.washed, 40000);
  sim.boostWashers(2, 30);
  const f = sim.foamExplosion(6000, 'Leo');
  assert.ok(f && f.pile.count === 6000);
  assert.ok(sim.washerSpace(f.washer.id) === 0, 'lavadora fuera de servicio con la espuma');
  assert.ok(sim.foamSlow(f.zone.x, f.zone.z) < 1, 'la espuma frena');
  assert.equal(sim.foamSlow(f.zone.x + 50, f.zone.z + 50), 1);
  for (let t = 0; t < 40; t += 0.25) sim.tick(0.25);
  assert.equal(sim.foamZones.length, 0, 'la espuma desaparece');
  assert.ok(sim.washerSpace(f.washer.id) > 0, 'la lavadora vuelve a funcionar');
  sim.spawnRobots(3, 60, 'Fan');
  sim.finishCycles();
  ok(sim, 'regalos');
});

test('robots recogen ropa y la llevan a las lavadoras durante 2 horas simuladas sin perder prendas', () => {
  for (const li of [0, 5, 9]) {
    const sim = new LaundrySim(LEVELS[li]);
    sim.owned.robot = 6; sim.owned.washer = 6;
    sim._applyMods();
    for (let t = 0; t < 7200; t += 0.25) sim.tick(0.25);
    ok(sim, LEVELS[li].name);
    assert.ok(sim.washed > 60000, `${LEVELS[li].name}: lavadas ${sim.washed}`);
    assert.ok(sim.stats.washCycles > 20);
    assert.ok(sim.stats.pilesCleared > 0);
  }
});

test('robots temporales caducan y sueltan lo que llevan', () => {
  const sim = new LaundrySim(LEVELS[1]);
  sim.spawnRobots(4, 20, 'Fan');
  assert.equal(sim.robots.length, 4);
  for (let t = 0; t < 200; t += 0.25) sim.tick(0.25);
  assert.equal(sim.robots.length, 0);
  ok(sim);
});

test('soltar ropa en el suelo crea un montón y recogerlo conserva el total', () => {
  const sim = new LaundrySim(LEVELS[0]);
  const p = biggest(sim);
  sim.pickFromPile(p.id, { t: 'hands' });
  const n = sim.dropToFloor({ t: 'hands' }, 0, 20);
  assert.equal(n, sim.armCap);
  const drop = sim.piles.find((q) => q.role === 'drop');
  assert.ok(drop);
  sim.pickFromPile(drop.id, { t: 'hands' });
  assert.ok(!sim.piles.includes(drop), 'el montoncito vacío desaparece');
  ok(sim);
});

test('guardar y cargar conserva el estado exacto', () => {
  const sim = new LaundrySim(LEVELS[2]);
  sim.addToBelt(4000); sim.addClothes(7000, { newPile: true });
  sim.owned.robot = 2; sim._applyMods();
  for (let t = 0; t < 300; t += 0.25) sim.tick(0.25);
  sim.pickFromPile(biggest(sim).id, { t: 'hands' });
  const json = JSON.parse(JSON.stringify(sim.toJSON()));
  const b = new LaundrySim(LEVELS[2], json);
  assert.equal(b.introduced, sim.introduced);
  assert.equal(b.washed, sim.washed);
  assert.equal(b.pileTotal, sim.pileTotal);
  assert.equal(b.beltCount, sim.beltCount);
  assert.equal(b.hands.count, sim.hands.count);
  ok(b, 'cargado');
  // partidas del diseño anterior (v1) se ignoran sin romper nada
  const c = new LaundrySim(LEVELS[2], { v: 1, pile: 5 });
  assert.equal(c.pending, 1_000_000);
});

test('mejoras: costes crecientes, máximos y nuevas lavadoras', () => {
  const sim = new LaundrySim(LEVELS[0]);
  assert.equal(sim.canBuy('washer'), false);
  sim.coins = 1e7;
  const c1 = sim.upgradeCost('washer');
  assert.ok(sim.buy('washer'));
  assert.ok(sim.upgradeCost('washer') > c1);
  assert.equal(sim.washers.filter((w) => w.active).length, LEVELS[0].startWashers + 1);
  while (sim.canBuy('washer')) sim.buy('washer');
  assert.equal(sim.washers.filter((w) => w.active).length, LEVELS[0].washers.length);
});

test('nivel completado y objetivos', () => {
  const sim = new LaundrySim(LEVELS[0]);
  const events = [];
  sim.on((t) => events.push(t));
  sim.washInstant(1_000_000);
  sim.tick(0.1);
  assert.equal(sim.pending, 0);
  assert.ok(sim.completed);
  assert.ok(events.includes('levelComplete'));
  assert.ok(events.includes('objective'));
  assert.ok(sim.stats.pilesCleared > 10);
  ok(sim);
});

test('layouts: lavadoras y cinta dentro del edificio, sin solapes, montones sin tapar accesos ni el carril del camión', () => {
  for (const l of LEVELS) {
    const [W, D] = l.size;
    const boxes = l.washers.map((w) => footprintAABB('washer', w.x, w.z, w.rot));
    const inside = (b) => b.minX >= -W / 2 - 0.01 && b.maxX <= W / 2 + 0.01 && b.minZ >= -D / 2 - 0.01 && b.maxZ <= D / 2 + 0.01;
    const overlap = (a, b) => a.minX < b.maxX - 0.01 && a.maxX > b.minX + 0.01 && a.minZ < b.maxZ - 0.01 && a.maxZ > b.minZ + 0.01;
    boxes.forEach((b, i) => {
      assert.ok(inside(b), `${l.name}: lavadora ${i} fuera`);
      for (let j = i + 1; j < boxes.length; j++) assert.ok(!overlap(b, boxes[j]), `${l.name}: lavadoras ${i}/${j} solapan`);
      const a = washerAccess(l.washers[i]);
      assert.ok(Math.abs(a.x) < W / 2 - 0.5 && Math.abs(a.z) < D / 2 - 0.5, `${l.name}: acceso ${i} fuera`);
    });
    const bg = beltGeometry(l.belt);
    for (const r of beltRects(bg)) {
      assert.ok(inside(r), `${l.name}: cinta fuera`);
      boxes.forEach((b, i) => assert.ok(!overlap(r, b), `${l.name}: cinta pisa la lavadora ${i}`));
    }
    const sim = new LaundrySim(l);
    for (const p of sim.piles) {
      const r = pileRadius(p);
      if (p.role === 'corner' || p.role === 'wall') {
        // apoyada en la pared: el centro siempre dentro (se dibuja recortada contra el muro)
        assert.ok(Math.abs(p.x) <= W / 2 - r * 0.25 + 0.01 && Math.abs(p.z) <= D / 2 - r * 0.25 + 0.01, `${l.name}: montón de pared fuera`);
        assert.ok(p.H <= l.height - 1.2 + 1e-9, `${l.name}: montaña por encima del techo`);
      } else assert.ok(Math.abs(p.x) + r <= W / 2 + 0.01 && Math.abs(p.z) + r <= D / 2 + 0.01, `${l.name}: montón fuera`);
      for (const w of sim.washers) assert.ok(Math.hypot(p.x - w.access.x, p.z - w.access.z) > r, `${l.name}: montón tapa el acceso de la lavadora ${w.id}`);
      assert.ok(!(Math.abs(p.x - l.dockX) < 6 && p.z - r < -D / 2 + 4.5), `${l.name}: montón en el carril del camión`);
    }
    assert.ok(Math.hypot(l.spawn.x, l.spawn.z) < Math.max(W, D), 'spawn');
  }
});

test('ropa por todo el suelo: 10% del millón regado, lluvia en cualquier sitio y recoger conserva el total', () => {
  for (const lvl of LEVELS) {
    const sim = new LaundrySim(lvl);
    assert.equal(sim.floorTotal, 100_000, `${lvl.name}: suelo`);
    const covered = sim.floor.counts.filter((c) => c > 0).length;
    assert.ok(covered > sim.floor.mask.filter(Boolean).length * 0.5, `${lvl.name}: ropa repartida por el piso`);
    for (let c = 0; c < sim.floor.counts.length; c++) if (!sim.floor.mask[c]) assert.equal(sim.floor.counts[c], 0);
  }
  const sim = new LaundrySim(LEVELS[0]);
  const v0 = sim.floor.version;
  const r = sim.addClothes(50_000, { scatter: true });
  assert.equal(r.n, 50_000);
  assert.ok(r.drops.length > 1);
  assert.equal(r.drops.reduce((s, d) => s + d.n, 0), 50_000);
  assert.equal(sim.floorTotal, 150_000);
  assert.ok(sim.floor.version > v0);
  // la lluvia prefiere el piso que aún se ve
  for (const d of r.drops) assert.ok(sim.floor.mask[d.cell]);
  assert.equal(sim.pileTotal, 1_050_000);
  ok(sim, 'lluvia al suelo');
  // recoger del suelo
  const d = r.drops[0];
  const near = sim.floorNear(d.x, d.z, 1.8);
  assert.ok(near >= d.n);
  const got = sim.pickFromFloor(d.x, d.z, 1.8, { t: 'hands' });
  assert.equal(got, Math.min(sim.armCap, near));
  assert.equal(sim.hands.count, got);
  assert.equal(sim.pileTotal, 1_050_000 - got);
  ok(sim, 'recoger del suelo');
  // tapar el suelo entero: todo cabe y se reparte
  const visibleFloor = () => {
    const cc = { x: 0, z: 0 };
    let free = 0, all = 0;
    for (let c = 0; c < sim.floor.counts.length; c++) {
      if (!sim.floor.mask[c]) continue;
      sim.floorCellCenter(c, cc);
      if (sim.piles.some((p) => p.count > 0 && Math.hypot(p.x - cc.x, p.z - cc.z) < pileRadius(p) * 0.8)) continue;
      all++; if (sim.floor.counts[c] < 450) free++;
    }
    return free / all;
  };
  const before = visibleFloor();
  for (let k = 0; k < 40; k++) sim.addClothes(25_000, { scatter: true });
  const after = visibleFloor();
  assert.ok(after < before * 0.5, `el piso visible debe ir tapándose: ${before.toFixed(2)} → ${after.toFixed(2)}`);
  ok(sim, 'suelo tapado');
  // guardar/cargar conserva el suelo
  const s2 = new LaundrySim(LEVELS[0]);
  s2.load(JSON.parse(JSON.stringify(sim.toJSON())));
  assert.equal(s2.floorTotal, sim.floorTotal);
});

test('avalancha: 20.000 regalos de ropa (suelo + montañas) no congelan la simulación y la contabilidad cuadra', () => {
  const sim = new LaundrySim(LEVELS[9]);
  const t0 = performance.now();
  let added = 0;
  for (let i = 0; i < 20_000; i++) {
    const n = Math.round(10 ** (1 + (i % 47) / 10));
    if (i % 3) sim.addClothes(n, { scatter: true });
    else sim.addClothes(n, { newPile: i % 7 === 0 });
    added += n;
    if (i % 500 === 0) sim.tick(0.1);
  }
  const ms = performance.now() - t0;
  assert.ok(ms < 8000, `demasiado lento: ${ms.toFixed(0)} ms`);
  assert.equal(sim.introduced, 1_000_000 + added);
  ok(sim, 'avalancha');
  assert.ok(sim.piles.length <= 140);
});

test('un montón nuevo nunca se coloca sobre lavadoras, cinta, aparición ni dock (ni con la lavandería llena)', () => {
  for (const li of [1, 3, 8]) {
    const sim = new LaundrySim(LEVELS[li]);
    // llenar la lavandería de montones de regalo
    for (let i = 0; i < 60; i++) sim.addClothes(20000, { newPile: true });
    const hit = (zn, x, z, rad) => { const cx = Math.max(zn.minX, Math.min(x, zn.maxX)), cz = Math.max(zn.minZ, Math.min(z, zn.maxZ)); return Math.hypot(x - cx, z - cz) < rad; };
    for (let k = 0; k < 200; k++) {
      const r = 1 + (k % 6);
      const s = sim.findFreeSpot(r);
      if (!s) continue;
      for (const zn of sim.zones) assert.ok(!hit(zn, s.x, s.z, r + 0.2), `nivel ${li}: hueco (${s.x.toFixed(1)}, ${s.z.toFixed(1)}) r=${r} invade una zona de paso`);
    }
    ok(sim, 'lleno');
  }
});
