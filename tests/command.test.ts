import { expect, test } from 'vitest';
import { Runtime } from '../src/doctrine/runtime';
import { MISSIONS, startMission } from '../src/sim/missions';
import { dist } from '../src/sim/types';
import { found } from './settle';
import { forts } from '../src/sim/artillery';

const game = () => startMission(MISSIONS.find(m => m.id === 'cyclades')!, new Runtime(), 7);

test.each([0,1])('a Fire Siphon closes to the wall of Rival tower %i', index => {
  const w = startMission(MISSIONS.find(m => m.id === 'proving')!,new Runtime(),7);
  const h = w.harbours[1], tower = forts(h)[index];
  const ship = w.spawn('fire',1,{ x:h.dock.x,z:h.dock.z+55 });
  const before = w.enemyFort(h,tower.id)!.hp;
  ship.orders = [{ k:'bombard',harbour:h.id,fort:tower.id }];
  for (let i=0; i<1200 && w.enemyFort(h,tower.id)!.hp === before; i++) w.step();
  expect(w.enemyFort(h,tower.id)!.hp).toBeLessThan(before);
  const shot = w.events.find(e => e.k === 'shot' && e.kind === 'flame' && e.faction === 1);
  expect(shot).toBeDefined();
  if (shot?.k === 'shot') expect(dist(shot,{ x:shot.tx!,z:shot.tz! })).toBeLessThanOrEqual(w.siegeGun(ship)!.range + 1e-6);
});

test('a siege order silences the chosen tower without damaging its neighbour', () => {
  const w = game(), h = w.harbours.find(h => h.tower === 3)!;
  const [other,chosen] = forts(h);
  // Isolate tower damage from exhaustion of the shared magazine.
  h.shot = 100;
  const before = w.enemyFort(h,other.id)!;
  const ship = w.spawn('bomber',1,w.landing(h,2));
  ship.hull = ship.maxHull = 4000;
  ship.crew = ship.maxCrew = 200;
  ship.orders = [{ k:'bombard',harbour:h.id,fort:chosen.id }];
  for (let i = 0; i < 3000 && ship.orders.length; ++i) w.step();
  expect(w.enemyFort(h,chosen.id)).toMatchObject({ hp:0, power:0 });
  expect(w.enemyFort(h,other.id)).toMatchObject({ hp:before.hp, power:20 });
  expect(ship.orders).toHaveLength(0);
  expect(h.faction).toBe(2);
});

test('the final assault hit belongs to the defending faction, not the new owner', () => {
  const w = game(), h = w.harbours.find(h => h.faction === 3)!;
  const s = w.spawn('boarder', 1, w.landing(h, 2));
  h.hp = 0; h.garrison = .001; h.lastHitAt = -1;
  s.orders = [{ k: 'assault', harbour: h.id }];
  for (let i = 0; i < 20 && h.faction !== 1; i++) w.step();
  expect(h.faction).toBe(1);
  expect(w.events.filter(e => e.k === 'harbourHit' && e.harbour === h.id))
    .toEqual([{ k: 'harbourHit', harbour: h.id, faction: 3 }]);
});

test('idle ships wait, even if there is a tempting prize or a shortage', () => {
  const w = game(), home = found(w);
  const a = w.spawn('ram', 1, { x: 0, z: 190 });
  const b = w.spawn('trader', 3, { x: 0, z: 235 });
  const boat = w.spawn('boat', 1, { x: -100, z: 290 });
  const before = [a, boat].map(s => ({ x: s.x, z: s.z }));
  for (let i = 0; i < 300; i++) w.step();
  expect(dist(a, before[0])).toBeLessThan(1);
  expect(dist(boat, before[1])).toBeLessThan(1);
  expect(b.hull).toBeLessThan(b.maxHull);
  expect(boat.cargo).toBeNull();
  for (let i = 0; i < 8; i++) w.spawn('ram', 2, w.harbours[0].dock);
  w.time = 550;
  w.step();
  expect(w.fleet(1)).toHaveLength(5);
  expect(home.queue).toHaveLength(0);
});

test.each(['head on', 'at anchor', 'crossing'])('ships pass without colliding: %s', scenario => {
  const w = game(), cross = scenario === 'crossing';
  const a = w.spawn('ram', 1, { x:0, z:135 }, 0);
  const b = w.spawn('ram', 1, cross ? { x:45, z:180 } : { x:0, z:scenario === 'at anchor' ? 180 : 225 }, cross ? -Math.PI/2 : Math.PI);
  const endA = {x:0, z:225}, endB = cross ? {x:-45, z:180} : scenario === 'at anchor' ? {x:0, z:180} : {x:0, z:135};
  w.order([a.id], () => ({k:'move', ...endA}));
  if (scenario !== 'at anchor') w.order([b.id], () => ({k:'move', ...endB}));
  let gap = Infinity;
  for (let i = 0; i < 600; i++) {
    w.step();
    for (const u of [-6,0,6]) for (const v of [-6,0,6]) {
      gap = Math.min(gap, Math.hypot(a.x+u*Math.sin(a.h)-b.x-v*Math.sin(b.h), a.z+u*Math.cos(a.h)-b.z-v*Math.cos(b.h)));
    }
  }
  expect(gap).toBeGreaterThan(5.5);
  expect(dist(a,endA)).toBeLessThan(12);
  expect(dist(b,endB)).toBeLessThan(scenario === 'at anchor' ? 1 : 12);
});

test('a single ram order gives one attempt, not an endless chase', () => {
  const w = game();
  const a = w.spawn('ram', 1, { x: 0, z: 145 });
  const b = w.spawn('flagship', 2, { x: 0, z: 215 }, Math.PI / 2);
  a.firePolicy = b.firePolicy = 'silent';
  w.order([a.id], () => ({ k: 'ram', target: b.id }));
  for (let i = 0; i < 600; i++) w.step();
  expect(w.events.filter(e => e.k === 'ram' && e.ship === a.id)).toHaveLength(1);
  expect(a.orders).toHaveLength(0);
});

test('a squadron leaves the piers at Ios from either flank', () => {
  for (const side of [-1, 1]) {
    const w = game(), h = w.harbours[2];
    h.faction = 1;
    w.step();
    const fleet = ['boarder', 'ram', 'trader'] as const;
    const ships = fleet.map((role, i) => w.spawn(role, 1, w.map.nearestOpen({
      x: h.x + side * (20 + i * 10), z: h.z + 16
    }), h.dir + Math.PI));
    const goal = w.map.nearestOpen({ x: h.dock.x - side * 85, z: h.dock.z + 50 });
    w.order(ships.map(s => s.id), (_, i) => ({ k: 'move', x: goal.x, z: goal.z + 22 * i }));
    for (let i = 0; i < 1200; i++) w.step();
    for (const s of ships) expect(dist(s, h)).toBeGreaterThan(65);
  }
});
