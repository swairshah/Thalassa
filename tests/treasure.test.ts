import { expect, test } from 'vitest';
import { Runtime } from '../src/doctrine/runtime';
import { MISSIONS, startMission } from '../src/sim/missions';
import { passage } from '../src/sim/passage';
import { DT, type World } from '../src/sim/world';

function run(w: World, seconds: number) {
  for (let i = 0; i < seconds / DT; i++) w.step();
}

test('a boat can recover wreck treasure in the Salt Passage without changing cargo or resource beds', () => {
  const w = startMission(passage, new Runtime()), r = w.realms[1];
  const b = w.fleet(1).find(s => s.role === 'boat')!;
  const target = w.spawn('ram', 2, { x: -220, z: 78 });
  w.damage(target, 1000, 0, b.id);
  const wreck = w.treasures.find(t => !t.chest)!;
  const before = r.amber, beds = w.shoals.map(s => s.fish);
  b.cargo = { kind: 'fish', amount: 40 };
  w.order([b.id], () => ({ k: 'move', x: wreck.x, z: wreck.z, treasure: wreck.id }));
  run(w, 45);
  expect(w.treasures).not.toContain(wreck);
  expect(w.events.filter(e => e.k === 'treasure')).toEqual([expect.objectContaining({
    ship: b.id, resource: 'amber', amount: wreck.amount
  })]);
  expect(r.amber).toBe(before + wreck.amount);
  expect(r.gold).toBe(0);
  expect(b.cargo).toEqual({ kind: 'fish', amount: 40 });
  expect(w.shoals.map(s => s.fish)).toEqual(beds);
  expect(b.orders).toHaveLength(0);
});

test('uncollected wrecks expire, permanent chests stay, and a stale pickup does not block the next order', () => {
  const w = startMission(passage, new Runtime());
  const target = w.spawn('boat', 2, { x: 355, z: -210 });
  w.damage(target, 1000, 0, 0);
  const wreck = w.treasures.find(t => !t.chest)!;
  const s = w.fleet(1).find(q => q.role === 'boat')!;
  run(w, 89);
  expect(w.treasures).toContain(wreck);
  w.order([s.id], () => ({ k: 'move', x: wreck.x, z: wreck.z, treasure: wreck.id }));
  w.order([s.id], () => ({ k: 'hold' }), true);
  run(w, 3);
  expect(w.treasures.some(t => t.chest)).toBe(true);
  expect(w.treasures).not.toContain(wreck);
  expect(s.orders).toEqual([{ k: 'hold' }]);
  expect(w.events.some(e => e.k === 'treasure')).toBe(false);
});

test('the starting treasure is visible, off the launch lane and reachable from Paros', () => {
  const w = startMission(passage, new Runtime());
  const chest = w.treasures[0], b = w.fleet(1).find(q => q.role === 'boat')!;
  run(w, 2);
  expect(w.treasures).toContain(chest);
  expect(w.visible(1, chest.x, chest.z)).toBe(true);
  w.order([b.id], () => ({ k: 'move', x: chest.x, z: chest.z, treasure: chest.id }));
  run(w, 50);
  expect(w.realms[1].amber).toBe(1800 + chest.amount);
  expect(w.treasures).not.toContain(chest);
});

test('classic treasure awards gold only once even with two ships in reach', () => {
  const w = startMission(MISSIONS.find(m => m.id === 'cyclades')!, new Runtime());
  const t = w.treasures[0], before = w.realms[1].gold;
  w.spawn('trader', 1, t);
  w.spawn('boarder', 1, t);
  run(w, 2);
  expect(w.realms[1].gold).toBe(before + t.amount);
  expect(w.treasures).not.toContain(t);
  expect(w.events.filter(e => e.k === 'treasure')).toHaveLength(1);
});
