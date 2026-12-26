import { expect, test } from 'vitest';
import type { Mesh } from 'three';
import { Runtime } from '../src/doctrine/runtime';
import type { Env } from '../src/render/env';
import { makeHarbour } from '../src/render/land';
import { MISSIONS, startMission } from '../src/sim/missions';
import { dist } from '../src/sim/types';
import { passage } from '../src/sim/passage';
import { HALF } from '../src/sim/map';

test.each(MISSIONS)('$id has connected approaches to all ports and resource beds', mission => {
  const w = startMission(mission, new Runtime());
  const start = w.fleet(1)[0];
  for (const h of w.harbours) {
    expect(w.map.deep(h.dock), h.name).toBe(true);
    expect(w.map.joined(start, h.dock), h.name).toBe(true);
    expect(w.berths(h).some(b => w.map.joined(h.dock, b.from)), h.name).toBe(true);
  }
  for (const bed of w.shoals) {
    if (bed.kind === 'amber') expect(w.map.h(bed.x, bed.z)).toBeGreaterThan(0);
    expect(dist(bed, w.map.nearestOpen(bed))).toBeLessThan(16);
    expect(w.map.joined(start, bed)).toBe(true);
  }
});

test('the sea floor meets open ocean at the same depth all around the chart', () => {
  const { map } = startMission(passage, new Runtime());
  for (let v = -HALF; v <= HALF; v += 5) {
    for (const edge of [-HALF, HALF]) {
      expect(map.h(v, edge)).toBeCloseTo(-20, 4);
      expect(map.h(edge, v)).toBeCloseTo(-20, 4);
    }
  }
});

test('adding a fortress only changes the mesh at its footprint', () => {
  const w = startMission(passage, new Runtime()), h = w.harbours[0];
  const mesh = () => (makeHarbour({ low: false } as Env, w.map, h, false).children[0] as Mesh).geometry;
  const before = mesh();
  expect(h.plots.some(q => q.what === 'yard')).toBe(true);
  expect(w.upgrade(1, h, 'tower')).toBe(true);
  const tower = h.works!.plot!;
  for (let i = 0; i < 520; i++) w.step();
  expect(h.tower).toBe(1);
  const after = mesh();
  const distant = (g: typeof before) => {
    const points = g.attributes.position, vertices = [];
    for (let i = 0; i < points.count; i++) {
      const x = points.getX(i), z = points.getZ(i);
      if (Math.hypot(h.x + z - tower.x, h.z - x - tower.z) > 16) vertices.push(`${x}:${points.getY(i)}:${z}`);
    }
    return vertices;
  };
  expect(distant(before).length).toBeGreaterThan(1000);
  expect(distant(after)).toEqual(distant(before));
  before.dispose(); after.dispose();
});
