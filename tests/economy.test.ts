import { describe, expect, test } from 'vitest';
import { Runtime } from '../src/doctrine/runtime';
import { MISSIONS, startMission } from '../src/sim/missions';
import { BUILDINGS } from '../src/sim/defs';
import { found } from './settle';
import { guide } from '../src/ui/guide';

const game = () => { const r = new Runtime(), w = startMission(MISSIONS.find((m) => m.id === 'cyclades')!, r, 7); found(w); return { r, w, me: w.realms[1], home: w.harbours.at(-1)! }; };
const run = (w: ReturnType<typeof game>['w'], s: number) => { for (let i = 0; i < s * 20; i++) w.step(); };

describe('economy', () => {
  test('markets do not generate resources while ships wait', () => {
    const { w, home, me } = game();
    home.market = 3;
    const { amber, fish, earned } = me;
    run(w,60);
    expect(me).toMatchObject({amber,fish,earned});
  });
  test('a sale rechecks range and ownership and retires a nearby ship only once', () => {
    const { w, home, me } = game();
    const s = w.spawn('ram',1,home.dock);
    const {amber,fish,lost} = me;
    expect(w.sell(1,home,s.id)).toMatch(/Market/);
    home.market = 1;
    expect(w.offer(1,home,s.id)).toEqual({amber:140,fish:45});
    s.x += 100;
    expect(w.sell(1,home,s.id)).toMatch(/Bring/);
    s.x -= 100;
    s.faction = 2;
    expect(w.sell(1,home,s.id)).toMatch(/Cannot/);
    s.faction = 1;
    expect(w.sell(1,home,s.id)).toEqual({amber:140,fish:45});
    expect(w.get(s.id)).toBeUndefined();
    expect(w.ships).not.toContain(s);
    expect(w.sell(1,home,s.id)).toMatch(/Cannot/);
    expect(me).toMatchObject({amber:amber+140,fish:fish+45,lost});
  });
  test('cargo and arms must be unloaded; weapon sales pay the local stores', () => {
    const { w, home, me } = game();
    const s = w.spawn('trader',1,home.dock);
    const amber = me.amber;
    home.market = 2;
    home.stores = {amber:0,fish:0};
    s.freight = {shot:1};
    expect(w.sell(1,home,s.id)).toMatch(/Unload/);
    s.freight = undefined;
    s.cargo = {kind:'trade',amount:1};
    expect(w.sell(1,home,s.id)).toMatch(/Unload/);
    s.cargo = null;
    s.machines = ['ballista'];
    expect(w.sell(1,home,s.id)).toMatch(/Unload/);
    expect(w.get(s.id)).toBe(s);
    s.machines = [];
    s.refit = {gear:'catapult',t:3};
    expect(w.sell(1,home,s.id)).toMatch(/refitting/);
    s.refit = null;
    const enemy = w.spawn('boarder',2,home.dock);
    enemy.grapple = s.id;
    expect(w.sell(1,home,s.id)).toMatch(/boarding/);
    enemy.grapple = 0;
    s.grapple = enemy.id;
    expect(w.sell(1,home,s.id)).toMatch(/boarding/);
    home.arsenal = {ballista:1};
    expect(w.sell(1,home,'ballista')).toEqual({amber:42,fish:0});
    expect(w.sell(1,home,'ballista')).toMatch(/stock/);
    expect(home.stores.amber).toBe(42);
    expect(me.amber).toBe(amber);
  });
  test.each(['lessons','cyclades'])('%s starts with enough for a shipyard and trireme, with an exact queue refund', id => {
    const w = startMission(MISSIONS.find(m => m.id === id)!,new Runtime(),7);
    const home = found(w), funds = w.stock(home);
    expect(w.upgrade(1,home,'yard')).toBe(true);
    run(w,BUILDINGS.yard.time+1);
    const { amber,fish } = funds;
    expect(w.build(1,home,'ram')).toBe(true);
    expect(funds.amber).toBeCloseTo(amber-280);
    expect(funds.fish).toBeCloseTo(fish-90);
    w.cancelBuild(home,0);
    expect(funds).toMatchObject({ amber,fish });
  });
  test('opt-in Merchant Routine finds and brings home fish and amber', () => {
    const { r, w, me } = game(); r.assign('merchant-routine'); const got = { fish: 0, amber: 0 };
    for (let i = 0; i < 180 * 20; i++) { w.step(); for (const e of w.events.splice(0)) if (e.k === 'delivered' && e.faction === 1) got[e.what] += e.amount; }
    expect(got.fish).toBeGreaterThan(20); expect(got.amber).toBeGreaterThan(20); expect(me.amber).toBeGreaterThanOrEqual(got.amber);
  });
  test('a boat sent to a bed by hand keeps working it', () => {
    const { w, me } = game(); const bed = w.shoals.find((s) => s.kind === 'amber')!, boat = w.fleet(1).find((s) => s.role === 'boat')!;
    w.order([boat.id], () => ({ k: 'fish', shoal: bed.id })); run(w, 240); expect(me.amber).toBeGreaterThan(40); expect(boat.orders[0]?.k).toBe('fish');
  });
  test('buildings take money, time and the right groundwork', () => {
    const { w, me, home } = game(); me.amber = 2000;
    expect(w.canRaise(1, home, 'workshop')).toMatch(/Shipyard/); expect(w.upgrade(1, home, 'workshop')).toBe(false);
    expect(w.canBuild(1, home, 'ram')).toMatch(/Shipyard/); expect(w.upgrade(1, home, 'yard')).toBe(true); expect(me.amber).toBe(1820); expect(home.yard).toBe(0);
    expect(w.upgrade(1, home, 'market')).toBe(false); run(w, BUILDINGS.yard.time + 1); expect(home.yard).toBe(1); expect(w.canBuild(1, home, 'ram')).toBeNull();
    const g = me.amber; w.upgrade(1, home, 'workshop'); w.cancelWorks(home); expect(me.amber).toBeCloseTo(g, 0); expect(home.workshop).toBe(0);
  });
  test('workshop upgrades and temple powers', () => {
    const { w, me, home } = game(); me.amber = 5000; expect(w.craft(1, 'armour')).toBe(false); expect(w.call(1, 'wrath', { x: 0, z: 0 })).toBe(false);
    home.workshop = home.sea = 1; expect(w.learn(1,'wrath')).toBe(true); expect(w.craft(1, 'armour')).toBe(true); expect(me.craft.armour).toBe(1);
    const foe = w.spawn('ram', 2, { x: 60, z: 180 }, 0), pal = w.spawn('ram', 1, { x: 75, z: 185 }, 0), hull = foe.hull; expect(w.call(1, 'wrath', foe)).toBe(true);
    expect(foe.hull).toBeLessThan(hull); expect(pal.hull).toBe(pal.maxHull); expect(me.amber).toBe(5000 - 220 - 270 - 60); expect(w.call(1, 'wrath', foe)).toBe(false);
  });
  test('doctrines can run the town', () => {
    const { r, w, me, home } = game(); me.amber = 3000; home.yard = home.workshop = home.sea = 1;
    const d = r.define('mayor', `admiral(realm, { world }) { const home = realm.harbours[0]; if (!home.building) realm.upgrade(home, 'market'); realm.craft('speed'); realm.learn('wind'); realm.call('wind'); if (world.amber.length > 5) throw new Error('sees unexplored amber'); }`.replace(/^/, 'export default { ') + ' };');
    expect(d.error).toBeFalsy(); r.assign('mayor'); run(w, 20); expect(home.market).toBe(1); expect(me.craft.speed).toBeGreaterThan(0); expect(me.until.wind).toBeGreaterThan(0); expect(r.assignments.find((a) => a.doctrine.id === 'mayor')!.error).toBeFalsy();
  });
  test('the guide leads from fishing to the enemy capital', () => {
    const { w, me, home } = game(); const seen: string[] = [];
    for (let i = 0; i < 700 * 20 && !w.over; i++) {
      w.step(); if (i % 20) continue; const g = guide(w); if (g && seen.at(-1) !== g.title) seen.push(g.title); if (!g) continue;
      if (g.ship) w.order([g.ship], () => ({ k: 'fish', shoal: w.shoals.find((s) => s.kind === (w.fleet(1).some((s) => s.orders[0]?.k === 'fish') ? 'amber' : 'fish'))!.id }));
      for (const s of w.fleet(1)) if (!s.orders.length && s.role !== 'boat') {
        if (s.role === 'trader') s.orders = [{ k: 'trade', harbour: 2 }];
        else s.orders = [{ k: 'move', ...w.map.nearestOpen({ x: home.dock.x + 40, z: home.dock.z + (s.id % 5 - 2) * 20 }) }, { k: 'hold' }];
      }
      if (g.tab === 'buildings' && g.focus && !home.works) w.upgrade(1, home, g.focus as 'yard'); if (g.tab === 'ships' && !home.queue.length) w.build(1, home, g.focus as 'ram'); if (g.tab === 'workshop') w.craft(1, 'armour');
    }
    console.log(seen.join(' > '), '| amber', me.amber | 0, 'time', w.time | 0); expect(seen).toContain('build a Workshop');
  });
});

describe('towns, weapons and colonies', () => {
  const start = () => { const w = startMission(MISSIONS.find((m) => m.id === 'cyclades')!, new Runtime(), 7); found(w); w.realms[1].amber = 5000; w.realms[1].explored.fill(1); return w; };
  test('needs a town before a temple', () => { const w = start(), h = w.harbours.at(-1)!; h.workshop = 1; expect(w.canRaise(1, h, 'sea')).toMatch(/town/); expect(w.upgrade(1, h, 'hall')).toBe(true); h.works!.t = 0.01; w.step(); expect(h.hall).toBe(1); expect(w.canRaise(1, h, 'sea')).toBeNull(); });
  test('rejects bad ground and keeps the money', () => { const w = start(), h = w.harbours.at(-1)!, g = w.realms[1].amber; expect(w.upgrade(1, h, 'market', { x: 0, z: 0 })).toBe(false); expect(w.realms[1].amber).toBe(g); });
  test('fits a catapult at the quay', () => { const w = start(), h = w.harbours.at(-1)!; h.workshop = 1; const s = w.spawn('ram', 1, h.dock); expect(w.fit(1, s, 'catapult')).toBe(true); for (let i = 0; i < 600 && !s.gear; i++) w.step(); expect(s.gear).toBe('catapult'); expect(w.arms(s).length).toBe(2); });
  test('a boat founds a settlement', () => { const w = start(), n = w.harbours.length, b = w.fleet(1).find((s) => s.role === 'boat')!; let p = null; for (let x = -450; x < 450 && !p; x += 8) for (let z = -450; z < 450 && !p; z += 8) if (!w.canSettle(1, b, { x, z }) && Math.hypot(x - b.x, z - b.z) < 330) p = { x, z }; expect(p).not.toBeNull(); b.orders = [{ k: 'settle', ...p! }]; for (let i = 0; i < 4000 && w.harbours.length === n; i++) w.step(); expect(w.harbours.length).toBe(n + 1); expect(w.canRaise(1, w.harbours[n], 'market')).toBeNull(); expect(w.upgrade(1, w.harbours[n], 'market')).toBe(true); });
});
