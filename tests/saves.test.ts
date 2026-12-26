import { expect, test } from 'vitest';
import { Runtime } from '../src/doctrine/runtime';
import { MISSIONS, startMission } from '../src/sim/missions';
import { capture, describe, restore, type CommandState } from '../src/ui/saves';
import { found } from './settle';

const commands: CommandState = {
  camera: { x: -118, z: 210, d: 130, yaw: .4 }, tilt: .1, follow: null, selection: new Set([3]),
  groups: { 1: [3, 4] }, port: null, site: null, shape: 'wedge', speed: 2, acc: .02,
  pupil: { from: { x: 0, z: 0, d: 100 }, mem: { n: 8, sx: 10 } }, firstHauls: new Set(['fish']),
};

test.each(MISSIONS)('$title continues on the same tick and follows the uninterrupted simulation', m => {
  const rt = new Runtime(), w = startMission(m, rt, 123);
  if (m.id === 'cyclades') {
    const home = found(w);
    home.hall = 1;
    w.step();
    expect(w.cyclades!.dispatch(w.fleet(1).find(s => s.role === 'trader')!)).toBeUndefined();
    w.cyclades!.delivered = 1;
    w.cyclades!.campaign.next = 32;
    w.harbours[0].shot = 0;
  }
  if (w.passage) w.passage.dispatch(w.passage.available, 'north');
  for (let i = 0; i < 491; i++) w.step();
  const save = capture(1, m, w, rt, commands);
  expect(describe(save)).toContain(m.title);
  const loaded = restore(save, {}), next = loaded.w;
  expect(loaded.commands).toEqual(commands);
  expect(next.tick).toBe(w.tick);
  expect(next.get(w.fleet(1)[0].id)).toBe(next.fleet(1)[0]);
  if (next.cyclades) {
    expect(next.cyclades.home).toBe(next.harbours.at(-1));
    expect(next.cyclades.convoy).toBe(next.get(w.cyclades!.convoy!.id));
    expect(next.map.height.every((v,i) => v === w.map.height[i])).toBe(true);
  }
  if (next.passage) expect(next.passage.grain[0]).toBe(next.get(w.passage!.grain[0].id));
  for (let i = 0; i < 311; i++) { w.step(); next.step(); }
  expect(next.snapshot()).toEqual(w.snapshot());
  expect(loaded.rt.snapshot()).toEqual(rt.snapshot());
  expect(m.objectives(next)).toEqual(m.objectives(w));
});

test('saved doctrine code and memory survive a library edit without overwriting it', () => {
  const m = MISSIONS[0], rt = new Runtime(), w = startMission(m, rt);
  const source = 'export default { start(group, {mem}) {mem.calls = 0}, squad(group, {mem}) {mem.calls++} }';
  rt.define('mine-1', source);
  const a = rt.assign('mine-1', { ships: [w.fleet(1)[0].id] });
  for (let i = 0; i < 35; i++) w.step();
  const save = capture(2, m, w, rt, commands);
  const newer = 'export default { tick(ship) {ship.hold()} }';
  const loaded = restore(save, { 'mine-1': newer });
  expect(loaded.rt.library.get('mine-1')?.source).toBe(newer);
  const b = loaded.rt.assignments.find(q => q.id === a.id)!;
  expect(b.doctrine.source).toBe(source);
  expect(b.ships).toEqual(a.ships);
  expect(b.mem.calls).toBeGreaterThan(0);
  for (let i = 0; i < 20; i++) { w.step(); loaded.w.step(); }
  expect(b.mem.calls).toBe(a.mem.calls);
  expect(() => restore({ ...save, version: -1 }, {})).toThrow('Incompatible');
});
