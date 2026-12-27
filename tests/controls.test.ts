import { expect, test, vi } from 'vitest';
import { Game } from '../src/ui/game';
import { Runtime } from '../src/doctrine/runtime';
import { MISSIONS, startMission } from '../src/sim/missions';
import { forts } from '../src/sim/artillery';
import { grainOrders } from '../src/ui/cargo';
import { found } from './settle';

test('Cyclades gives a docked merchant a grain route and hides unseen ammunition counts', () => {
  const rt = new Runtime(), w = startMission(MISSIONS.find(m => m.id === 'cyclades')!,rt,7);
  const home = found(w), s = w.fleet(1).find(s => s.role === 'trader')!;
  w.step();
  const game: Game = Object.assign(Object.create(Game.prototype), {
    w,rt,port:null,sel:new Set([s.id]),say:vi.fn(),audio:{play:vi.fn()},
  });
  expect(grainOrders(w,s)).toBe('');
  home.hall = 1;
  expect(grainOrders(w,s)).toContain('Send grain');
  game['act']('dispatchGrain',{id:String(s.id)});
  expect(grainOrders(w,s)).toContain('Sail to the passage');
  expect(grainOrders(w,s)).not.toContain('Send grain');
  expect(w.cyclades!.convoy).toBe(s);
  const fort = w.harbours[0], p = forts(fort)[0];
  expect(game['fortInfo'](fort,p.id)).toBe('');
  w.realms[1].visible.fill(1);
  expect(game['fortInfo'](fort,p.id)).toContain(`${fort.shot} shots`);
  fort.shot = 0;
  expect(game['fortInfo'](fort,p.id)).toContain('Out of ammunition');
});

test('Unload lists friendly ports without ordering; a dock click or picker choice sets the return port', () => {
  const rt = new Runtime(), w = startMission(MISSIONS.find(m => m.id === 'cyclades')!,rt,7);
  const home = found(w), away = w.harbours[2], s = w.fleet(1).find(s => s.role === 'boat')!;
  away.faction = 1;
  s.cargo = {kind:'fish',amount:10};
  const game: Game = Object.assign(Object.create(Game.prototype), {
    w,rt,port:null,sel:new Set([s.id]),say:vi.fn(),audio:{play:vi.fn()},ping:vi.fn(),
    siteAt:()=>undefined,treasureAt:()=>undefined,under:()=>undefined,view:{ground:()=>away},
    setMode:(m:Game['mode'])=>{game.mode=m;},
  });
  vi.stubGlobal('document',{getElementById:()=>({scrollTop:0})});
  try {
    const initial = s.orders;
    game['act']('unload',{});
    const html = game['crew']([s]);
    expect(html).toContain('Nearest dock');
    expect(html).toContain(away.name);
    expect(html).not.toContain(w.harbours[0].name);
    expect(s.orders).toBe(initial);
    game['act']('deliver',{id:String(home.id)});
    expect(s.unloadAt).toBe(home.id);
    game['intent'](1,1,true)!.run(false);
    expect(s.unloadAt).toBe(away.id);
    expect(s.orders).toEqual([{k:'dock',harbour:away.id,unload:true}]);
    game['act']('unload',{});
    game['act']('deliver',{id:'auto'});
    expect(s.unloadAt).toBeUndefined();
    expect(s.orders[0]).toMatchObject({k:'dock',harbour:home.id,unload:true});
  } finally { vi.unstubAllGlobals(); }
});

test('right-clicking the trade origin repairs the merchant without selling or changing its preferred dock', () => {
  const rt = new Runtime(), w = startMission(MISSIONS.find(m => m.id === 'cyclades')!,rt,7);
  const home = found(w), s = w.spawn('trader',1,home.dock);
  const game: Game = Object.assign(Object.create(Game.prototype), {
    w,rt,port:null,sel:new Set([s.id]),say:vi.fn(),audio:{play:vi.fn()},ping:vi.fn(),
    siteAt:()=>undefined,treasureAt:()=>undefined,under:()=>undefined,view:{ground:()=>home},
  });
  w.harbours[2].faction = 1;
  s.unloadAt = 2;
  s.hull = s.maxHull/2;
  s.cargo = {kind:'trade',amount:1}; s.tradeFrom = home.id;
  s.orders = [{k:'move',x:200,z:200}];
  game['intent'](1,1,true)!.run(false);
  for (let i=0;i<1800 && s.hull < .99*s.maxHull;i++) w.step();
  expect(s.hull).toBeGreaterThan(.98*s.maxHull);
  expect(s.cargo?.kind).toBe('trade');
  expect(s.unloadAt).toBe(2);
  expect(w.realms[1].earned).toBe(0);
});

test('1× advances 1.1 game seconds in five real seconds; speed and pause scale the same clock', () => {
  const step = vi.fn();
  const game: Game = Object.assign(Object.create(Game.prototype), {
    w:{step}, rt:new Runtime(), port:null, playing:true, speed:1, paused:false, acc:0,
  });
  for (const speed of [.5,1,2,4,8]) {
    step.mockClear();
    game['act']('speed',{v:String(speed)});
    for (let i = 0; i < 100; i++) game['advance'](.05);
    game['act']('pause',{});
    expect(game['advance'](.1)).toBe(0);
    expect(step).toHaveBeenCalledTimes(22*speed);
  }
});

test('the Market previews a local refund and requires a matching confirmation', () => {
  const rt = new Runtime(), w = startMission(MISSIONS.find(m => m.id === 'salamis')!,rt,7);
  const h = w.harbours[0], s = w.spawn('ram',1,h.dock);
  const site = {h:h.id, id:h.plots.find(q => q.what === 'market')!.id};
  const game: Game = Object.assign(Object.create(Game.prototype), {
    w,rt,site,port:h.id,art:{},say:vi.fn(),audio:{play:vi.fn()},
  });
  const ship = {v:String(s.id)};
  const before = w.realms[1].amber;
  expect(game['town'](h)).toContain('Sell for 140 amber, 45 fish');
  game['act']('offer',ship);
  expect(game['town'](h)).toContain('Confirm sale');
  expect(w.realms[1].amber).toBe(before);
  game['act']('cancelSale',{});
  game['act']('sell',ship);
  expect(w.get(s.id)).toBe(s);
  game['act']('offer',ship);
  game['act']('sell',ship);
  expect(w.get(s.id)).toBeUndefined();
  expect(w.realms[1].amber).toBe(before+140);
});

test('temple panels separate learning from casting and the Workshop offers research', () => {
  const rt = new Runtime(), w = startMission(MISSIONS.find(m => m.id === 'salamis')!,rt,7);
  const h = w.harbours[0];
  const game: Game = Object.assign(Object.create(Game.prototype), {
    w,rt,port:h.id,art:{},group:'heavy',say:vi.fn(),audio:{play:vi.fn()},
  });
  const panel = (building:string) => {
    game['visit'](h,h.plots.find(q => q.what === building)!.id);
    return game['town'](h);
  };
  game['sel'] = new Set();
  expect(panel('sea')).toContain('Learn Fair Wind');
  expect(panel('sea')).not.toContain('Fire Siphon');
  expect(panel('war')).toContain('Learn Power of Fire');
  game['act']('learn',{v:'fire'});
  expect(panel('war')).toContain('Cast · Y');
  expect(panel('workshop')).toContain('Siegecraft');
  expect(panel('workshop')).toContain('Long oars');
  game['act']('craft',{v:'speed'});
  expect(panel('workshop')).toContain('Speed · +6%');
  expect(panel('smithy')).not.toContain('data-v="speed"');
});

test('resource bars shrink proportionally without counts and treasure orders have no preview', () => {
  const w = startMission(MISSIONS.find(m => m.id === 'salamis')!,new Runtime(),7);
  const chest = w.treasures[0], ship = w.fleet(1)[0];
  const game: Game = Object.assign(Object.create(Game.prototype), {
    w, sel:new Set([ship.id]), treasureAt:() => chest, audio:{play:vi.fn()}, ping:vi.fn(),
  });
  for (const kind of ['amber','fish']) {
    const site = w.shoals.find(b => b.kind === kind)!;
    site.fish = site.capacity/4;
    expect(game['volume'](site).fill).toBe(.25);
    expect(game['volumeBar'](site).replace(/<[^>]+>/g,'')).toBe('');
    site.fish = 0;
    expect(game['volume'](site).fill).toBe(0);
  }
  const intent = game['intent'](0,0)!;
  expect(intent.say).toBe('');
  expect(intent.more).toBeUndefined();
  intent.run(false);
  expect(ship.orders[0]).toMatchObject({k:'move',treasure:chest.id});
});

test('Shift+Tab focuses the sidebar grip, Tab exits it and restores town navigation', () => {
  const grip = { focus:vi.fn(), blur:vi.fn() }, act = vi.fn();
  const game: Game = Object.assign(Object.create(Game.prototype), {
    playing:true, keys:new Set(), port:null, capital:() => ({ id:1 }), act,
  });
  const tab = (target:object, shiftKey = false) => {
    const event = Object.assign(new Event('keydown'), { code:'Tab', key:'Tab', shiftKey });
    Object.defineProperty(event,'target',{ value:target });
    game['key'](event as KeyboardEvent);
  };
  vi.stubGlobal('document', { getElementById:(id:string) => id === 'resizeSide' ? grip : { classList:{ contains:() => true } } });
  try {
    tab({},true);
    expect(grip.focus).toHaveBeenCalledOnce();
    tab(grip);
    expect(grip.blur).toHaveBeenCalledOnce();
    expect(act).not.toHaveBeenCalled();
    tab({});
    expect(act).toHaveBeenCalledWith('town',{ v:'1' });
  } finally {
    vi.unstubAllGlobals();
  }
});

test('a neutral tower routes merchants to trade but keeps warship targeting', () => {
  const w = startMission(MISSIONS.find(m => m.id === 'proving')!,new Runtime(),7);
  const h = w.harbours[1], tower = forts(h)[0];
  h.faction = 0;
  const merchant = w.spawn('trader',1,w.harbours[0].dock);
  const bomber = w.spawn('bomber',1,w.harbours[0].dock);
  const sel = new Set([merchant.id]);
  const game: Game = Object.assign(Object.create(Game.prototype), {
    w, sel, treasureAt:vi.fn(), under:vi.fn(), say:vi.fn(), ping:vi.fn(), audio:{ play:vi.fn() },
    siteAt:() => ({ h, id:tower.id, b:'tower' }),
  });
  for (const order of [false,true]) {
    game['intent'](0,0,order)!.run(false);
    expect(merchant.orders).toEqual([{ k:'trade', harbour:h.id }]);
    merchant.orders = [];
  }
  sel.clear();
  sel.add(bomber.id);
  game['intent'](0,0,true)!.run(false);
  expect(bomber.orders).toEqual([{ k:'bombard', harbour:h.id, fort:tower.id }]);
});
