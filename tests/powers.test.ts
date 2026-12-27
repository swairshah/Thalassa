import { expect, test } from 'vitest';
import { Runtime } from '../src/doctrine/runtime';
import { battery, fit, forts, produce, weapon } from '../src/sim/artillery';
import { POWERS } from '../src/sim/defs';
import { MISSIONS, startMission } from '../src/sim/missions';
import type { Vec } from '../src/sim/types';

function battle() {
  const rt = new Runtime();
  const w = startMission(MISSIONS.find(m => m.id === 'salamis')!,rt,7);
  const h = w.harbours[0], realm = w.realms[1];
  const barge = w.fleet(1).find(s => s.role === 'bomber')!;
  const [tower, other] = forts(h);
  return {rt,w,h,realm,barge,tower,other};
}

test('War teaches Fire once, separately from casting it or building a ship', () => {
  const {w,h,realm} = battle();
  const before = realm.amber;
  h.war = 0;
  expect(w.learn(1,'fire')).toBe(false);
  expect(w.canBuild(1,h,'fire')).toMatch(/War/);
  h.war = 1;
  h.sea = 0;
  expect(w.learn(1,'wind')).toBe(false);
  expect(w.call(1,'fire',h)).toBe(false);
  expect(w.learn(1,'fire')).toBe(true);
  expect(w.learn(1,'fire')).toBe(false);
  expect(realm.amber).toBe(before-POWERS.fire.learn);
  expect(realm.until.fire).toBe(0);
  expect(w.build(1,h,'fire')).toBe(true);
});

test('Power of Fire boosts ship and fort stones at launch and restores prior ammunition', () => {
  const {w,h,realm,barge,tower} = battle();
  const target = w.spawn('ram',2,barge);
  realm.visible.fill(1);
  barge.guns = {by:'test',v:{k:'target',id:target.id}};
  barge.ammoClaim = {by:'test',v:'fire'};
  const fire = () => {
    w.projectiles.length = 0;
    target.x = barge.x+60; target.z = barge.z;
    barge.reload.fill(0);
    w['fire'](barge);
    target.x = tower.x+60; target.z = tower.z;
    battery(tower).mounts[0].ready = 0;
    w['defend'](h,tower);
    expect(w.projectiles).toHaveLength(2);
    return [...w.projectiles];
  };
  const ordinary = fire();
  expect(ordinary.map(p => p.kind)).toEqual(['stone','stone']);
  expect(w.learn(1,'fire')).toBe(true);
  const before = realm.amber;
  expect(w.call(1,'fire',h)).toBe(true);
  expect(w.call(1,'fire',h)).toBe(false);
  expect(realm.amber).toBe(before-POWERS.fire.amber);
  const burning = fire();
  burning.forEach((p,i) => expect(p).toMatchObject({kind:'stone',flaming:true,hull:ordinary[i].hull*1.5}));
  w.time = POWERS.fire.lasts;
  const stone = burning[1];
  stone.t = stone.dur;
  w['stepProjectiles']();
  expect(target.burning).toBeGreaterThan(0);
  expect(target.hull).toBeCloseTo(target.maxHull-stone.hull);
  const normal = fire();
  expect(normal[0].kind).toBe('fire');
  expect(normal[1]).toMatchObject({flaming:false,hull:ordinary[1].hull});
});

test('shield blocks projectiles only on the chosen ship, tower or town and expires', () => {
  const {w,h,realm,barge,tower,other} = battle();
  const enemy = w.spawn('bomber',2,{x:0,z:-400});
  const strike = (at: Vec, fort?: number) => {
    w['launch'](enemy,'stone',2,enemy.id,3,at.x,at.z,weapon(w,'stone',2),0,1,fort);
    w.projectiles[0].t = w.projectiles[0].dur;
    w['stepProjectiles']();
  };
  expect(w.learn(1,'shield')).toBe(true);
  const before = realm.amber;
  expect(w.call(1,'shield',enemy,{ship:enemy.id})).toBe(false);
  expect(w.call(1,'shield',h,{harbour:h.id,fort:-1})).toBe(false);
  expect(w.call(1,'shield',h)).toBe(false);
  expect(w.call(1,'shield',barge,{ship:barge.id})).toBe(true);
  expect(w.call(1,'shield',barge,{ship:barge.id})).toBe(false);
  strike(barge);
  expect(barge.hull).toBe(barge.maxHull);
  w.damage(barge,5,0,enemy.id);
  expect(barge.hull).toBe(barge.maxHull-5);
  const walls = h.hp;
  expect(w.call(1,'shield',tower,{harbour:h.id,fort:tower.id})).toBe(true);
  strike(tower,tower.id);
  expect(h.hp).toBe(walls);
  strike(other,other.id);
  expect(h.hp).toBeLessThan(walls);
  const damaged = h.hp;
  expect(w.call(1,'shield',h,{harbour:h.id})).toBe(true);
  expect(realm.amber).toBe(before-3*POWERS.shield.amber);
  strike(h);
  expect(h.hp).toBe(damaged);
  w.time = POWERS.shield.lasts;
  strike(h);
  expect(h.hp).toBeLessThan(damaged);
  strike(barge);
  expect(barge.hull).toBeLessThan(barge.maxHull-5);
  strike(tower,tower.id);
  expect(tower.fortHp).toBeDefined();
});

test('Workshop speed levels improve current, future and formation sailing, but not the enemy', () => {
  const {w,h,realm} = battle();
  const first = w.spawn('ram',1,{x:-410,z:50});
  h.workshop = 0;
  expect(w.canCraft(1,'speed')).toMatch(/Workshop/);
  h.workshop = 1; h.smithy = 0;
  const before = realm.amber;
  expect(w.craft(1,'speed')).toBe(true);
  expect(realm.amber).toBe(before-180);
  w.wind.strength = 0;
  const second = w.spawn('ram',1,{x:-410,z:-100});
  second.speedCap = second.cls.speed;
  const foe = w.spawn('ram',2,{x:-410,z:-250});
  for (const s of [first,second,foe]) {
    s.helm = {by:'test',v:{k:'steer',heading:0,throttle:1}};
    for (let i=0; i<80; i++) w['stepShip'](s);
    expect(s.speed).toBeCloseTo(s.cls.speed*(s.faction === 1 ? 1.06 : 1));
  }
  expect(w.craft(1,'speed')).toBe(true);
  expect(w.craft(1,'speed')).toBe(true);
  expect(w.speedFactor(1)).toBeCloseTo(1.18);
  expect(w.craft(1,'speed')).toBe(false);
});

test('Workshop research applies to existing and future hulls and unlocks siege equipment', () => {
  const {w,h,realm,barge,tower} = battle();
  expect(w.canBuild(1,h,'siege')).toMatch(/Siegecraft/);
  expect(produce(w,h,'heavy')).toMatch(/Siegecraft/);
  expect(fit(w,h,tower,'heavy')).toMatch(/Siegecraft/);
  const before = realm.amber;
  expect(w.craft(1,'siegecraft')).toBe(true);
  expect(w.craft(1,'siegecraft')).toBe(false);
  expect(realm.amber).toBe(before-480);
  expect(w.canBuild(1,h,'siege')).toBeNull();
  expect(produce(w,h,'heavy')).toBeUndefined();
  expect(w.craft(1,'armour')).toBe(true);
  const ram = w.fleet(1).find(s => s.role === 'ram')!;
  const strength = w.ramPower(ram,barge);
  expect(w.craft(1,'ram')).toBe(true);
  expect(w.ramPower(ram,barge)).toBeGreaterThan(strength);
  for (const s of [barge,w.spawn('ram',1,h.dock)]) {
    w.damage(s,100,0,0);
    expect(s.hull).toBeCloseTo(s.maxHull-89);
  }
});

test('doctrines can learn and shield a specific friendly ship and tower', () => {
  const {w,rt,tower} = battle();
  rt.define('ward', `export default {admiral(realm,{world}) {
    if (realm.learned('shield') || !realm.learn('shield')) return;
    const h = realm.harbours[0];
    realm.call('shield',world.fleet[0]);
    realm.call('shield',h,h.forts[0]);
  }}`);
  rt.assign('ward');
  for (let i=0;i<20;i++) w.step();
  expect(w.fleet(1)[0].shieldUntil).toBeGreaterThan(w.time);
  expect(tower.shieldUntil).toBeGreaterThan(w.time);
});
