import { expect, test } from 'vitest';
import { Runtime } from '../src/doctrine/runtime';
import { MISSIONS, startMission } from '../src/sim/missions';
import { found } from './settle';
import { slipway } from '../src/sim/berths';
import { CLASSES } from '../src/sim/defs';
import type { World } from '../src/sim/world';

const start = () => { const w = startMission(MISSIONS.find((m) => m.id === 'cyclades')!, new Runtime(), 7); found(w); w.step(); return w; };
const touching = (w: World) => w.ships.filter((s) => s.alive && s.role !== 'monster' && [0.42, 0, -0.42].some((u) => { const o = w.map.inside(s.x + Math.sin(s.h) * s.cls.length * u, s.z + Math.cos(s.h) * s.cls.length * u, 0); return o && Math.hypot(o.x, o.z) > 0.3; }));

test.each(['boat','ram'] as const)('%s launches at the exact construction site even if the slip is occupied', role => {
  const w = startMission(MISSIONS.find(m => m.id === 'salamis')!, new Runtime(), 7);
  w.brain = null;
  const h = w.harbours[0];
  w.step();
  const way = slipway(h, role, CLASSES[role].length);
  const blocker = w.spawn('ram', 1, way);
  expect(w.build(1,h,role)).toBe(true);
  w.step();
  const job = h.queue[0], site = job.site!;
  expect(site.berth).toBeDefined();
  expect(w.map.deep(site)).toBe(true);
  blocker.x += 120;
  job.t = .01;
  w.step();
  expect(h.queue).toHaveLength(0);
  const ship = w.fleet(1).at(-1)!;
  expect(ship).toMatchObject({role, x:site.x, px:site.x, z:site.z, pz:site.z, h:site.r, ph:site.r, speed:0});
});

test.each(['dock','build'])('Trireme and Siege Ship reservations leave room at Salamis (%s first)', first => {
  const w = startMission(MISSIONS.find(m => m.id === 'salamis')!,new Runtime(),7);
  w.brain = null;
  const h = w.harbours[0];
  w.craft(1,'siegecraft');
  w.step();
  const outer = w.berths(h).filter(b => !b.small).sort((a,b) => b.x-a.x)[0];
  const ship = w.spawn('ram',1,{x:outer.from.x,z:outer.from.z-45});
  ship.helm = {by:'test',v:{k:'dock',harbour:h.id}};
  if (first === 'dock') w['claim'](ship,h);
  expect(w.build(1,h,'siege')).toBe(true);
  w.step();
  const job = h.queue[0], site = job.site!;
  if (!ship.berth) w['claim'](ship,h);
  const b = ship.berth!.b;
  ship.berth!.stage = 2;
  ship.x = b.x; ship.z = b.z; ship.h = b.r;
  job.t = .01;
  w.step();
  expect(h.queue).toHaveLength(0);
  expect(w.fleet(1).at(-1)).toMatchObject({role:'siege',x:site.x,z:site.z});
});

test.each([false,true])('a moored hull overlapping a distinct berth leaves other berths usable (already assigned: %s)', assigned => {
  const w = start(), h = w.harbours.at(-1)!;
  const b = w.berths(h).find(b => !b.small)!;
  const adjacent = {...b, key:-1, x:b.x+2};
  w.berths(h).unshift(adjacent);
  const moored = w.spawn('ram',1,b,b.r);
  moored.berth = {b,stage:2,t:w.time};
  w.order([moored.id],()=>({k:'dock',harbour:h.id}));
  const ship = w.spawn('ram',1,adjacent.from,adjacent.r);
  w.order([ship.id],()=>({k:'dock',harbour:h.id}));
  if (assigned) ship.berth = {b:adjacent,stage:0,t:0};
  for (let i=0;i<1200 && !ship.docked;i++) w.step();
  expect(ship.docked).toBe(true);
  expect(ship.berth?.b.key).not.toBe(adjacent.key);
  expect(moored.berth?.b.key).toBe(b.key);
});

test('a passing ship delays launch instead of displacing the finished hull', () => {
  const w = startMission(MISSIONS.find(m => m.id === 'salamis')!, new Runtime(), 7);
  w.brain = null;
  const h = w.harbours[0];
  expect(w.build(1,h,'ram')).toBe(true);
  w.step();
  const job = h.queue[0], site = job.site!;
  expect(site.berth).toBeUndefined();
  const blocker = w.spawn('boat', 1, site);
  job.t = .01;
  w.step();
  expect(h.queue[0]?.site).toBe(site);
  blocker.x += 120;
  w.step();
  expect(h.queue).toHaveLength(0);
  expect(w.fleet(1).at(-1)).toMatchObject({x:site.x, z:site.z, h:site.r, speed:0});
});

test('no hull ever enters a pier or quay', () => {
  const w = start(), h = w.harbours.at(-1)!; w.realms[1].amber = 5000; const bad: string[] = [];
  for (let i = 0; i < 6; i++) w.spawn(i % 2 ? 'ram' : 'boarder', 1, { x: h.dock.x + i * 9, z: h.dock.z + 60 });
  for (let i = 0; i < 20 * 240; i++) { if (i % 900 === 0) for (const s of w.fleet(1)) if (s.role === 'ram' || s.role === 'boarder') { s.hull *= 0.5; s.orders = [{ k: 'repair', harbour: h.id }, { k: 'move', x: h.dock.x + 40, z: h.dock.z + 20 }]; } w.step(); for (const s of touching(w)) bad.push(`${(w.time | 0)}s ${s.role} b${s.berth?.stage} ${s.helm?.v.k}`); }
  console.log(bad.length, [...new Set(bad)].slice(0, 12).join('\n')); expect(bad.length).toBe(0);
});
test('a ship ties up beside a pier, mends, and leaves again', () => {
  const w = start(), h = w.harbours.at(-1)!, s = w.spawn('ram', 1, { x: h.dock.x + 60, z: h.dock.z + 40 }); s.hull = 60; s.orders = [{ k: 'repair', harbour: h.id }];
  let tied = 0; for (let i = 0; i < 20 * 120 && s.orders.length; i++) { w.step(); if (s.berth?.stage === 2 && !tied) tied = w.time; }
  expect(tied).toBeGreaterThan(0); expect(tied).toBeLessThan(45); expect(s.hull).toBeGreaterThan(s.maxHull * 0.99); expect(s.speed).toBe(0);
  s.orders = [{ k: 'move', x: h.dock.x + 50, z: h.dock.z + 50 }]; for (let i = 0; i < 20 * 40; i++) w.step(); expect(Math.hypot(s.x - h.dock.x - 50, s.z - h.dock.z - 50)).toBeLessThan(20);
});
test('ships never overlap once they have settled', () => {
  const w = start(), h = w.harbours.at(-1)!, a = Array.from({ length: 8 }, (_, i) => w.spawn('ram', 1, { x: h.dock.x + 40 + i * 3, z: h.dock.z + 40 })); for (let i = 0; i < 20 * 20; i++) w.step();
  for (const p of a) for (const q of a) if (p !== q) expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThan(5);
});
test('boarding follows the odds shown', () => {
  let hits = 0, sum = 0; for (let n = 0; n < 40; n++) { const w = start(); w.brain = null; const at = w.map.randomWater(w.rng, { x: 0, z: 200 }, 80); w.rng.next(); for (let i = 0; i < n; i++) w.rng.next(); const a = w.spawn('boarder', 1, at), b = w.spawn('boarder', 2, { x: at.x + 7, z: at.z }); a.crew = 60; b.crew = 54; sum += w.boardOdds(a, b); a.helm = { v: { k: 'board', target: b.id }, by: 't' }; b.reload = b.reload.map(() => 999); a.reload = a.reload.map(() => 999); for (let i = 0; i < 20 * 60 && b.faction === 2 && a.faction === 1 && a.alive; i++) w.step(); if (b.faction === 1) hits++; }
  console.log('odds', sum / 40, 'won', hits / 40); expect(Math.abs(hits / 40 - sum / 40)).toBeLessThan(0.25);
});
