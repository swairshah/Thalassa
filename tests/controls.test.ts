import { expect, test, vi } from 'vitest';
import { Game } from '../src/ui/game';
import { Runtime } from '../src/doctrine/runtime';
import { MISSIONS, startMission } from '../src/sim/missions';
import { forts } from '../src/sim/artillery';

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
