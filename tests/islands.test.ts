import { expect, test } from 'vitest';
import { Runtime } from '../src/doctrine/runtime';
import { MISSIONS, startMission } from '../src/sim/missions';
import { found } from './settle';
import { passage } from '../src/sim/passage';
import { dist, type Ship, type Harbour } from '../src/sim/types';
import { BATCH, dockedAt, lowStock, magazine, makeShot, transfer } from '../src/sim/supplies';
import { DT, type World } from '../src/sim/world';
import * as A from '../src/sim/artillery';

function game() {
  const w = startMission(passage, new Runtime());
  w.step();
  return w;
}
function run(w: World, seconds: number, stop = () => false) {
  for (let i = 0; i < seconds / DT && !stop(); i++) w.step();
}

test('both channels have charted offshore resources, reachable after Paros runs out', () => {
  const w = game(), home = w.harbours[0];
  for (const b of w.shoals.slice(0, 2)) b.fish = 0;
  for (const north of [true, false]) for (const kind of ['fish','amber']) {
    const bed = w.shoals.find(b => b.kind === kind && (b.z < 0) === north && b.fish && b.x < 100)!;
    expect(w.known(1, bed)).toBe(true);
    expect(dist(home, bed)).toBeGreaterThan(150);
    expect(w.map.joined(home.dock, bed)).toBe(true);
    if (kind === 'amber') expect(w.map.h(bed.x, bed.z)).toBeGreaterThan(0);
  }
});

test.each(['fish','amber'])('last partial load of offshore %s returns and the job stops', kind => {
  const w = game(), boat = w.fleet(1).find(s => s.role === 'boat')!;
  const bed = w.shoals.find(b => b.x > -150 && b.z > 0 && b.kind === kind)!;
  for (const e of w.ships) if (e.faction !== 1) e.alive = false;
  bed.fish = 115;
  w.order([boat.id], () => ({ k: 'fish', shoal: bed.id }));
  run(w, 300, () => !boat.orders.length);
  expect(bed.fish).toBe(0);
  expect(boat.cargo).toBeNull();
  expect(boat.orders).toHaveLength(0);
  expect(w.events).toContainEqual(expect.objectContaining({ k: 'delivered', ship: boat.id, what: kind, amount: 115 }));
});

const west = { x: -90, z: -6 };
test.each(['fish','amber'])('an escorted expedition can land remote %s in Delos', kind => {
  const w = game(), h = colonize(w, false), p = w.passage!;
  const boat = w.fleet(1).find(s => s.role === 'boat' && !s.berth)!;
  const bed = w.shoals.find(b => b.kind === kind && b.x > -150 && (b.z < 0) === (kind === 'fish'))!;
  expect(p.patrolRisk(bed)).toMatch(/patrol/);
  w.order([boat.id], () => ({ k:'fish', shoal:bed.id }));
  const guard = p.escortFor(boat).idle!;
  expect(guard).toBeDefined();
  w.order([guard.id], () => ({ k:'escort', target:boat.id }));
  run(w, 240, () => !!h.stores?.[bed.kind] || !boat.alive || boat.faction !== 1);
  expect(h.stores?.[bed.kind]).toBeGreaterThan(0);
});
function colonize(w: World, fort: boolean) {
  const ship = w.fleet(1).find(s => s.role === 'boat')!;
  expect(w.canSettle(1, ship, west, fort)).toBeNull();
  w.order([ship.id], () => ({ k: 'settle', ...west, fort }));
  run(w, 100, () => w.harbours.length > 3);
  expect(w.harbours).toHaveLength(4);
  expect(w.get(ship.id)).toBe(ship);
  expect(ship.alive).toBe(true);
  expect(ship.orders[0]?.k).toBe('hold');
  return w.harbours[3];
}
test.each([true, false])('a civilian hull can found an overseas base, fort=%s', fort => {
  const w = game(), base = colonize(w, fort);
  expect(w.realms[1].amber).toBe(1800 - (fort ? 600 : 500));
  expect(w.berths(base).length).toBeGreaterThan(0);
  expect(w.port(1, base.dock)).toBe(fort ? w.harbours[0] : base);
  expect(base.tower).toBe(Number(fort));
  if (fort) expect(w.canRaise(1, base, 'hall')).toMatch(/standalone/);
  else expect(w.canRaise(1, base, 'hall')).toBeNull();
  expect(w.canSettle(1, w.passage!.grain[0], west)).toMatch(/grain/i);
});

test('overseas Shipyard can precede Town and refunds both sources', () => {
  const w = game(), h = colonize(w, false), home = w.realms[1];
  h.stores!.amber = 100;
  const before = home.amber;
  expect(w.upgrade(1,h,'yard')).toBe(true);
  expect(h.stores!.amber).toBe(0);
  expect(home.amber).toBe(before - 300);
  w.cancelWorks(h);
  expect(h.stores!.amber).toBe(100);
  expect(home.amber).toBe(before);
});

test('only explicit merchant conversion spends the hull', () => {
  const w = game(), s = w.spawn('trader',1,w.harbours[0].dock,0);
  expect(w.settle(1,s,west,true,true)).toBe(false);
  expect(w.settle(1,s,west,false,true)).toBe(true);
  expect(s.alive).toBe(false);
  expect(w.realms[1].amber).toBe(1400);
});

function dock(w: World, s: Ship, h: Harbour) {
  w.order([s.id], () => ({ k:'dock', harbour:h.id }));
  run(w, 180, () => !s.alive || dockedAt(w, s) === h);
  expect(s.alive, `${s.name} sank en route to ${h.name}`).toBe(true);
  expect(dockedAt(w, s)?.id, `${s.name} at ${s.x},${s.z}`).toBe(h.id);
}

test('load mixed stores, sail to a settlement, unload part and spend locally', () => {
  const w = game(), base = colonize(w, false), home = w.harbours[0];
  w.treasures = [];
  const ship = w.fleet(1).find(s => s.role === 'boat')!;
  expect(transfer(w, ship, home, 'amber', true, 100)).toBe(0);
  dock(w, ship, home);
  const before = w.realms[1].amber;
  expect(transfer(w, ship, home, 'amber', true, 340)).toBe(340);
  expect(transfer(w, ship, home, 'fish', true, 100)).toBe(60);
  expect(transfer(w, ship, home, 'fish', true, 1)).toBe(0);
  expect(transfer(w, ship, base, 'amber', false, 100)).toBe(0);
  dock(w, ship, base);
  run(w, 6);
  expect(base.stores?.amber).toBe(0);
  expect(transfer(w, ship, base, 'amber', false, 210)).toBe(210);
  expect(transfer(w, ship, base, 'fish', false, 500)).toBe(60);
  expect(w.upgrade(1, base, 'moorage')).toBe(true);
  expect(base.stores).toEqual({ amber:10, fish:60, gold:0 });
  w.cancelWorks(base);
  expect(transfer(w, ship, base, 'amber', true, 999)).toBe(210);
  expect(ship.freight?.amber).toBe(340);
  expect(w.realms[1].amber).toBe(before - 340);
  expect(w.realms[1].fish).toBe(540);
  expect(transfer(w, ship, base, 'fish', true, -1)).toBe(0);
  base.faction = 2;
  expect(transfer(w, ship, base, 'fish', true, 60)).toBe(0);
});

test('manual dock preserves the catch until the player unloads; sealed grain cannot be traded', () => {
  const w = game(), home = w.harbours[0], boat = w.fleet(1).find(s => s.role === 'boat')!;
  boat.cargo = {kind:'fish',amount:100};
  dock(w, boat, home);
  run(w, 5);
  expect(transfer(w, boat, home, 'fish', false, 10)).toBe(10);
  expect(boat.cargo?.amount).toBe(90);
  expect(w.realms[1].fish).toBe(610);
  const merchant = w.passage!.grain[0];
  dock(w, merchant, home);
  expect(transfer(w, merchant, home, 'fish', true, 10)).toBe(0);
});

test('gold and a partial catch share hold capacity without becoming trade contracts', () => {
  const w = startMission(MISSIONS.find(m => m.id === 'cyclades')!, new Runtime(), 7);
  const home = found(w), boat = w.fleet(1).find(s => s.role === 'boat')!;
  boat.cargo = {kind:'amber', amount:5.25};
  dock(w,boat,home);
  const { gold, amber } = w.stock(home);
  const n = Math.floor(w.hold(boat) - 5.25);
  expect(transfer(w,boat,home,'gold',true,100)).toBe(n);
  expect(transfer(w,boat,home,'amber',false,10)).toBe(5.25);
  expect(transfer(w,boat,home,'gold',false,100)).toBe(n);
  expect(boat.cargo).toBeNull();
  expect(boat.freight).toBeUndefined();
  expect(w.stock(home).gold).toBeCloseTo(gold);
  expect(w.stock(home).amber).toBeCloseTo(amber + 5.25);
});

test('an isolated fort only fires delivered rounds, and the same boat can reload', () => {
  const w = game(), home = w.harbours[0], cap = w.fleetCap(1);
  for (const e of w.ships) if (e.faction !== 1) e.alive = false;
  const fort = colonize(w, true), ship = w.fleet(1).find(s => s.role === 'boat')!;
  expect(w.fleetCap(1)).toBe(cap);
  expect(w.canBuild(1,fort,'boat')).toMatch(/fort/i);
  expect(makeShot(w,fort)).toBe(false);
  expect(A.service(w,fort,'replenish')).toMatch(/ship/);
  dock(w,ship,home);
  expect(transfer(w,ship,home,'shot',true,12)).toBe(0);
  const amber = w.realms[1].amber;
  expect(makeShot(w,home)).toBe(true);
  expect(w.realms[1].amber).toBe(amber - 60);
  expect(transfer(w,ship,home,'shot',true,2)).toBe(2);
  dock(w,ship,fort);
  const enemy = w.spawn('trader',2, w.map.nearestOpen({x:fort.dock.x - 36,z:fort.dock.z}));
  enemy.orders = [{k:'hold'}];
  expect(dist(enemy,fort)).toBeLessThan(90);
  run(w,7);
  expect(fort.reload).toBeLessThanOrEqual(0);
  expect(transfer(w,ship,fort,'shot',false,12)).toBe(2);
  expect(ship.freight).toBeUndefined();
  const reload = A.weapon(w,'stone').reload;
  run(w,reload+1);
  expect(fort.shot).toBe(0);
  expect(fort.reload).toBeGreaterThan(0);
  run(w,reload+1);
  expect(fort.reload).toBeLessThanOrEqual(0);
  expect(enemy.alive).toBe(true);
  enemy.alive = false;
  dock(w,ship,home);
  expect(transfer(w,ship,home,'shot',true,BATCH)).toBe(BATCH - 2);
  expect(home.shot).toBe(0);
  expect(A.service(w,fort,'replenish')).toBeUndefined();
  expect(fort.shot).toBe(BATCH);
});

test.each([true,false])('town strengthens local forts, town first=%s', townFirst => {
  const w = game(), h = w.harbours[0];
  const raise = (b: 'tower'|'hall') => {
    expect(w.upgrade(1,h,b)).toBe(true);
    run(w,40,()=>!h.works);
  };
  raise(townFirst ? 'hall' : 'tower');
  const hp = h.maxHp;
  raise(townFirst ? 'tower' : 'hall');
  const p = A.forts(h)[0];
  expect(A.battery(p).size).toBe(1);
  expect(h.maxHp-hp).toBe(townFirst ? 1500 : 600);
  expect(magazine(h)).toBe(36);
  h.shot = 9;
  h.hp -= 400;
  expect(lowStock(h)).toBe(true);
  const funds = w.realms[1].amber;
  expect(A.service(w,h,'repair')).toBeUndefined();
  expect(h.hp).toBe(h.maxHp);
  expect(A.service(w,h,'repair')).toBeTruthy();
  expect(A.service(w,h,'replenish')).toBeUndefined();
  expect(w.realms[1].amber).toBe(funds-160-60);
  expect(lowStock(h)).toBe(false);
  w.realms[1].amber = 0;
  expect(A.service(w,h,'replenish')).toBeTruthy();
  expect(h.shot).toBe(21);
});

test('Workshop upgrades existing weapons by class, independently of other factions', () => {
  const w = game(), h = w.harbours[0], r = w.realms[1];
  const ship = w.spawn('scout',1,h.dock);
  const base = w.arms(ship), heavy = A.weapon(w,'ballista'), cost = r.amber;
  expect(A.research(w,h,'light','range')).toBeTruthy();
  h.workshop = 1;
  for (const stat of A.improvements) expect(A.research(w,h,'light',stat)).toBeUndefined();
  expect(r.amber).toBe(cost - 600);
  expect(w.arms(ship)[0].range).toBeGreaterThan(base[0].range);
  expect(w.arms(ship)[0].reload).toBeLessThan(base[0].reload);
  expect(w.arms(ship)[0].hull).toBeGreaterThan(base[0].hull);
  expect(w.arms(ship)[1]).toEqual(base[1]);
  expect(A.weapon(w,'stone').hull).toBeGreaterThan(A.weapon(w,'stone',2).hull);
  expect(A.weapon(w,'ballista')).toEqual(heavy);
  r.amber = 0;
  expect(A.research(w,h,'heavy','range')).toBeTruthy();
  expect(A.weapon(w,'ballista')).toEqual(heavy);
});

test('city stock arms a loaded merchant founding a fort on another island', () => {
  const w = game(), h = w.harbours[0];
  w.treasures.length = 0;
  for (const e of w.ships) if (e.faction !== 1) e.alive = false;
  const s = w.spawn('trader',1,h.dock);
  h.yard = 0;
  expect(w.canSettle(1,s,west,true)).toBeNull();
  h.workshop = h.yard = 1;
  const funds = w.realms[1].amber;
  for (const m of ['ballista','bow'] as const) expect(A.produce(w,h,m)).toBeUndefined();
  expect(h.arsenal).toEqual({ballista:1,bow:1});
  expect(A.pack(w,s,'ballista',true)).toBeTruthy();
  dock(w,s,h);
  for (const m of ['ballista','bow'] as const) expect(A.pack(w,s,m,true)).toBeUndefined();
  expect(A.pack(w,s,'bow',true)).toBeTruthy();
  expect(w.realms[1].amber).toBe(funds-120);
  expect(makeShot(w,h)).toBe(true);
  expect(transfer(w,s,h,'shot',true,12)).toBe(12);
  w.order([s.id], () => ({ k:'settle', ...west, fort:true }));
  run(w,120,() => w.harbours.length > 3);
  const fort = w.harbours[3];
  expect(fort?.outpost).toBe(true);
  run(w,1);
  expect(dockedAt(w,s)?.id).toBe(fort.id);
  const p = A.forts(fort)[0];
  expect(A.unload(w,s,'ballista')).toBeUndefined();
  expect(A.fit(w,fort,p,'ballista','stock')).toBeUndefined();
  expect(A.fit(w,fort,p,'bow',s)).toBeUndefined();
  expect(A.free(A.battery(p))).toBe(0);
  expect(transfer(w,s,fort,'shot',false,12)).toBe(12);
  expect(s.machines).toEqual([]);
  expect(fort.shot).toBe(12);
  expect(w.realms[1].amber).toBe(funds-120-60-600);
});

test('paid weapon orders leave stored weapons untouched', () => {
  const w = game(), h = w.harbours[0], s = w.fleet(1)[0];
  h.workshop = 1;
  w.upgrade(1,h,'tower');
  run(w,40,()=>!h.works);
  dock(w,s,h);
  const p = A.forts(h)[0];
  expect(A.produce(w,h,'bow')).toBeUndefined();
  const funds = w.realms[1].amber;
  expect(A.pack(w,s,'bow')).toBeUndefined();
  expect(A.fit(w,h,p,'bow')).toBeUndefined();
  expect(h.arsenal?.bow).toBe(1);
  expect(w.realms[1].amber).toBe(funds-100);
  expect(A.fit(w,h,p,'bow','stock')).toBeUndefined();
  expect(A.fit(w,h,p,'bow','stock')).toBeTruthy();
  expect(w.realms[1].amber).toBe(funds-100);
});

test('a delivered ballista takes two spaces, cannot be duplicated, and shares the home allowance', () => {
  const w = game(), home = w.harbours[0];
  for (const e of w.ships) if (e.faction !== 1) e.alive = false;
  const fort = colonize(w,true), p = A.forts(fort)[0], b = A.battery(p);
  const ship = w.fleet(1).find(s => s.role === 'boat')!;
  home.workshop = 1;
  dock(w,ship,home);
  const amber = w.realms[1].amber;
  expect(A.pack(w,ship,'ballista')).toBeUndefined();
  expect(w.realms[1].amber).toBe(amber - 70);
  expect(A.fit(w,fort,p,'ballista',ship)).toBeTruthy();
  dock(w,ship,fort);
  expect(A.fit(w,fort,p,'ballista',ship)).toBeUndefined();
  expect(A.fit(w,fort,p,'ballista',ship)).toBeTruthy();
  expect(A.free(b)).toBe(1);
  expect(A.allowance(w,home)).toBe(1);
  expect(A.expand(w,fort,p)).toBeUndefined();
  expect(A.free(b)).toBe(2);
  expect(A.allowance(w,home)).toBe(2);
  expect(fort.maxHp).toBe(1500);
});

test('fort prefers the marked target, respects the blind spot and returns to nearest after expiry', () => {
  const w = game();
  for (const e of w.ships) if (e.faction !== 1) e.alive = false;
  const h = colonize(w,true), p = A.forts(h)[0], b = A.battery(p);
  const target = (d: number) => w.spawn('trader',2,{x:p.x + Math.sin(h.dir)*d,z:p.z + Math.cos(h.dir)*d});
  const near = target(55), far = target(90);
  run(w,1);
  expect(A.focus(w,h,p,far)).toBeUndefined();
  b.mounts.push({model:'ballista',ready:0});
  h.shot = 2;
  w.step();
  const shots = () => w.projectiles.filter(q => q.from === -1-h.id).map(q => q.target);
  expect(shots()).toEqual([far.id,far.id]);
  run(w,4);
  expect(A.focus(w,h,p,near)).toBeUndefined();
  b.mounts.forEach(m => m.ready = 0);
  h.shot = 2;
  w.step();
  expect(shots()).toEqual([near.id,far.id]);
  expect(A.focus(w,h,p,far)).toBeUndefined();
  run(w,A.focusTime+1);
  expect(b.focus).toBeUndefined();
  h.shot = 1;
  w.step();
  expect(shots()).toEqual([near.id]);
});
