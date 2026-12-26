import { expect, test } from 'vitest';
import { Runtime } from '../src/doctrine/runtime';
import { MISSIONS, startMission } from '../src/sim/missions';
import { chartMarkers } from '../src/ui/helm';

const strait = () => startMission(MISSIONS.find(m => m.id === 'strait')!, new Runtime());

test('the minimap hides dead ships and contacts lost in explored water', () => {
  const w = strait(), realm = w.realms[1];
  const ids = () => chartMarkers(w, new Set(), 440).map(m => m.s.id);
  const [enemy, sunk] = w.fleet(2);
  sunk.alive = false;
  realm.explored.fill(1);
  realm.visible.fill(1);
  expect(ids()).toContain(enemy.id);
  expect(ids()).not.toContain(sunk.id);
  realm.visible.fill(0);
  expect(ids()).toEqual(w.fleet(1).map(s => s.id));
});

test('nearby flags spread locally with the selected ship drawn last', () => {
  const w = strait(), [a, b] = w.fleet(1);
  a.x = b.x = a.z = b.z = 0;
  const markers = chartMarkers(w, new Set([a.id]), 440);
  const selected = markers.at(-1)!, neighbour = markers.find(m => m.s === b)!;
  expect(selected.s).toBe(a);
  expect(Math.abs(selected.y - neighbour.y)).toBe(18);
  expect([a.x, a.z, b.x, b.z]).toEqual([0, 0, 0, 0]);
});
