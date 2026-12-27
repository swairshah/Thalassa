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

test('remembered ships in nested doctrine and per-ship memory remain live command targets', () => {
  const m = MISSIONS[0], rt = new Runtime(), w = startMission(m, rt);
  rt.define('remember', `export default {
    start(group, {mem}) { mem.leaders = [group.first]; mem.group = group; group[1].mem.target = group.first; },
    squad(group, {mem}) {
      if (mem.group.first !== group.first || mem.leaders[0] !== group[1].mem.target) throw new Error('lost reference');
      group[1].follow(mem.leaders[0]); group[2].follow(group[1].mem.target);
    }
  }`);
  rt.assign('remember');
  for (let i = 0; i < 20; i++) w.step();
  const loaded = restore(capture(1, m, w, rt, commands), {});
  for (let i = 0; i < 20; i++) loaded.w.step();
  const [lead, a, b] = loaded.w.fleet(1);
  const assignment = loaded.rt.assignments.find(a => a.doctrine.id === 'remember')!;
  expect(assignment.error).toBeNull();
  expect(a.helm?.v).toMatchObject({ k: 'keep', target: lead.id });
  expect(b.helm?.v).toEqual(a.helm?.v);
  lead.x += 50;
  expect(a.mem.target).toMatchObject({ x: lead.x });
});

test('a remembered casualty stays dead and can be replaced after the wreck is removed', () => {
  const m = MISSIONS[0], rt = new Runtime(), w = startMission(m, rt);
  rt.define('leader', `export default {
    start(group, {mem}) { mem.lead = group.first; },
    squad(group, {mem}) {
      if (!mem.lead.alive) { mem.lost = mem.lead.name; mem.lead = group.first; }
    }
  }`);
  const a = rt.assign('leader');
  for (let i = 0; i < 20; i++) w.step();
  const leader = w.fleet(1)[0];
  a.enabled = false;
  leader.alive = false;
  leader.sinkAt = w.time - 15;
  for (let i = 0; i < 20; i++) w.step();
  expect(w.byId.has(leader.id)).toBe(false);
  const loaded = restore(capture(1, m, w, rt, commands), {});
  const resumed = loaded.rt.assignments.find(q => q.id === a.id)!;
  resumed.enabled = true;
  for (let i = 0; i < 20; i++) loaded.w.step();
  expect(resumed.error).toBeNull();
  expect(resumed.mem.lost).toBe(leader.name);
  expect(resumed.mem.lead).toMatchObject({ id: loaded.w.fleet(1)[0].id });
  expect(loaded.w.byId.has(leader.id)).toBe(false);
});

test('a later library override cannot replace saved ship commands, even from an unassigned provider', () => {
  const m = MISSIONS[0], rt = new Runtime(), w = startMission(m, rt);
  rt.define('caller', 'group.first.kite(group[1]);');
  rt.assign('caller', { priority: 120 });
  const original = capture(1, m, w, rt, commands);
  const custom = 'export default { verbs: { kite(ship) { ship.hold(); } } }';
  rt.define('tactics', custom);
  const modified = capture(2, m, w, rt, commands);
  const newer = 'export default { verbs: { kite(ship) { ship.steer(1); } } }';
  const first = restore(original, { tactics: newer });
  const second = restore(modified, { tactics: newer });
  rt.define('tactics', newer);
  for (let i = 0; i < 20; i++) { w.step(); first.w.step(); second.w.step(); }
  expect(w.fleet(1)[0].helm?.v.k).toBe('steer');
  expect(first.w.fleet(1)[0].guns?.v).toMatchObject({ k: 'target', id: first.w.fleet(1)[1].id });
  expect(second.w.fleet(1)[0].helm?.v.k).toBe('hold');
  expect(second.rt.library.get('tactics')?.source).toBe(newer);
});

test('assigning a new doctrine after loading adds its commands without overriding saved ones', () => {
  const m = MISSIONS[0], rt = new Runtime(), w = startMission(m, rt);
  const source = `export default {
    verbs: { regroup(ship) { ship.hold() }, kite(ship) { ship.steer(1) } },
    squad(group) { group.first.regroup(); }
  }`;
  const loaded = restore(capture(1, m, w, rt, commands), { orders: source });
  expect(loaded.rt.snapshot().verbs.has('regroup')).toBe(false);
  const a = loaded.rt.assign('orders', { priority: 120 });
  for (let i = 0; i < 20; i++) loaded.w.step();
  expect(a.error).toBeNull();
  expect(loaded.w.fleet(1)[0].helm?.v.k).toBe('hold');
  expect(loaded.rt.snapshot().verbs.get('kite')).toBe('stand-off');
  const again = restore(capture(1, m, loaded.w, loaded.rt, commands), {});
  expect(again.rt.snapshot().verbs.get('regroup')).toBe('orders');
});
