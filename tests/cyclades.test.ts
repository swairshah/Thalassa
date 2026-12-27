import { expect, test } from 'vitest';
import { Runtime } from '../src/doctrine/runtime';
import { MISSIONS, startMission } from '../src/sim/missions';
import { BATCH, magazine } from '../src/sim/supplies';
import { forts } from '../src/sim/artillery';
import type { World } from '../src/sim/world';
import { CROSSINGS, GRAIN_FISH } from '../src/sim/cyclades';
import { found } from './settle';

const mission = MISSIONS.find(m => m.id === 'cyclades')!;
const start = () => startMission(mission,new Runtime(),7);
function until(w: World, condition: () => boolean, seconds = 180) {
  for (let n = 0; n < seconds*20 && !condition(); n++) w.step();
  expect(condition()).toBe(true);
}

test('the last shot silences Persian town towers but leaves the walls intact', () => {
  const w = start(), h = w.harbours[0], tower = forts(h)[0];
  h.shot = 1;
  w.spawn('ram',1,h.dock);
  w.realms[2].visible.fill(1);
  w['stepHarbour'](h);
  expect(h.shot).toBe(0);
  expect(w.enemyFort(h,tower.id)?.power).toBe(0);
  h.reload = 0;
  w['stepHarbour'](h);
  expect(w.projectiles).toHaveLength(1);
  expect(h.hp).toBe(h.maxHp);
});

test.each(['arrives','captured','sunk'])('Persian ammunition must cross the sea: %s', fate => {
  const w = start(), h = w.harbours[0], ship = w.fleet(2).find(s => s.role === 'trader')!;
  const stock = h.shot = magazine(h)-BATCH;
  until(w,() => ship.freight?.shot === BATCH);
  expect(ship.docked).toBe(true);
  expect(ship.berth?.b.harbour).not.toBe(h.id);
  expect(h.shot).toBe(stock);
  until(w,() => !ship.berth);
  if (fate === 'arrives') {
    until(w,() => h.shot === magazine(h));
    expect(ship.berth?.b.harbour).toBe(h.id);
    expect(ship.freight).toBeUndefined();
  } else {
    if (fate === 'captured') w['capture'](ship,w.spawn('boarder',1,ship));
    else w.damage(ship,ship.maxHull*2,0,0);
    for (let i=0; i<60; i++) w.step();
    expect(h.shot).toBe(stock);
    expect(w.cyclades!.supplyPort(ship)).toBeUndefined();
    if (fate === 'captured') expect(ship.freight?.shot).toBe(BATCH);
  }
});

function ready() {
  const w = start(), home = found(w), route = w.cyclades!;
  const s = w.fleet(1).find(s => s.role === 'trader')!;
  w.step();
  return {w,home,route,s};
}

test('dispatch requires an empty merchant docked at the home Town and pays once', () => {
  const {w,home,route,s} = ready();
  expect(route.dispatch(s)).toMatch(/Town/);
  home.hall = 1;
  s.freight = {shot:1};
  expect(route.dispatch(s)).toMatch(/empty/);
  delete s.freight;
  w.realms[1].fish = GRAIN_FISH-1;
  expect(route.dispatch(s)).toMatch(/fish/);
  w.realms[1].fish = 100;
  expect(route.dispatch(s)).toBeUndefined();
  expect(route.dispatch(s)).toMatch(/one/i);
  expect(w.realms[1].fish).toBe(100-GRAIN_FISH);
  w.order([s.id],() => ({k:'trade', harbour:2}));
  expect(s.orders.at(-1)).toMatchObject({k:'move',...route.gate});
  expect(w.canSettle(1,s,s)).toMatch(/Passage/);
  expect(w.unloadPort(s)).toBeUndefined();
  expect(w.offer(1,home,s.id)).toBeTypeOf('string');
});

test('Persia sails to the announced gate but needs sight to target the merchant', () => {
  const {w,home,route,s} = ready();
  home.hall = 1;
  expect(route.dispatch(s)).toBeUndefined();
  const scout = w.fleet(2).find(q => q.role === 'scout')!;
  until(w,() => scout.helm?.v.k === 'move' && scout.helm.v.x === route.gate!.x,2);
  expect(w.sees(2,s)).toBe(false);
  expect(scout.helm?.v).toMatchObject({k:'move',...route.gate});
  until(w,() => w.sees(2,s));
  until(w,() => scout.helm?.v.k === 'engage' && scout.helm.v.target === s.id,2);
});

test('a merchant can make three real crossings against a larger navy without taking a port', () => {
  const {w,home,route,s} = ready();
  home.hall = 1;
  w.realms[1].fish = CROSSINGS*GRAIN_FISH;
  // Keep the opposition elsewhere to isolate sailing, returning, and victory.
  const runtime = new Runtime();
  runtime.attach(w);
  for (let i=0; i<5; i++) w.spawn('ram',2,{x:-340+i*26,z:0});
  for (const ship of w.fleet(2)) ship.firePolicy = 'silent';
  for (let i=1; i<=CROSSINGS; i++) {
    expect(route.dispatch(s)).toBeUndefined();
    until(w,() => route.delivered === i);
    expect(s.grain).toBeFalsy();
    expect(s.alive).toBe(true);
    if (i === CROSSINGS) break;
    expect(mission.outcome(w)).toBeNull();
    until(w,() => s.docked && s.berth?.b.harbour === home.id);
  }
  expect(mission.outcome(w)).toMatchObject({won:true,text:expect.stringMatching(/grain/)});
  expect(w.fleet(2).length).toBeGreaterThan(w.fleet(1).length);
  expect(w.realms[1].fish).toBe(0);
},15000);

test('grapples, capture and losing the home port prevent delivery; recapture restores it', () => {
  const {w,home,route,s} = ready();
  home.hall = 1;
  expect(route.dispatch(s)).toBeUndefined();
  const foe = w.spawn('boarder',2,route.gate!);
  Object.assign(s,route.gate);
  foe.grapple = s.id;
  route.tick();
  expect(route.delivered).toBe(0);
  w['capture'](s,foe);
  route.tick();
  expect(route.delivered).toBe(0);
  expect(s.orders[0]).toMatchObject({k:'move',...w.harbours[0].dock});
  w['capture'](s,w.spawn('boarder',1,s));
  home.faction = 2;
  route.tick();
  expect(route.delivered).toBe(0);
  home.faction = 1;
  route.tick();
  route.tick();
  expect(route.delivered).toBe(1);
});

test('losing a shipment opens a replacement slot without erasing past deliveries', () => {
  const {w,home,route,s} = ready();
  home.hall = 1;
  route.delivered = 1;
  route.dispatch(s);
  w.damage(s,10000,0,0);
  route.tick();
  expect(route.convoy).toBeUndefined();
  expect(route.delivered).toBe(1);
});
