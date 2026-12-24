import { test } from 'vitest';
import { Runtime } from '../src/doctrine/runtime';
import { found } from './settle';
import { MISSIONS, startMission } from '../src/sim/missions';

const PLANS: Record<string, [string, string[]?][]> = {
  nothing: [], board: [['board-and-bombard']], 'board+repair': [['board-and-bombard'], ['repair-when-hurt']],
  combined: [['board-and-bombard', ['boarder', 'bomber', 'flagship', 'scout', 'fire']], ['hammer'], ['focus-fire']],
  standoff: [['stand-off', ['bomber', 'flagship']], ['hammer', ['ram']], ['focus-fire']],
};
test('balance', () => {
  const rows: string[] = [];
  for (const m of MISSIONS.filter((q) => q.id !== 'passage' && q.id !== 'lessons' && q.id !== 'proving').filter((q) => !process.env.ONLY || q.id === process.env.ONLY)) for (const [n, plan] of Object.entries(PLANS)) {
    let win = 0, lost = 0, t = 0, left = 0, foe = 0; const N = Number(process.env.GAMES ?? 6);
    for (let s = 1; s <= N; s++) {
      const r = new Runtime(), w = startMission(m, r, s * 101);
      if (n !== 'nothing') { r.assign('merchant-routine'); r.assign('standard-orders'); }
      if (m.id !== 'strait' && n !== 'nothing') r.assign('quartermaster');
      if (m.id === 'cyclades' && n !== 'nothing') r.assign('persian-admiral', { priority: 40 });
      for (const [id, roles] of plan) r.assign(id, roles ? { ships: { *[Symbol.iterator]() { for (const q of w.ships) if (roles.includes(q.role)) yield q.id; } } as Iterable<number> } : {});
      if (m.id === 'cyclades') found(w);
      for (let i = 0; i < 20 * 60 * Number(process.env.MINUTES ?? 20) && !w.over; i++) w.step();
      win += w.over?.won ? 1 : 0; lost += w.over && !w.over.won ? 1 : 0; t += w.time / N; left += w.fleet(1).length / N; foe += w.fleet(2).length / N;
    }
    rows.push(`${m.id.padEnd(9)} ${n.padEnd(13)} won ${win} lost ${lost} open ${N - win - lost}  ${t | 0}s  left ${left.toFixed(1)} vs ${foe.toFixed(1)}`);
  }
  process.stdout.write(rows.join('\n') + '\n');
}, 600000);
