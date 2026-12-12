import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS, START_CLOTHES, footprintAABB, storageRacks } from '../src/sim/levels.js';
import { LaundrySim } from '../src/sim/LaundrySim.js';

const ok = (sim, msg = '') => {
  const a = sim.audit();
  assert.ok(a.ok, `Auditoría fallida ${msg}: ${JSON.stringify(a)}`);
};

test('cada uno de los 10 niveles empieza con 1.000.000 de prendas sucias', () => {
  assert.equal(LEVELS.length, 10);
  for (const lvl of LEVELS) {
    const sim = new LaundrySim(lvl);
    assert.equal(lvl.startClothes, START_CLOTHES);
    assert.equal(sim.pending, 1_000_000);
    assert.equal(sim.pile, 1_000_000);
    ok(sim, lvl.name);
  }
});

test('ciclo manual completo: recoger → clasificar → lavar → secar → doblar → almacenar', () => {
  const sim = new LaundrySim(LEVELS[0]);
  const hands = { t: 'hands' };
  // brazada al clasificador
  const got = sim.transfer({ t: 'pile' }, hands);
  assert.equal(got, sim.armCap);
  sim.transfer(hands, { t: 'hopper' });
  ok(sim, 'hopper');
  // clasificar
  for (let i = 0; i < 100 && sim.hopper > 0; i++) sim.sortWork(0.1);
  assert.equal(sim.hopper, 0);
  assert.equal(sim.bins, sim.armCap);
  // carrito: llenar desde el montón y desde las bandejas clasificadas
  const cart = { t: 'cart', i: 0 };
  sim.transfer({ t: 'bins' }, cart);
  assert.equal(sim.carts[0].holder.kind, 'sorted');
  // no se puede mezclar sucia con clasificada en el mismo carrito
  assert.equal(sim.transfer({ t: 'pile' }, cart), 0);
  sim.transfer(cart, { t: 'washer', i: 0 });
  sim.transfer({ t: 'pile' }, cart);
  sim.transfer(cart, { t: 'washer', i: 0 });
  sim.transfer(cart, { t: 'pile' }); // devolver el sobrante
  ok(sim, 'washer loaded');
  const w = sim.washers[0];
  assert.equal(w.state, 'loaded');
  assert.equal(w.load, sim.washerCap);
  // sin detergente no arranca
  assert.equal(sim.startWasher(0), false);
  sim.refillDetergent();
  assert.ok(sim.addDetergent(0));
  sim.tick(0.1); // lavadora llena + detergente → arranque automático
  assert.equal(w.state, 'running');
  for (let t = 0; t < 60; t += 0.2) sim.tick(0.2);
  assert.equal(w.state, 'done');
  assert.equal(sim.stats.washCycles, 1);
  ok(sim, 'washed');
  // lavadora → carrito → secadora
  sim.transfer({ t: 'washer', i: 0 }, cart);
  assert.equal(w.state, 'empty');
  sim.transfer(cart, { t: 'dryer', i: 0 });
  assert.equal(sim.dryers[0].state, 'loaded');
  sim.tick(0.1);
  assert.equal(sim.dryers[0].state, 'running');
  for (let t = 0; t < 60; t += 0.2) sim.tick(0.2);
  assert.equal(sim.dryers[0].state, 'done');
  // secadora → mesa de doblado
  sim.transfer({ t: 'dryer', i: 0 }, cart);
  sim.transfer(cart, { t: 'foldIn', i: 0 });
  const total = sim.folds[0].input;
  for (let i = 0; i < 1000 && sim.folds[0].input > 0; i++) sim.foldWork(0, 0.1);
  assert.equal(sim.folds[0].output, total);
  sim.transfer({ t: 'foldOut', i: 0 }, cart);
  sim.transfer(cart, { t: 'storage' });
  assert.equal(sim.stored, total);
  assert.equal(sim.pending, 1_000_000 - total);
  assert.ok(sim.coins > 0);
  ok(sim, 'stored');
});

test('acciones de regalos mantienen la contabilidad exacta', () => {
  const sim = new LaundrySim(LEVELS[3]);
  sim.addClothes(25000, { truck: true, type: 'boxers' });
  assert.equal(sim.pending, 1_025_000);
  assert.equal(sim.stats.trucks, 1);
  ok(sim);
  assert.equal(sim.washInstant(500), 500);
  assert.equal(sim.pending, 1_024_500);
  ok(sim);
  const started = sim.activateWashers();
  assert.equal(started, LEVELS[3].startMachines.washers);
  ok(sim);
  sim.boostDryers(3, 60);
  sim.spawnRobots(3, 120, 'fan_1');
  for (let t = 0; t < 200; t += 0.1) { sim.tick(0.1); if ((t * 10) % 50 < 1) ok(sim, 't=' + t); }
  sim.autoFold(5000, 10);
  ok(sim);
  sim.completeTasks();
  ok(sim);
  assert.ok(sim.stored > 500);
});

test('robots trabajan 2 horas simuladas sin perder ni duplicar prendas', () => {
  for (const idx of [0, 4, 9]) {
    const sim = new LaundrySim(LEVELS[idx]);
    sim.coins = 1e9;
    for (let i = 0; i < 4; i++) sim.buy('robot');
    sim.buy('autoDetergent');
    assert.equal(sim.robots.length, 4);
    let steps = 0;
    for (let t = 0; t < 7200; t += 0.1) {
      sim.tick(0.1);
      if (++steps % 3000 === 0) ok(sim, `nivel ${idx} t=${t.toFixed(0)}`);
    }
    ok(sim, 'final');
    assert.ok(sim.stored > 100000, `nivel ${idx}: robots productivos (almacenadas=${sim.stored})`);
  }
});

test('robots temporales caducan y no se llevan ropa', () => {
  const sim = new LaundrySim(LEVELS[1]);
  sim.spawnRobots(5, 20, 'visitante');
  for (let t = 0; t < 400; t += 0.1) sim.tick(0.1);
  assert.equal(sim.robots.filter((r) => r.temp).length, 0);
  ok(sim);
});

test('suelo: soltar y recoger ropa conserva el total', () => {
  const sim = new LaundrySim(LEVELS[2]);
  sim.transfer({ t: 'pile' }, { t: 'hands' });
  sim.dropToFloor({ t: 'hands' }, 0, 10);
  assert.equal(sim.floor.length, 1);
  ok(sim);
  sim.pickFromFloor(sim.floor[0].id, { t: 'hands' });
  assert.equal(sim.floor.length, 0);
  // soltar ropa sucia junto al montón la devuelve al montón
  const p = LEVELS[2].pile;
  sim.dropToFloor({ t: 'hands' }, p.x + 1, p.z);
  assert.equal(sim.pile, 1_000_000);
  ok(sim);
});

test('guardar y cargar conserva el estado exacto', () => {
  const sim = new LaundrySim(LEVELS[5]);
  sim.coins = 1e6;
  sim.buy('robot'); sim.buy('washer'); sim.buy('capacity');
  sim.addClothes(12345);
  sim.spawnRobots(2, 100, 'x');
  for (let t = 0; t < 300; t += 0.1) sim.tick(0.1);
  const json = JSON.parse(JSON.stringify(sim.toJSON()));
  const sim2 = new LaundrySim(LEVELS[5], json);
  ok(sim2, 'cargado');
  assert.equal(sim2.pending, sim.pending);
  assert.equal(sim2.stored, sim.stored);
  assert.equal(sim2.robots.length, sim.robots.length);
  assert.equal(sim2.washers.filter((w) => w.active).length, sim.washers.filter((w) => w.active).length);
  for (let t = 0; t < 300; t += 0.1) sim2.tick(0.1);
  ok(sim2, 'tras seguir jugando');
});

test('mejoras: costes, máximos y nuevas máquinas', () => {
  const sim = new LaundrySim(LEVELS[0]);
  assert.equal(sim.buy('washer'), false);
  sim.coins = 1e9;
  const maxW = LEVELS[0].washers.length - LEVELS[0].startMachines.washers;
  for (let i = 0; i < 20; i++) sim.buy('washer');
  assert.equal(sim.owned.washer, maxW);
  assert.equal(sim.washers.filter((w) => w.active).length, LEVELS[0].washers.length);
  const cap = sim.washerCap;
  sim.buy('capacity');
  assert.ok(sim.washerCap > cap);
});

test('nivel completado y objetivos', () => {
  const sim = new LaundrySim(LEVELS[0]);
  const events = [];
  sim.on((t, d) => events.push(t));
  sim.washInstant(sim.pending);
  sim.tick(0.1);
  assert.equal(sim.pending, 0);
  assert.ok(sim.completed);
  assert.ok(events.includes('levelComplete'));
  assert.ok(sim.objectives.find((o) => o.type === 'clear').done);
  assert.ok(sim.nextUnlocked);
  ok(sim);
});

test('layouts: estaciones dentro del edificio, sin solapes y con el carril del camión libre', () => {
  for (const lvl of LEVELS) {
    const [Wd, Dd] = lvl.size;
    const boxes = [];
    const add = (kind, p, name) => boxes.push({ name, ...footprintAABB(kind, p.x, p.z, p.rot, 0.3) });
    lvl.washers.forEach((p, i) => add('washer', p, 'lavadora' + i));
    lvl.dryers.forEach((p, i) => add('dryer', p, 'secadora' + i));
    lvl.folds.forEach((p, i) => add('fold', p, 'mesa' + i));
    add('sorting', lvl.sorting, 'clasificadora');
    storageRacks(lvl.storage).forEach((p, i) => add('rack', p, 'estante' + i));
    lvl.detergent.forEach((p, i) => add('detergent', p, 'detergente' + i));
    // pila + carril del camión (desde la puerta hasta la pila)
    const pr = lvl.pile.r;
    boxes.push({ name: 'montón', minX: lvl.pile.x - pr, maxX: lvl.pile.x + pr, minZ: lvl.pile.z - pr, maxZ: lvl.pile.z + pr });
    boxes.push({ name: 'carril-camión', minX: lvl.dockX - 3.5, maxX: lvl.dockX + 3.5, minZ: -Dd / 2, maxZ: lvl.pile.z });
    for (const b of boxes) {
      assert.ok(b.minX >= -Wd / 2 - 0.01 && b.maxX <= Wd / 2 + 0.01 && b.minZ >= -Dd / 2 - 0.01 && b.maxZ <= Dd / 2 + 0.01,
        `${lvl.name}: ${b.name} fuera del edificio ${JSON.stringify(b)}`);
    }
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j];
        if (a.name === 'montón' && b.name === 'carril-camión') continue;
        if (b.name === 'montón' && a.name === 'carril-camión') continue;
        const overlap = a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
        assert.ok(!overlap, `${lvl.name}: ${a.name} se solapa con ${b.name}`);
      }
    }
    // spawn y carritos libres
    for (const p of [lvl.spawn, ...lvl.carts, lvl.robotDock]) {
      for (const b of boxes) {
        const inside = p.x > b.minX && p.x < b.maxX && p.z > b.minZ && p.z < b.maxZ;
        assert.ok(!inside, `${lvl.name}: punto ${JSON.stringify(p)} dentro de ${b.name}`);
      }
    }
  }
});
