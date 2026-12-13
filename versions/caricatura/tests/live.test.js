import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EventRouter, DedupCache } from '../src/live/EventRouter.js';
import { StreakTracker, fromConnector, sanitizeEvent, cleanText } from '../src/live/normalize.js';
import { LaundrySim } from '../src/sim/LaundrySim.js';
import { LEVELS } from '../src/sim/levels.js';
import { Rankings } from '../src/live/Rankings.js';

const config = JSON.parse(readFileSync(new URL('../public/config/gifts.json', import.meta.url)));
const gift = (id, name, count = 1, diamonds = 1, user = 'fan') => ({
  id, type: 'gift', user: { uniqueId: user, nickname: user.toUpperCase() }, gift: { id: name, name, diamonds }, count,
});

test('el mismo evento nunca se procesa dos veces', () => {
  const actions = [];
  const r = new EventRouter(config, { onAction: (a) => actions.push(a) });
  r.ingest(gift('a1', 'Rose'));
  r.ingest(gift('a1', 'Rose'));
  r.ingest(gift('a1', 'Rose'));
  assert.equal(actions.length, 1);
  assert.equal(r.stats.duplicates, 2);
  assert.equal(actions[0].type, 'wash');
  assert.equal(actions[0].amount, 500);
  assert.equal(actions[0].user.uniqueId, 'fan');
});

test('la cantidad de regalos multiplica la acción', () => {
  const actions = [];
  const r = new EventRouter(config, { onAction: (a) => actions.push(a) });
  r.ingest(gift('b1', 'Rose', 7));
  assert.equal(actions[0].amount, 3500);
  r.ingest(gift('b2', 'Corgi', 2, 299));
  assert.equal(actions[1].type, 'truck_underwear');
  assert.equal(actions[1].amount, 50000);
});

test('regalos desconocidos usan la acción por defecto según diamantes', () => {
  const actions = [];
  const r = new EventRouter(config, { onAction: (a) => actions.push(a) });
  r.ingest(gift('c1', 'Regalo Raro', 1, 10));
  assert.equal(actions[0].type, 'wash');
  assert.equal(actions[0].amount, 10 * config.default_gift.amountPerDiamond);
});

test('likes se acumulan hasta el umbral', () => {
  const actions = [];
  const r = new EventRouter(config, { onAction: (a) => actions.push(a) });
  const every = config.likes.every;
  for (let i = 0; i < every - 1; i++) r.ingest({ id: 'l' + i, type: 'like', user: { uniqueId: 'x' }, count: 1 });
  assert.equal(actions.length, 0);
  r.ingest({ id: 'lz', type: 'like', user: { uniqueId: 'x' }, count: every * 2 + 1 });
  assert.equal(actions.length, 1);
  assert.equal(actions[0].amount, config.likes.amount * 3); // (every-1) + (2*every+1) = 3*every
});

test('rachas (combos) de TikTok: sólo cuenta el incremento', () => {
  const st = new StreakTracker();
  const base = { user: { userId: '1', uniqueId: 'combo' }, giftId: 5655, gift: { name: 'Rose', diamondCount: 1, type: 1 }, groupId: 'g1' };
  const mk = (rc, end, id) => fromConnector('gift', { ...base, repeatCount: rc, repeatEnd: end, common: { msgId: id } }, st);
  const total = [mk(1, 0, 'm1'), mk(2, 0, 'm2'), mk(5, 0, 'm3'), mk(5, 1, 'm4')].flat().reduce((s, e) => s + e.count, 0);
  assert.equal(total, 5);
  // regalo no-combo: cuenta tal cual
  const nc = fromConnector('gift', { ...base, gift: { name: 'Lion', diamondCount: 29999, type: 2 }, repeatCount: 1, repeatEnd: 1, common: { msgId: 'm5' } }, st);
  assert.equal(nc[0].count, 1);
  assert.equal(nc[0].gift.name, 'Lion');
});

test('saneado de texto: sin etiquetas ni caracteres de control', () => {
  assert.equal(cleanText('<b>hola</b>\u0000‮'), 'bhola/b');
  const e = sanitizeEvent({ type: 'gift', id: 'x', user: { uniqueId: 'a'.repeat(100) }, gift: { name: 'Rose' }, count: 1e9 });
  assert.ok(e.user.uniqueId.length <= 32);
  assert.equal(e.count, 100000);
  assert.equal(sanitizeEvent({ type: 'hack' }), null);
  assert.equal(sanitizeEvent(null), null);
});

test('DedupCache acotada para sesiones largas', () => {
  const d = new DedupCache(1000);
  for (let i = 0; i < 50000; i++) d.add('id' + i);
  assert.equal(d.size, 1000);
  assert.ok(d.has('id49999'));
  assert.ok(!d.has('id0'));
});

test('estrés: 20.000 eventos sobre la simulación con contador exacto', () => {
  const sim = new LaundrySim(LEVELS[0]);
  let expectedAdded = 0;
  let washRequested = 0;
  const r = new EventRouter(config, {
    onAction: (a) => {
      switch (a.type) {
        case 'wash': washRequested += a.amount; sim.washInstant(a.amount); break;
        case 'add_clothes': case 'truck_underwear': expectedAdded += a.amount; sim.addClothes(a.amount, { truck: a.type === 'truck_underwear' }); break;
        case 'conveyor_drop': expectedAdded += a.amount; sim.addToBelt(a.amount); break;
        case 'foam_explosion': expectedAdded += a.amount; sim.foamExplosion(a.amount, a.user.nickname); break;
        case 'activate_washers': sim.finishCycles(); break;
        case 'boost_washers': sim.boostWashers(a.multiplier, a.seconds); break;
        case 'spawn_robot': sim.spawnRobots(a.count, a.seconds, a.user.nickname); break;
        default: break;
      }
    },
  });
  const names = config.gifts.map((g) => g.match[0]);
  let seed = 42;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const t0 = performance.now();
  for (let i = 0; i < 20000; i++) {
    const kind = rnd();
    const id = 'e' + Math.floor(i * 0.9); // ~10% duplicados deliberados
    if (kind < 0.7) r.ingest(gift(id, names[Math.floor(rnd() * names.length)], 1 + Math.floor(rnd() * 3), 1, 'u' + (i % 300)));
    else if (kind < 0.9) r.ingest({ id, type: 'like', user: { uniqueId: 'l' + (i % 50) }, count: 15 });
    else r.ingest({ id, type: rnd() < 0.5 ? 'follow' : 'share', user: { uniqueId: 'f' + i } });
    if (i % 20 === 0) sim.tick(0.1);
  }
  const ms = performance.now() - t0;
  const a = sim.audit();
  assert.ok(a.ok, JSON.stringify(a));
  assert.equal(sim.introduced, 1_000_000 + expectedAdded);
  assert.ok(r.stats.duplicates > 1000);
  assert.ok(ms < 8000, `demasiado lento: ${ms}ms`);
  assert.ok(r.top(5).length === 5);
});

test('eventos desactivados en el panel no generan acciones; configs antiguas se traducen', () => {
  const actions = [];
  const cfg = JSON.parse(JSON.stringify(config));
  cfg.events.truck_underwear = false;
  cfg.gifts.push({ match: ['Viejo'], action: 'boost_dryers', multiplier: 2, seconds: 10 });
  const r = new EventRouter(cfg, { onAction: (a) => actions.push(a) });
  r.ingest(gift('x1', 'Corgi'));
  assert.equal(actions.length, 0);
  r.ingest(gift('x2', 'Viejo'));
  assert.equal(actions[0].type, 'boost_washers');
});

test('clasificaciones: posiciones, subidas y nuevo líder', () => {
  const rk = new Rankings();
  const u = (id) => ({ uniqueId: id, nickname: id.toUpperCase() });
  let r = rk.credit('sent', u('ana'), 5000);
  assert.equal(r.after, 1); assert.ok(r.newLeader);
  rk.credit('sent', u('ben'), 3000);
  r = rk.credit('sent', u('ben'), 4000);
  assert.equal(r.before, 2); assert.equal(r.after, 1); assert.ok(r.climbed); assert.ok(r.newLeader);
  assert.deepEqual(rk.top('sent', 2).map((e) => e.uniqueId), ['ben', 'ana']);
  rk.credit('helped', u('ana'), 10);
  assert.equal(rk.top('helped', 5).length, 1);
  const copy = new Rankings(JSON.parse(JSON.stringify(rk.toJSON())));
  assert.equal(copy.top('sent', 1)[0].total, 7000);
  for (let i = 0; i < 6000; i++) rk.credit('sent', u('x' + i), 1);
  assert.ok(rk.boards.sent.size <= 5000);
  assert.equal(rk.top('sent', 1)[0].uniqueId, 'ben');
});
