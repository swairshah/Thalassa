import { test, expect } from 'vitest';
import { Runtime } from '../src/doctrine/runtime';
import { startMission } from '../src/sim/missions';
import { passage } from '../src/sim/passage';
import { wrap } from '../src/sim/types';

test.each([2,3,4])('%i ships share an amber beach and dock without flicking the rudder back and forth', n=>{
  const w = startMission(passage,new Runtime());
  w.step();
  const home=w.harbours[0], amber=w.shoals.find(b=>b.kind==='amber')!;
  amber.fish=10000;
  const boats=w.fleet(1).filter(s=>s.role==='boat');
  for(let i=2;i<n;i++) boats.push(w.spawn('trader',1,{x:home.dock.x+36,z:home.dock.z+i*15}));
  w.order(boats.map(s=>s.id),()=>({k:'fish',shoal:amber.id}));
  const stats=boats.map(()=>({step:0,changes:0,turn:0,deliveries:0}));
  for(let i=0;i<4000;i++){
    w.step();
    boats.forEach((s,j)=>{
      const t=stats[j], turn=wrap(s.h-s.ph);
      t.step=Math.max(t.step, Math.hypot(s.x-s.px,s.z-s.pz));
      if(turn*t.turn<-.0003)t.changes++;
      t.turn=turn;
      if(s.berth?.stage===2&&s.berth.t===w.time)t.deliveries++;
    });
  }
  for (const t of stats) {
    expect(t.deliveries).toBeGreaterThan(0);
    expect(t.changes).toBeLessThan(5);
    expect(t.step).toBeLessThan(.6);
  }
});
