import { test, expect } from 'vitest';
import { Runtime } from '../src/doctrine/runtime';
import { startMission } from '../src/sim/missions';
import { passage } from '../src/sim/passage';
import { dist, wrap, type Role } from '../src/sim/types';
import { World } from '../src/sim/world';

test.each([0,3])('a healthy Scout opens the gap against a sprinting Trireme with %i speed upgrades', level => {
  const w = new World({seed:1,islands:[],harbours:[]});
  new Runtime().attach(w);
  const ram = w.spawn('ram',1,{x:0,z:-80}), scout = w.spawn('scout',2,{x:0,z:-42});
  ram.firePolicy = scout.firePolicy = 'silent';
  w.realms[1].craft.speed = level;
  w.order([ram.id],()=>({k:'ram',target:scout.id}));
  w.order([scout.id],()=>({k:'move',x:0,z:400}));
  let sprint = false;
  for (let i=0;i<220;i++) {
    w.step();
    sprint ||= ram.sprinting;
    expect(ram.speed).toBeLessThanOrEqual(scout.speed+1e-6);
  }
  expect(sprint).toBe(true);
  expect(dist(ram,scout)).toBeGreaterThan(45);
  expect(w.events.some(e=>e.k==='ram')).toBe(false);
});

test('a Trireme can intercept a faster Scout crossing its bow', () => {
  const w = new World({seed:1,islands:[],harbours:[]});
  new Runtime().attach(w);
  const ram = w.spawn('ram',1,{x:0,z:-40}), scout = w.spawn('scout',2,{x:-50,z:0},Math.PI/2);
  ram.firePolicy = scout.firePolicy = 'silent';
  ram.speed = ram.cls.speed; scout.speed = scout.cls.speed;
  w.order([ram.id],()=>({k:'ram',target:scout.id}));
  w.order([scout.id],()=>({k:'move',x:400,z:0}));
  for (let i=0;i<120;i++) w.step();
  expect(w.events.some(e=>e.k==='ram' && e.target===scout.id)).toBe(true);
});

test.each(['head on','overtake','crossing','anchored','squadrons','converging'])('moving hulls stay clear: %s', scenario => {
  const w = new World({seed:1,islands:[],harbours:[]});
  new Runtime().attach(w);
  const place = (role:Role,x:number,z:number,h:number,run:number) => {
    const s = w.spawn(role,1,{x,z},h);
    const end = {x:x+Math.sin(h)*run,z:z+Math.cos(h)*run};
    if (run) {
      s.speed = s.cls.speed;
      w.order([s.id],()=>({k:'move',...end}));
    }
    return {s,end,last:0};
  };
  const fleet = scenario === 'converging' ? Array.from({length:8},(_,i) => {
    const h = i*Math.PI/4;
    return place(i%2 ? 'ram' : 'trader',-Math.sin(h)*95,-Math.cos(h)*95,h,190);
  }) : scenario === 'squadrons' ?
    [-22,0,22].flatMap(x => [place('ram',x,-95,0,190),place('ram',x,95,Math.PI,190)]) :
    scenario === 'overtake' ? [place('scout',0,-100,0,300),place('trader',1,-58,0,175)] :
    scenario === 'crossing' ? [place('trader',0,-60,0,180),place('ram',-80,0,Math.PI/2,185)] :
    scenario === 'anchored' ? [place('flagship',0,-80,0,160),place('siege',1,0,Math.PI/2,0)] :
    [place('ram',0,-80,0,160),place('flagship',2,80,Math.PI,160)];
  let gap = Infinity, reversals = 0;
  for (let i=0;i<900;i++) {
    w.step();
    for (const a of fleet) {
      const s = a.s, turn = wrap(s.h-s.ph);
      if (a.last*turn < -.0002) reversals++;
      a.last = turn;
      for (const {s:b} of fleet) if (s.id < b.id)
        gap = Math.min(gap,w['hullGap'](s,s.h,s.cls.length,b,b.h,b.cls.length).best);
    }
  }
  expect(gap).toBeGreaterThan(0);
  expect(reversals).toBeLessThan(3);
  for (const {s,end} of fleet) expect(dist(s,end)).toBeLessThan(13);
});

test.each([2,3,4])('%i ships share an amber beach and dock without flicking the rudder back and forth', n=>{
  const w = startMission(passage,new Runtime());
  w.step();
  const home=w.harbours[0], amber=w.shoals.find(b=>b.kind==='amber')!;
  amber.fish=10000;
  const boats=w.fleet(1).filter(s=>s.role==='boat');
  for(let i=2;i<n;i++) boats.push(w.spawn('trader',1,{x:home.dock.x+36,z:home.dock.z+i*15}));
  w.order(boats.map(s=>s.id),()=>({k:'fish',shoal:amber.id}));
  const stats=boats.map(()=>({step:0,changes:0,turn:0,deliveries:0}));
  let worst = Infinity;
  for(let i=0;i<4000;i++){
    w.step();
    boats.forEach((s,j)=>{
      const t=stats[j], turn=wrap(s.h-s.ph);
      t.step=Math.max(t.step, Math.hypot(s.x-s.px,s.z-s.pz));
      if(turn*t.turn<-.0003)t.changes++;
      t.turn=turn;
      if(s.berth?.stage===2&&s.berth.t===w.time)t.deliveries++;
      for(const b of boats) if (s.id < b.id) {
        const gap=w['hullGap'](s,s.h,s.cls.length,b,b.h,b.cls.length).best;
        worst = Math.min(worst,gap);
      }
    });
  }
  expect(worst).toBeGreaterThan(0);
  for (const t of stats) {
    expect(t.deliveries).toBeGreaterThan(0);
    expect(t.changes).toBeLessThan(5);
    expect(t.step).toBeLessThan(.6);
  }
});
