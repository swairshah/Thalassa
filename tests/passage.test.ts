import { expect, test } from 'vitest';
import { Runtime } from '../src/doctrine/runtime';
import { startMission } from '../src/sim/missions';
import { passage, windFactor } from '../src/sim/passage';
import type { World } from '../src/sim/world';
import { dist } from '../src/sim/types';

const game = () => startMission(passage, new Runtime());
function run(w: World, seconds: number) {
  for (let i = 0; i < seconds * 20 && !w.over; i++) w.step();
}

test('Workshop speed also shortens the Salt Passage convoy estimate', () => {
  const w = game(), route = w.passage!, s = route.available[0];
  const initial = route.speed(s,0), eta = route.preview([s],'north').seconds;
  w.harbours[0].workshop = 1;
  expect(w.craft(1,'speed')).toBe(true);
  expect(route.speed(s,0)).toBeCloseTo(initial*1.06);
  expect(route.preview([s],'north').seconds).toBeLessThan(eta);
});

test('Paros spends only landed goods; fitted hulls wait for a clear launch', () => {
  const w = game(), home = w.harbours[0], r = w.realms[1];
  w.step();
  expect(w.canBuild(1, home, 'scout')).toMatch(/Workshop/);
  expect(w.upgrade(1, home, 'workshop')).toBe(true);
  run(w, 24);
  expect(w.build(1, home, 'scout')).toBe(true);
  expect([r.amber, r.fish]).toEqual([420, 200]);
  w.cancelBuild(home, 0);
  expect([r.amber, r.fish]).toEqual([1100, 600]);
  const boats = w.fleet(1).filter(s => s.role === 'boat');
  boats.forEach((s, i) => {
    expect(w.known(1, w.shoals[i])).toBe(true);
    w.order([s.id], () => ({ k: 'fish', shoal: w.shoals[i].id }));
  });
  run(w, 15);
  expect([r.amber, r.fish]).toEqual([1100, 600]);
  run(w, 225);
  expect(r.amber).toBeGreaterThanOrEqual(1900);
  expect(r.fish).toBeGreaterThanOrEqual(1400);
});

test('northern shoals require a deliberate split before anyone moves', () => {
  const w = game(), p = w.passage!, escorts = w.fleet(1).filter(s => s.cls.weapons.length);
  p.assign(escorts, p.available);
  const group = p.group(p.available);
  expect(p.preview(group, 'north').blocked.map(s => s.role)).toEqual(['ram']);
  expect(p.dispatch(p.available, 'north')).toBe(false);
  expect(p.available.every(s => !s.orders.length)).toBe(true);
  expect(p.dispatch(p.available, 'north', true)).toBe(true);
  run(w, 600);
  expect(w.over?.won, p.report).toBe(true);
  expect(p.delivered.size).toBe(2);
  expect(escorts.find(s => s.role === 'ram')?.orders[0]?.k).toBe('hold');
});

test('southern crossing with escorts can reach Naxos', () => {
  const w = game(), p = w.passage!;
  p.assign(w.fleet(1), p.available);
  expect(p.dispatch(p.available, 'south')).toBe(true);
  run(w, 600);
  expect(w.over?.won, p.report).toBe(true);
});

test('destroying both mounts leaves a standing, harmless fort', () => {
  const w = game(), p = w.passage!;
  const s = w.spawn('siege', 1, { x: p.fort.x, z: p.fort.z - 124 });
  s.orders = [{ k: 'bombard', harbour: p.fort.id }];
  run(w, 25);
  expect(p.armed).toBe(false);
  expect(p.fort.hp).toBeGreaterThan(0);
  expect(p.fort.faction).toBe(2);
});

test('an intact grain ship is recoverable until it reaches the enemy anchorage', () => {
  const w = game(), p = w.passage!, [a, b] = p.available;
  w.order([a.id], () => ({ k: 'fish', shoal: w.shoals[0].id }));
  expect(a.orders.length).toBe(0);
  w.damage(b, 1200, 0, 0);
  a.faction = 3; run(w, 2);
  expect([p.taken, p.lost, w.over]).toEqual([1, 1, null]);
  a.faction = 1; a.orders = []; run(w, 1);
  expect(p.taken).toBe(0);
  a.faction = 3; Object.assign(a, w.harbours[1].dock); run(w, 1);
  expect(w.over?.won).toBe(false);
});

test('archery changes real boarding odds; grapples protect a prize', () => {
  const w = game(), a = w.fleet(1).find(s => s.role === 'boarder')!, b = w.fleet(3)[0];
  expect(w.boardOdds(a, b)).toBe(.5);
  b.crew /= 2;
  expect(w.boardOdds(a, b)).toBe(1);
  Object.assign(b, { x: a.x + 7, z: a.z, h: a.h, firePolicy: 'silent' });
  a.orders = [{ k: 'board', target: b.id }];
  run(w, 8);
  expect(b.faction).toBe(1);
  expect(b.orders).toEqual([{ k: 'hold' }]);
  expect(dist(a, b)).toBeLessThan(30);
  expect(windFactor(0, .6)).toBeCloseTo(.84);
  expect(windFactor(Math.PI, .6)).toBeCloseTo(.36);
});
