import { expect, test } from 'vitest';
import type { Mesh } from 'three';
import { Runtime } from '../src/doctrine/runtime';
import type { Env } from '../src/render/env';
import { makeHarbour } from '../src/render/land';
import { startMission } from '../src/sim/missions';
import { passage } from '../src/sim/passage';
import { HALF } from '../src/sim/map';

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
