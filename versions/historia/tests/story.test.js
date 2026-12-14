// Pruebas del MODO HISTORIA: cuotas, entregas, averías, encargos urgentes,
// carga que pesa, mejoras permanentes y guardado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeStoryLevel } from '../src/sim/levels.js';
import { LaundrySim } from '../src/sim/LaundrySim.js';
import { CHAPTERS, DIFFICULTY, STORY_GOAL, CAST, storyText, quotaBefore } from '../src/story/chapters.js';
import { UPGRADES, UPGRADE_INDEX, upgradeCost } from '../src/sim/upgrades.js';
import { Profile } from '../src/core/Profile.js';

const N = DIFFICULTY.normal;
const ok = (sim, msg = '') => { const a = sim.audit(); assert.ok(a.ok, `Auditoría fallida ${msg}: ${JSON.stringify(a)}`); };
const memStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };

test('10 capítulos cuyas cuotas suman exactamente 1.000.000', () => {
  assert.equal(CHAPTERS.length, 10);
  assert.equal(CHAPTERS.reduce((a, c) => a + c.quota, 0), STORY_GOAL);
  assert.deepEqual(CHAPTERS.map((c) => c.level), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  for (let i = 1; i < CHAPTERS.length; i++) assert.ok(CHAPTERS[i].quota > CHAPTERS[i - 1].quota, 'las cuotas crecen');
  assert.equal(quotaBefore(9) + CHAPTERS[9].quota, STORY_GOAL);
});

test('diálogos: todos los personajes existen y los textos se rellenan', () => {
  for (const [i, c] of CHAPTERS.entries()) {
    assert.ok(c.intro.length >= 2 && c.outro.length >= 2, `capítulo ${i + 1}: diálogos`);
    for (const l of [...c.intro, ...c.outro]) {
      assert.ok(CAST[l.who], `personaje desconocido: ${l.who}`);
      const t = storyText(l.text, i);
      assert.ok(!/\{\w+\}/.test(t), `marcador sin rellenar: ${t}`);
    }
    assert.ok(!/\{\w+\}/.test(storyText(c.goalText, i)));
  }
  assert.match(storyText('{cuota}', 0), /^8\.000$/);
});

test('cada capítulo se genera con su parte inicial exacta y el resto por llegar', () => {
  for (let ch = 0; ch < CHAPTERS.length; ch++) {
    for (const D of Object.values(DIFFICULTY)) {
      const L = makeStoryLevel(ch, CHAPTERS, D);
      const sim = new LaundrySim(L);
      const C = CHAPTERS[ch];
      assert.equal(sim.introduced, L.startClothes);
      assert.equal(sim.pileTotal, L.startClothes, `${L.name}: todo en montones y suelo`);
      assert.equal(sim.story.arriveLeft + L.startClothes, C.quota);
      assert.equal(sim.storyLeft, C.quota);
      assert.ok(L.piles.every((p) => p.count >= 0));
      // la ropa del suelo forma manchas con sustancia (no una prenda por baldosa)
      const cells = sim.floor.counts.filter((n) => n > 0);
      assert.ok(cells.every((n) => n >= 10), `${L.name}: celdas con muy poca ropa (${Math.min(...cells)})`);
      ok(sim, L.name);
    }
  }
});

test('las entregas traen toda la cuota y el capítulo termina al lavarla (una sola vez)', () => {
  for (const ch of [0, 3, 9]) {
    const sim = new LaundrySim(makeStoryLevel(ch, CHAPTERS, N));
    const C = CHAPTERS[ch];
    let completes = 0, deliveries = 0, trucks = 0, belts = 0;
    sim.on((t, d) => {
      if (t === 'levelComplete') completes++;
      if (t === 'storyDelivery') { deliveries++; if (d.kind === 'truck') trucks++; else belts++; }
    });
    for (let t = 0; t < 4 * 3600 && !sim.completed; t += 0.5) {
      sim.tick(0.5);
      if (Math.floor(t) % 20 === 0) sim.washInstant(Math.ceil(C.quota / 40));
      if (Math.floor(t * 2) % 97 === 0) ok(sim, `capítulo ${ch + 1} t=${t}`);
    }
    assert.ok(sim.completed, `capítulo ${ch + 1} sin terminar: faltan ${sim.storyLeft}`);
    assert.equal(completes, 1);
    assert.equal(sim.washed, C.quota);
    assert.equal(sim.introduced, C.quota);
    assert.equal(sim.story.arriveLeft, 0);
    assert.ok(deliveries >= 2 && trucks >= 1 && belts >= 1, `entregas ${deliveries} (camión ${trucks}, cinta ${belts})`);
    ok(sim, 'final');
    // seguir corriendo no vuelve a completar ni añade ropa
    for (let t = 0; t < 600; t += 1) sim.tick(1);
    assert.equal(completes, 1);
    assert.equal(sim.introduced, C.quota);
  }
});

test('averías: una lavadora rota no acepta ropa hasta repararla; el robot mecánico también repara', () => {
  const L = makeStoryLevel(4, CHAPTERS, N);
  L.stats.breakChance = 1; // siempre se rompe al terminar el ciclo
  const sim = new LaundrySim(L);
  const ev = [];
  sim.on((t, d) => ev.push([t, d]));
  const p = sim.piles.find((q) => q.count > 500);
  sim.pickFromPile(p.id, { t: 'hands' });
  const n = sim.hands.count;
  assert.equal(sim.depositToWasher(0, { t: 'hands' }), n);
  for (let t = 0; t < 60 && !sim.washers[0].broken; t += 0.25) sim.tick(0.25);
  const w = sim.washers[0];
  assert.ok(w.broken, 'la lavadora se averió');
  assert.ok(ev.some(([t]) => t === 'washerBroken'));
  assert.equal(sim.washerSpace(0), 0);
  sim.pickFromPile(p.id, { t: 'hands' });
  assert.equal(sim.depositToWasher(0, { t: 'hands' }), 0, 'no admite ropa averiada');
  // reparar: hace falta mantener el tiempo de reparación
  const rt = sim.repairTime;
  let prog = 0;
  for (let t = 0; t < rt - 0.3; t += 0.1) prog = sim.repairWasher(0, 0.1);
  assert.ok(w.broken && prog > 0.8 && prog < 1);
  for (let t = 0; t < 1; t += 0.1) sim.repairWasher(0, 0.1);
  assert.ok(!w.broken);
  assert.equal(sim.stats.repairs, 1);
  assert.ok(sim.depositToWasher(0, { t: 'hands' }) > 0);
  // la Caja de herramientas acelera la reparación
  sim.coins = 1e9;
  const before = sim.repairTime;
  assert.ok(sim.buy('tools'));
  assert.ok(sim.repairTime < before);
  // robot mecánico (desde el capítulo 5): repara solo
  assert.ok(sim.buy('mechanic'));
  for (let t = 0; t < 60 && !w.broken; t += 0.25) sim.tick(0.25);
  assert.ok(w.broken);
  for (let t = 0; t < 60 && w.broken; t += 0.25) sim.tick(0.25);
  assert.ok(!w.broken, 'el mecánico la reparó');
  assert.ok(ev.some(([t, d]) => t === 'washerRepaired' && d.by === 'mechanic'));
  ok(sim, 'averías');
});

test('los robots no usan lavadoras averiadas', () => {
  const sim = new LaundrySim(makeStoryLevel(5, CHAPTERS, N));
  for (const w of sim.washers) if (w.active) { w.broken = true; }
  sim.coins = 1e9; sim.buy('robot');
  assert.ok(sim.robots.length >= 1);
  for (let t = 0; t < 120; t += 0.25) sim.tick(0.25);
  assert.equal(sim.stats.robotWashed, 0);
  ok(sim, 'robots');
});

test('encargos urgentes: se cumplen (pagan) o caducan', () => {
  const sim = new LaundrySim(makeStoryLevel(2, CHAPTERS, N));
  const ev = [];
  sim.on((t, d) => ev.push([t, d]));
  for (let t = 0; t < 400 && !sim.story.rush; t += 0.5) sim.tick(0.5);
  const r = sim.story.rush;
  assert.ok(r, 'empieza un encargo');
  assert.ok(r.target >= 150 && r.reward > 0);
  const coins = sim.coins;
  sim.washInstant(r.target);
  sim.tick(0.5);
  assert.ok(ev.some(([t]) => t === 'rushDone'));
  assert.ok(sim.coins >= coins + Math.round(r.reward));
  assert.equal(sim.story.rush, null);
  // el siguiente caduca si no se lava nada
  for (let t = 0; t < 600 && !ev.some(([k]) => k === 'rushFailed'); t += 0.5) sim.tick(0.5);
  assert.ok(ev.some(([t]) => t === 'rushFailed'));
  assert.equal(sim.stats.rushFailed, 1);
  ok(sim, 'encargos');
});

test('la carga pesa: más lento cuanto más llevas; la Faja lumbar lo alivia; la dificultad lo cambia', () => {
  const mk = (D) => new LaundrySim(makeStoryLevel(5, CHAPTERS, D));
  const sim = mk(N);
  assert.equal(sim.carrySlow(), 1);
  const p = sim.piles.find((q) => q.count > 1000);
  sim.pickFromPile(p.id, { t: 'hands' }, Math.floor(sim.armCap / 2));
  const half = sim.carrySlow();
  sim.pickFromPile(p.id, { t: 'hands' });
  const full = sim.carrySlow();
  assert.ok(full < half && half < 1, `${half} ${full}`);
  assert.ok(full >= 0.4);
  sim.coins = 1e9; sim.buy('back');
  assert.ok(sim.carrySlow() > full);
  const easy = mk(DIFFICULTY.facil), hard = mk(DIFFICULTY.dificil);
  for (const s of [easy, hard]) { const q = s.piles.find((x) => x.count > 1000); s.pickFromPile(q.id, { t: 'hands' }); }
  assert.ok(easy.carrySlow() > full && hard.carrySlow() < full);
});

test('mejoras: precio global, bloqueos por capítulo y transporte según el capítulo', () => {
  assert.ok(UPGRADES.length >= 19);
  const s0 = new LaundrySim(makeStoryLevel(0, CHAPTERS, N));
  s0.coins = 1e9;
  assert.ok(s0.upgradeLocked('robot'));
  assert.equal(s0.buy('robot'), false);
  assert.equal(s0.upgradeMax('transport'), 1);
  assert.ok(s0.buy('transport'));
  assert.equal(s0.buy('transport'), false, 'el carrito industrial llega en el capítulo 3');
  assert.equal(s0.upgradeCost('armCap'), upgradeCost(UPGRADE_INDEX.armCap, 0));
  const s9 = new LaundrySim(makeStoryLevel(9, CHAPTERS, N));
  assert.ok(!UPGRADES.some((u) => s9.upgradeLocked(u.id)), 'en el último capítulo todo está disponible');
  assert.equal(s9.upgradeMax('transport'), 4);
});

test('las mejoras y monedas pasan al capítulo siguiente', () => {
  const a = new LaundrySim(makeStoryLevel(3, CHAPTERS, N));
  a.coins = 50000;
  for (const id of ['armCap', 'washer', 'robot', 'transport', 'capacity']) assert.ok(a.buy(id), id);
  const b = new LaundrySim(makeStoryLevel(4, CHAPTERS, N));
  b.owned = { ...a.owned }; b.coins = a.coins; b._applyMods();
  assert.equal(b.armCap, Math.floor(b.S.armCap * a.mods.armMul));
  assert.equal(b.carrier.tier, a.carrier.tier);
  assert.equal(b.robots.length, a.robots.length);
  assert.equal(b.washers.filter((w) => w.active).length, b.level.startWashers + 1);
  ok(b, 'capítulo siguiente');
});

test('guardar y cargar a mitad de capítulo conserva cuota, averías, encargo y entregas', () => {
  const L = makeStoryLevel(6, CHAPTERS, N);
  const sim = new LaundrySim(L);
  sim.coins = 1e6; sim.buy('robot'); sim.buy('robot');
  for (let t = 0; t < 300; t += 0.5) sim.tick(0.5);
  sim.washers[1].broken = true; sim.washers[1].repair = 2;
  const json = JSON.parse(JSON.stringify(sim.toJSON()));
  const s2 = new LaundrySim(makeStoryLevel(6, CHAPTERS, N), json);
  assert.equal(s2.storyLeft, sim.storyLeft);
  assert.equal(s2.story.arriveLeft, sim.story.arriveLeft);
  assert.equal(s2.story.deliveries, sim.story.deliveries);
  assert.equal(!!s2.story.rush, !!sim.story.rush);
  assert.ok(s2.washers[1].broken);
  assert.equal(s2.washers[1].repair, 2);
  assert.equal(s2.washed, sim.washed);
  ok(s2, 'cargado');
});

test('perfil de la historia: clave propia, nueva historia y guardado', () => {
  const store = memStore();
  const p = new Profile(store);
  assert.equal(p.story.started, false);
  p.newStory('dificil');
  assert.equal(p.story.difficulty, 'dificil');
  p.story.chapter = 3; p.story.before = 123000; p.story.coins = 999; p.story.owned = { armCap: 2 };
  p.save();
  const q = new Profile(store);
  assert.equal(q.story.chapter, 3);
  assert.equal(q.story.before, 123000);
  assert.deepEqual(q.story.owned, { armCap: 2 });
  assert.ok(store.getItem('megalavanderia3d-historia:profile:v1'));
  assert.equal(store.getItem('megalavanderia3d:profile:v1'), null, 'no toca el perfil de la versión original');
});
