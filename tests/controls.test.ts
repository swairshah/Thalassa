import { expect, test, vi } from 'vitest';
import { Game } from '../src/ui/game';
import { Runtime } from '../src/doctrine/runtime';
import { MISSIONS, startMission } from '../src/sim/missions';
import { forts } from '../src/sim/artillery';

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
