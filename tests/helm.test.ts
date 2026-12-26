import { expect, test } from 'vitest';
import { Runtime } from '../src/doctrine/runtime';
import { MISSIONS, startMission } from '../src/sim/missions';
import { chartMarkers, chartTarget, chartWindow } from '../src/ui/helm';

const strait = () => startMission(MISSIONS.find(m => m.id === 'strait')!, new Runtime());

test.each([256,292,392])('cropped chart at %i px keeps orders, flags and world limits aligned', size => {
  const w = strait(), [a,b] = w.fleet(1), selected = new Set([a.id]);
  const frame = chartWindow({ x:470, z:-390 });
  expect(frame.point(1,0)).toEqual({ x:500,z:-500 });
  expect(frame.point(.5,.5)).toEqual({ x:150,z:-150 });
  a.x = 185; a.z = -290; b.x = -300;
  const markers = chartMarkers(w,selected,size,frame);
  expect(markers.some(m => m.s === b)).toBe(false);
  const flag = markers.at(-1)!;
  expect(chartTarget(w,selected,size,flag.x,flag.y,frame)).toEqual({x:a.x,z:a.z});
  expect(chartTarget(w,selected,size,.25*size,.25*size,frame)).toEqual({ x:-25,z:-325 });
});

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
  expect(Math.abs(selected.y - neighbour.y)).toBe(16);
  expect([a.x, a.z, b.x, b.z]).toEqual([0, 0, 0, 0]);
});

test('clicks on shifted flags target the actual ship, not the display offset', () => {
  const w = strait(), [a, b] = w.fleet(1), selection = new Set([a.id]);
  a.x = b.x = a.z = 0;
  b.z = 12;
  const marker = chartMarkers(w, selection, 440).at(-1)!;
  expect(marker.y).toBeLessThan(220);
  expect(chartTarget(w, selection, 440, marker.x, marker.y)).toEqual({ x: 0, z: 0 });
  expect(chartTarget(w, selection, 440, 110, 110)).toEqual({ x: -250, z: -250 });
});

test('compact formation flags keep their own click targets, including the mast', () => {
  const w = strait(), selection = new Set<number>();
  const markers = chartMarkers(w, selection, 440);
  const compact = markers.filter(m => m.scale < 1);
  expect(compact.length).toBeGreaterThan(0);
  for (const { s, x, y } of compact) {
    expect(chartTarget(w, selection, 440, x, y)).toEqual({ x: s.x, z: s.z });
  }
  const { s, x, y, scale } = compact.at(-1)!;
  selection.add(s.id);
  expect(chartTarget(w, selection, 440, x - 9 * scale, y + 10 * scale)).toEqual({ x: s.x, z: s.z });
});
