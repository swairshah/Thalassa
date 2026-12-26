import { beforeEach, expect, test } from 'vitest';
import { Runtime } from '../src/doctrine/runtime';
import { MISSIONS, startMission } from '../src/sim/missions';
import type { World } from '../src/sim/world';

let rt: Runtime, w: World;
const run = (s: number) => { for (let i = 0; i < s * 20; i++) w.step(); };
beforeEach(() => { rt = new Runtime(); w = startMission(MISSIONS[0], rt); });
const mine = (id: string, src: string, o = {}) => { rt.define(id, src); return rt.assign(id, o); };

test('every built-in doctrine compiles', () => { for (const d of rt.library.values()) expect(d.error, d.id).toBeNull(); });

test('exploration works for ports and ordinary coordinates without shoal origins', () => {
  const a = mine('chart', 'for (const h of world.harbours) world.explored(h); world.explored({x:0,z:0});');
  run(2);
  expect(a.strikes).toBe(0);
  expect(a.error).toBeNull();
});

test('an endless loop is suspended and the battle goes on', () => {
  const a = mine('loop', 'while (true) {}'); run(3);
  expect(a.strikes).toBe(3); expect(a.error!.message).toMatch(/endless loop/); expect(w.time).toBeGreaterThan(2.9);
});

test('orders aimed at nothing are ignored', () => {
  const a = mine('none', 'for (const s of group) { s.ram(null); s.engage(undefined); s.board(null); s.fireAt(null); s.flee(null); s.assault(null); s.fish(null); }'); run(2);
  expect(a.error).toBeNull();
});

test('higher layers win, and direct orders sit between them', () => {
  const s = w.fleet(1)[0]; w.order([s.id], () => ({ k: 'move', x: 0, z: 300 }));
  mine('low', 'for (const s of group) s.hold();', { priority: 60 }); run(1); expect(s.helm!.by).toBe('Your orders');
  mine('high', 'for (const s of group) s.hold();', { priority: 120 }); run(1); expect(s.helm!.by).toBe('high');
});

test('a hurt ship breaks off and comes back repaired', () => {
  rt.assign('repair-when-hurt'); const s = w.fleet(1).find((q) => q.role === 'boarder')!; for (const e of w.fleet(2)) { e.alive = false; e.sinkAt = 0; }
  w.onTick = null; s.hull = s.maxHull * 0.2; run(1); expect(s.helm!.v.k).toBe('dock'); run(150); expect(s.hull / s.maxHull).toBeGreaterThan(0.85);
});

test('a broken edit keeps the running version', () => {
  const a = mine('edit', 'for (const s of group) s.hold();', { priority: 120 }); rt.define('edit', 'for (const s of {'); run(1);
  expect(rt.library.get('edit')!.error).not.toBeNull(); expect(w.fleet(1)[0].helm!.by).toBe('edit'); expect(a.strikes).toBe(0);
});

test.each([
  'fetch("x")', 'window', 'globalThis', 'process.exit()', 'eval("1")', 'new Function("return 1")', 'group.constructor', "group['constructor']", "group['con' + 'structor']", 'const { constructor } = group', "group.map.constructor('return this')()", "(() => {})['construct' + 'or']('return this')()", 'setTimeout(() => {}, 1)', "Object.getOwnPropertyDescriptor(Object.getPrototypeOf(() => {}), 'constructor').value('return this')()", "const { ['con' + 'structor']: c } = group", "import('x')",
])('sandbox refuses %s', (src) => {
  const a = mine('evil', `const x = ${src.startsWith('const') ? `1; ${src}` : src}; if (x !== undefined) mem.leak = 1;`); if (a.doctrine.error) return; run(1); expect(a.mem.leak, src).toBeUndefined();
});

test('computed keys still work for ordinary data', () => {
  const a = mine('keys', "const t = {}; t['a' + 1] = 2; const { ['a1']: v } = t; mem.v = v + [5, 6][1] + group[0].id * 0;"); run(1);
  expect(a.error).toBeNull(); expect(a.mem.v).toBe(8);
});
