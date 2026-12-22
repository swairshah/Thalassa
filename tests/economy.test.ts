import { describe, expect, test } from 'vitest';
import { Runtime } from '../src/doctrine/runtime';
import { MISSIONS, startMission } from '../src/sim/missions';
import { BUILDINGS } from '../src/sim/defs';
import { guide } from '../src/ui/guide';

const game = () => { const r = new Runtime(), w = startMission(MISSIONS.find((m) => m.id === 'cyclades')!, r, 7); return { r, w, me: w.realms[1], home: w.harbours[0] }; };
const run = (w: ReturnType<typeof game>['w'], s: number) => { for (let i = 0; i < s * 20; i++) w.step(); };

describe('economy', () => {
  test('boats find and bring home fish and amber unaided', () => {
    const { w, me } = game(); const got = { fish: 0, amber: 0, gold: 0 };
    for (let i = 0; i < 180 * 20; i++) { w.step(); for (const e of w.events.splice(0)) if (e.k === 'delivered' && e.faction === 1) got[e.what] += e.amount; }
    expect(got.fish).toBeGreaterThan(20); expect(got.amber).toBeGreaterThan(20); expect(me.amber).toBeGreaterThanOrEqual(got.amber);
  });
  test('a boat sent to a bed by hand keeps working it', () => {
    const { w, me } = game(); const bed = w.shoals.find((s) => s.kind === 'amber')!, boat = w.fleet(1).find((s) => s.role === 'boat')!;
    w.order([boat.id], () => ({ k: 'fish', shoal: bed.id })); run(w, 240); expect(me.amber).toBeGreaterThan(40); expect(boat.orders[0]?.k).toBe('fish');
  });
  test('buildings take money, time and the right groundwork', () => {
    const { w, me, home } = game(); me.gold = 2000; me.amber = 500;
    expect(w.canRaise(1, home, 'workshop')).toMatch(/Shipyard/); expect(w.upgrade(1, home, 'workshop')).toBe(false);
    expect(w.canBuild(1, home, 'ram')).toMatch(/Shipyard/); expect(w.upgrade(1, home, 'yard')).toBe(true); expect(me.gold).toBe(1820); expect(home.yard).toBe(0);
    expect(w.upgrade(1, home, 'market')).toBe(false); run(w, BUILDINGS.yard.time + 1); expect(home.yard).toBe(1); expect(w.canBuild(1, home, 'ram')).toBeNull();
    const g = me.gold; w.upgrade(1, home, 'workshop'); w.cancelWorks(home); expect(me.gold).toBeCloseTo(g, 0); expect(home.workshop).toBe(0);
  });
  test('smithy upgrades and temple powers', () => {
    const { w, me, home } = game(); me.gold = 5000; me.amber = 500; expect(w.craft(1, 'armour')).toBe(false); expect(w.call(1, 'wrath', { x: 0, z: 0 })).toBe(false);
    home.smithy = home.war = 1; expect(w.craft(1, 'armour')).toBe(true); expect(me.craft.armour).toBe(1);
    const foe = w.spawn('ram', 2, { x: 60, z: 180 }, 0), pal = w.spawn('ram', 1, { x: 75, z: 185 }, 0), hull = foe.hull; expect(w.call(1, 'wrath', foe)).toBe(true);
    expect(foe.hull).toBeLessThan(hull); expect(pal.hull).toBe(pal.maxHull); expect(me.amber).toBe(400); expect(w.call(1, 'wrath', foe)).toBe(false);
  });
  test('doctrines can run the town', () => {
    const { r, w, me, home } = game(); me.gold = 3000; me.amber = 900; home.yard = home.smithy = home.war = 1;
    const d = r.define('mayor', `admiral(realm, { world }) { const home = realm.harbours[0]; if (!home.building) realm.upgrade(home, 'market'); realm.craft('speed'); realm.call('wind'); if (world.amber.length > 5) throw new Error('sees unexplored amber'); }`.replace(/^/, 'export default { ') + ' };');
    expect(d.error).toBeFalsy(); r.assign('mayor'); run(w, 20); expect(home.market).toBe(1); expect(me.craft.speed).toBeGreaterThan(0); expect(me.until.wind).toBeGreaterThan(0); expect(r.assignments.find((a) => a.doctrine.id === 'mayor')!.error).toBeFalsy();
  });
  test('the guide leads from fishing to the enemy capital', () => {
    const { w, me, home } = game(); const seen: string[] = [];
    for (let i = 0; i < 700 * 20 && !w.over; i++) {
      w.step(); if (i % 20) continue; const g = guide(w); if (g && seen.at(-1) !== g.title) seen.push(g.title); if (!g) continue;
      if (g.tab === 'buildings' && g.focus && !home.works) w.upgrade(1, home, g.focus as 'yard'); if (g.tab === 'ships' && !home.queue.length) w.build(1, home, g.focus as 'ram'); if (g.tab === 'smithy') w.craft(1, 'armour');
    }
    console.log(seen.join(' > '), '| gold', me.gold | 0, 'amber', me.amber | 0, 'time', w.time | 0); expect(seen).toContain('build a Workshop');
  });
});
