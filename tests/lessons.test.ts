import { expect, test } from 'vitest';
import { Runtime } from '../src/doctrine/runtime';
import { MISSIONS, startMission } from '../src/sim/missions';
import { lesson, type Pupil } from '../src/ui/lessons';
import { found } from './settle';

test('waiting at the harbour earns no amber and does not complete the gathering lesson', () => {
  const w = startMission(MISSIONS.find(m => m.id === 'lessons')!, new Runtime(),7);
  found(w);
  const p: Pupil = { w, sel: [], at: { x:0,z:0,d:0 }, from:{ x:0,z:0,d:0 }, mem:{ n:5,amber:w.realms[1].amber } };
  w.step();
  expect(w.realms[1].amber).toBe(p.mem.amber);
  expect(lesson(p)?.title).toBe('Dig for amber');
  w.fleet(1).find(s => s.role === 'boat')!.cargo = { kind:'amber',amount:5 };
  expect(lesson(p)?.title).toBe('Build a Trireme');
});

/** Plays the ramming lesson from many random starts. The Trireme must always reach its target. */
test('a ship told to ram always gets there', () => {
  const bad: string[] = [];
  for (let seed = 1; seed <= 40; seed++) {
    const r = new Runtime(), w = startMission(MISSIONS.find((m) => m.id === 'lessons')!, r, seed), h = found(w), me = w.realms[1]; me.amber = 3000;
    w.upgrade(1, h, 'yard'); for (let i = 0; i < 20 * (20 + (seed % 9)); i++) w.step(); r.assign('merchant-routine', { system: true }); w.build(1, h, 'ram'); for (let i = 0; i < 20 * 26; i++) w.step();
    const p: Pupil = { w, sel: [], at: { x: 0, z: 0, d: 0 }, from: { x: 0, z: 0, d: 0 }, mem: { n: 6 } }; lesson(p); const s = w.fleet(1).find((q) => q.role === 'ram')!, t = w.get(p.mem.prey)!; expect(t).toBeTruthy(); w.step(); expect(w.visible(1, t.x, t.z), `seed ${seed}`).toBe(true); for (let i = 0; i < seed * 3; i++) w.step();
    const initial = t.hull;
    s.orders = [{ k: 'ram', target: t.id }]; for (let i = 0; i < 20 * 45 && t.hull === initial; i++) w.step();
    if (t.hull === initial) { const c = Math.cos(h.dir), n = Math.sin(h.dir), dx = s.x - h.x, dz = s.z - h.z; bad.push(`#${seed} local ${(dx * c - dz * n) | 0},${(dx * n + dz * c) | 0} h ${(s.h - h.dir).toFixed(1)} v ${s.speed.toFixed(1)} thr ${s.throttle.toFixed(2)} berth ${s.berth?.stage} helm ${JSON.stringify(s.helm)} orders ${s.orders.length} path ${s.path.length} blk ${w.map.isBlocked(s.x, s.z)} prey ${Math.hypot(s.x - t.x, s.z - t.z) | 0} joined ${w.map.joined(s, t)} preyblk ${w.map.isBlocked(t.x, t.z)} alive ${s.alive} g ${s.grapple}`); }
  }
  expect(bad).toEqual([]);
});
