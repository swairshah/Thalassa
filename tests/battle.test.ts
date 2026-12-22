import { expect, test } from 'vitest';
import { Runtime } from '../src/doctrine/runtime';
import { MISSIONS, startMission } from '../src/sim/missions';

test('report', () => {
  for (const m of MISSIONS.slice(0, 3)) for (const mode of [0, 1]) {
    const r = new Runtime();
    for (const d of r.library.values()) expect(d.error, d.id).toBeNull();
    const w = startMission(m, r);
    if (mode) { r.assign('board-and-bombard'); r.assign('repair-when-hurt'); if (m.id !== 'strait') { r.assign('quartermaster'); } if (m.id === 'cyclades') r.assign('persian-admiral', { priority: 40 }); }
    const t0 = performance.now();
    let i = 0;
    for (; i < 20 * 60 * 25 && !w.over; i++) w.step();
    const ms = (performance.now() - t0) / i;
    console.log(m.id, mode, 't', w.time | 0, w.over, 'ms/step', ms.toFixed(3), [1, 2, 3].map((f) => { const q = w.realms[f as 1]; return `${f}: fleet ${w.fleet(f as 1).length} built ${q.built} lost ${q.lost} sunk ${q.sunk} cap ${q.captured} earned ${q.earned | 0} gold ${q.gold | 0} fish ${q.fish | 0}`; }), w.harbours.map((h) => h.faction).join(''), r.assignments.filter((a) => a.error).map((a) => a.doctrine.name + a.error!.message + a.error!.line));
  }
}, 400000);
