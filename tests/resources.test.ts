import { expect, test } from 'vitest';
import { World } from '../src/sim/world';
import { dist } from '../src/sim/types';
import { passage } from '../src/sim/passage';
import { MISSIONS } from '../src/sim/missions';

test('schools travel inside their fishing grounds, without crossing land or losing discovery', () => {
  for (const m of MISSIONS) {
    const w = new World(m.map);
    const schools = w.shoals.filter(b => b.kind === 'fish');
    for (const b of schools) w.unveil(1,b,10);
    const farthest = new Map<number,number>();
    for (let i=0; i<1200; i++) {
      w.step();
      if (i%20) continue;
      for (const b of schools) {
        expect(w.known(1,b)).toBe(true);
        expect(w.map.isBlocked(b.x,b.z),m.id).toBe(false);
        const d = dist(b,b.origin);
        expect(d).toBeLessThanOrEqual(24);
        farthest.set(b.id,Math.max(farthest.get(b.id) ?? 0,d));
      }
    }
    for (const d of farthest.values()) expect(d).toBeGreaterThan(7);
  }
});

test('partly worked sites do not refill, empty schools return before amber with variable yields', () => {
  const w = new World(passage.map);
  const fish = w.shoals.find(b=>b.kind==='fish')!, amber = w.shoals.find(b=>b.kind==='amber')!;
  fish.fish = amber.fish = 45;
  for (let i=0; i<100; i++) w.step();
  expect([fish.fish,amber.fish]).toEqual([45,45]);
  fish.fish = amber.fish = 0;
  const dates = new Set<number>(), yields = new Set<number>();
  for (let i=0; i<3; i++) {
    for (let n=0; n<4; n++) w.step();
    dates.add(amber.returnsAt!-w.time);
    expect(amber.returnsAt!-w.time).toBeGreaterThan(299);
    if (!i) {
      expect(fish.returnsAt!-w.time).toBeGreaterThan(149);
      w.time += 250;
      for (let n=0; n<4; n++) w.step();
      expect(fish.fish).toBeGreaterThan(0);
      expect(amber.fish).toBe(0);
    }
    w.time = amber.returnsAt!;
    for (let n=0; n<4; n++) w.step();
    expect(amber.fish).toBeGreaterThan(0);
    expect(amber.fish).toBeLessThanOrEqual(amber.capacity);
    expect(dist(amber,amber.origin)).toBe(0);
    yields.add(amber.fish);
    amber.fish = 0;
  }
  expect(dates.size).toBeGreaterThan(1);
  expect(yields.size).toBeGreaterThan(1);
});
