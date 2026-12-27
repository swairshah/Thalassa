import { describe, expect, test } from 'vitest';
import { Runtime } from '../src/doctrine/runtime';
import { MISSIONS, startMission } from '../src/sim/missions';
import { World } from '../src/sim/world';
import { found } from './settle';

const start = () => { const w = startMission(MISSIONS.find((m) => m.id === 'cyclades')!, new Runtime(), 7); found(w); return { w, me: w.realms[1], home: w.harbours.at(-1)! }; };
const box = (x: number, z: number, r: number) => [{ x: x - r, z: z - r }, { x: x + r, z: z - r }, { x: x + r, z: z + r }, { x: x - r, z: z + r }];

describe('jobs given by hand', () => {
  test('a preferred dock persists through partial unloading and future harvests for that ship only', () => {
    const {w,home} = start(), away = w.harbours[2];
    away.faction = 1;
    away.stores = {fish:0,amber:0};
    const s = w.spawn('boat',1,home.dock), other = w.spawn('boat',1,home.dock);
    s.cargo = {kind:'amber',amount:10};
    expect(w.unloadPort(s)).toBe(home);
    expect(w.orderUnload(s,away)).toBe(true);
    expect(w.returnPort(other)).toBe(home);
    for (let i=0;i<2400 && s.cargo;i++) w.step();
    expect(away.stores.amber).toBe(10);
    expect(s.orders).toEqual([{k:'hold'}]);
    expect(s.unloadAt).toBe(away.id);
    const bed = w.shoals[0];
    s.berth = null; s.docked = false;
    Object.assign(s,home.dock);
    s.cargo = {kind:bed.kind,amount:w.hold(s)};
    w.order([s.id],()=>({k:'fish',shoal:bed.id}));
    for (let i=0;i<5;i++) w.step();
    expect(s.helm?.v).toMatchObject({k:'dock',harbour:away.id});
    expect(w.orderUnload(s)).toBe(true);
    expect(s.unloadAt).toBeUndefined();
    expect(w.unloadPort(s)).toBe(home);
  });
  test('a lost or invalid port never takes cargo or changes the saved preference', () => {
    const {w,home} = start(), other = w.harbours[2], s = w.spawn('trader',1,home.dock);
    other.faction = 1;
    s.cargo = {kind:'trade',amount:1}; s.tradeFrom = home.id;
    expect(w.orderUnload(s,other)).toBe(true);
    expect(w.orderUnload(s,home)).toBe(false);
    expect(s.unloadAt).toBe(other.id);
    other.faction = 2;
    expect(w.unloadPort(s)).toBeUndefined();
    s.cargo = {kind:'fish',amount:8};
    for (let i=0;i<5;i++) w.step();
    expect(s.helm?.v).toMatchObject({k:'dock',harbour:home.id});
    w['capture'](s,w.spawn('boarder',2,s));
    expect(s.unloadAt).toBeUndefined();
  });
  test.each(['amber','fish'] as const)('return a partial %s harvest and mixed freight, then wait', kind => {
    const { w, home } = start(), s = w.spawn('trader',1,home.dock);
    s.cargo = { kind, amount: 14.75 };
    s.freight = { amber: 4, shot: 3 };
    s.orders = [{ k:'fish', shoal:w.shoals.find(b => b.kind === kind)!.id }, { k:'move',x:0,z:0 }];
    home.stores = { amber: 0, fish: 0 };
    w.order([s.id], q => ({ k:'dock', harbour:w.unloadPort(q)!.id, unload:true }));
    const before = { ...home.stores };
    for (let i=0;i<1800 && s.cargo;i++) {
      Object.assign(before,home.stores);
      w.step();
    }
    expect(s.cargo).toBeNull();
    expect(s.freight).toBeUndefined();
    expect(s.orders).toEqual([{ k:'hold' }]);
    expect(home.stores[kind] - before[kind]).toBeCloseTo(14.75 + (kind === 'amber' ? 4 : 0), 5);
    expect(home.shot).toBe(3);
    for (let i=0;i<300;i++) w.step();
    expect(s.orders).toEqual([{ k:'hold' }]);
  });
  test('unloading skips the source of trade goods even when already tied up there', () => {
    const { w, home } = start(), s = w.spawn('trader',1,home.dock);
    s.cargo = { kind:'trade', amount:1 };
    s.tradeFrom = home.id;
    expect(w.unloadPort(s)).toBeUndefined();
    s.orders = [{ k:'dock', harbour:home.id, unload:true }];
    for (let i=0; i<1800 && !s.docked; i++) w.step();
    expect(s.docked).toBe(true);
    expect(s.cargo).toEqual({ kind:'trade', amount:1 });
    expect(w.unloadPort(s)).toBeUndefined();
    const buyer = w.harbours.find(h => !h.faction)!;
    buyer.faction = 1;
    expect(w.unloadPort(s)).toBe(buyer);
  });
  test('board a laden merchant and cash in its trade goods once without restarting trade', () => {
    const { w, home, me } = start(), brain = w.brain;
    const s = w.spawn('trader',2,home.dock), crew = w.spawn('boarder',1,{ x:s.x+7,z:s.z });
    s.cargo = { kind:'trade', amount:1 }; s.tradeFrom = 0; s.crew = 1;
    w.brain = null;
    crew.helm = { v:{ k:'board',target:s.id }, by:'test' };
    for (let i=0;i<600 && s.faction===2;i++) w.step();
    expect(s.faction).toBe(1);
    w.brain = brain;
    const before = me.amber;
    w.order([s.id], q => ({ k:'dock', harbour:w.unloadPort(q)!.id, unload:true }));
    for (let i=0;i<1800;i++) w.step();
    expect(s.cargo).toBeNull();
    const sales = w.events.filter(e => e.k==='delivered' && e.ship===s.id);
    expect(sales).toMatchObject([{ what:'amber', amount:expect.any(Number) }]);
    expect(me.amber - before).toBeCloseTo((sales[0] as {amount:number}).amount,5);
    expect(s.orders).toEqual([{ k:'hold' }]);
  });
  test('a scout sees the whole box, then says so', () => {
    const { w, home } = start(), s = w.spawn('scout', 1, home.dock); let area = null;
    for (let a = 0; a < 12 && !area; a++) { const q = box(home.dock.x + Math.cos(a / 2) * 160, home.dock.z + Math.sin(a / 2) * 160, 40); if (w.unseen(1, s, { area: q, since: w.time })) area = q; }
    expect(area).not.toBeNull(); const since = w.time; s.orders = [{ k: 'scout', area: area!, since }];
    let done = false; for (let i = 0; i < 180 * 20 && !done; i++) { w.step(); done = w.events.splice(0).some((e) => e.k === 'scouted' && e.ship === s.id); }
    expect(done).toBe(true); expect(s.orders.length).toBe(0); expect(w.unseen(1, s, { area: area!, since })).toBeNull();
  });
  test('a hold empties bit by bit and nothing is lost', () => {
    const { w, me, home } = start(), s = w.fleet(1).find((q) => q.role === 'boat')!; for (const q of w.fleet(1)) if (q !== s) q.alive = false;
    s.x = home.dock.x; s.z = home.dock.z; s.cargo = { kind: 'amber', amount: 24 }; s.orders = [{ k: 'repair', harbour: home.id }]; const before = me.amber, seen = new Set<number>();
    let done = false; for (let i = 0; i < 60 * 20 && !done; i++) { w.step(); if (s.cargo) seen.add(Math.round(s.cargo.amount)); done = w.events.splice(0).some((e) => e.k === 'delivered' && e.ship === s.id); }
    expect(done).toBe(true); expect(seen.size).toBeGreaterThan(10); expect(me.amber - before).toBeCloseTo(24, 5); expect(s.cargo).toBeNull();
  });
  test('a merchant trades with the harbour it is sent to', () => {
    const { w, me, home } = start(); w.realms[1].explored.fill(1); const s = w.spawn('trader', 1, home.dock), to = w.harbours.filter((h) => h.faction === 0).sort((a, b) => Math.hypot(a.x - home.x, a.z - home.z) - Math.hypot(b.x - home.x, b.z - home.z))[0];
    s.orders = [{ k: 'trade', harbour: to.id }]; const before = me.earned; for (let i = 0; i < 400 * 20 && s.alive && me.earned === before; i++) w.step(); expect(me.earned).toBeGreaterThan(before); expect(s.orders[0]?.k).toBe('trade');
  });
  test('market, fortress and school sell what they say', () => {
    const { w, me, home } = start(); me.amber = 1000; expect(w.buyFood(1)).toBe(false); expect(w.canHire(1, home)).toBeTruthy(); expect(w.canChart(1)).toMatch(/School/);
    home.market = home.tower = home.school = 1; const fish = me.fish, men = home.garrison; expect(w.buyFood(1)).toBe(true); expect(me.fish).toBe(fish + World.FOOD.fish); expect(w.hire(1, home)).toBe(true); expect(home.garrison).toBeGreaterThan(men);
    const b = w.chart(1)!; expect(w.known(1, w.shoals.find((q) => q.x === b.x && q.z === b.z)!)).toBe(true); expect(me.amber).toBe(1000 - 90 - 60 - 80);
  });
});

test('raids keep pace with the fleet and stop once Gull Rock falls', () => {
  const r = new Runtime(), w = startMission(MISSIONS.find((q) => q.id === 'cyclades')!, r, 5), h = found(w), raids = () => w.ships.filter((s) => s.faction === 3).length;
  const alarms: string[] = [], run = (t: number) => { for (let i = 0; i < t * 20; i++) { w.step(); for (const e of w.events.splice(0)) if (e.k === 'alarm') alarms.push(e.text); } };
  for (let i = 0; i < 9; i++) { const q = w.spawn(i % 3 ? 'ram' : 'boarder', 1, w.map.nearestOpen({ x: h.dock.x + i * 14 - 50, z: h.dock.z + 30 }), 0); q.maxHull *= 4; q.hull = q.maxHull; }
  r.assign('standard-orders');
  run(760); expect(raids()).toBeGreaterThan(0); expect(alarms.filter((t) => /Gull Rock/.test(t)).length).toBeGreaterThan(0);
  w.harbours[1].faction = 1; run(100); const n = alarms.length; run(200); expect(alarms.length).toBe(n);
});
