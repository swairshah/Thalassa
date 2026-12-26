import { civil, FACTIONS } from '../sim/defs';
import type { Mission } from '../sim/missions';
import { spawnGroup } from '../sim/missions';
import type { FactionId } from '../sim/types';
import type { World } from '../sim/world';

const warships = (w: World, f: FactionId) => w.fleet(f).filter((s) => !civil(s.role));
const aliveSide = (w: World, f: FactionId) =>
  w.harbours.some((h) => h.faction === f) || w.fleet(f).some((s) => civil(s.role) || !civil(s.role));

export const MP_SCENARIOS: Mission[] = [
  {
    id: 'mp-strait',
    title: 'The Narrow Strait (1v1)',
    kicker: 'Head-to-head fleet duel',
    sky: 'dusk',
    brief: 'Two equal squadrons meet in the narrow strait at dusk. Break the rival fleet or seize their harbour to win.',
    map: {
      seed: 19,
      islands: [
        { x: -230, z: -40, r: 125, sx: 1.2, rot: 0.6, peak: 46, profile: 'cove', dry: 0.12 },
        { x: 245, z: 30, r: 130, sx: 1.25, rot: -0.5, peak: 54, profile: 'twins', dry: 0.8 },
        { x: -330, z: 300, r: 90, peak: 30, profile: 'cape' },
        { x: 330, z: -300, r: 95, peak: 34, profile: 'caldera', dry: 1 },
        { x: 40, z: -20, r: 26, peak: 16 },
        { x: -120, z: 270, r: 34, peak: 12, profile: 'ridge' },
      ],
      harbours: [
        { island: 2, angle: 1.9, faction: 1, name: 'Aulis', hq: true, hall: 1, tower: 1, yard: 1, workshop: 1, sea: 1, war: 1, market: 1 },
        { island: 3, angle: -1.2, faction: 2, name: 'Sestos', hq: true, hall: 1, tower: 1, yard: 1, workshop: 1, sea: 1, war: 1, market: 1 },
      ],
      shoals: [{ x: 60, z: 330 }, { x: -60, z: -330 }],
      amber: [{ x: -160, z: 280 }, { x: 160, z: -280 }],
      chests: [{ x: 90, z: 110 }, { x: -90, z: -110 }],
    },
    setup(w) {
      const roles = ['flagship', 'boarder', 'boarder', 'ram', 'ram', 'bomber', 'bomber', 'fire', 'scout'] as const;
      const g = spawnGroup(w, 1, { x: -55, z: 215 }, Math.PI, [...roles]);
      g[0].name = 'Artemision';
      const p = spawnGroup(w, 2, { x: 55, z: -215 }, 0, [...roles]);
      p[0].name = 'Darius';
      w.realms[1].amber = 450; w.realms[1].fish = 240;
      w.realms[2].amber = 450; w.realms[2].fish = 240;
    },
    objectives: (w) => {
      const foe: FactionId = w.me === 1 ? 2 : 1;
      const foeShips = warships(w, foe).length;
      const foeHq = w.harbours.find((h) => h.hq && h.id === (foe === 1 ? 0 : 1));
      return [
        { text: `Destroy the ${FACTIONS[foe].name} fleet`, done: foeShips === 0, progress: `${foeShips} left` },
        { text: `Capture ${foeHq?.name ?? 'the rival harbour'}`, done: foeHq?.faction === w.me },
      ];
    },
    outcome: (w) => {
      const p1Down = w.harbours[0].faction !== 1 || (!warships(w, 1).length && !w.harbours.some((h) => h.faction === 1));
      const p2Down = w.harbours[1].faction !== 2 || (!warships(w, 2).length && !w.harbours.some((h) => h.faction === 2));
      if (p2Down && !p1Down) return { won: w.me === 1, winner: 1, text: 'The Greek fleet rules the strait.' };
      if (p1Down && !p2Down) return { won: w.me === 2, winner: 2, text: 'The Persian fleet rules the strait.' };
      if (p1Down && p2Down) return { won: false, text: 'Both fleets broke in the strait.' };
      return null;
    },
  },
  {
    id: 'mp-cyclades',
    title: 'War for the Cyclades (1v1)',
    kicker: 'Head-to-head campaign',
    sky: 'morning',
    brief: 'Both players begin with a harbour, settlers, and fishing boats across the Cyclades. Expand, raid, fortify, and capture the rival capital.',
    map: {
      seed: 29,
      islands: [
        { x: -330, z: 320, r: 145, sx: 1.3, rot: 0.4, peak: 56, profile: 'twins', dry: 0.23 },
        { x: 330, z: -320, r: 145, sx: 1.3, rot: 0.4, peak: 56, profile: 'cape', dry: 0.72 },
        { x: -320, z: -290, r: 85, rot: 1, sx: 1.25, peak: 40, profile: 'caldera', dry: 1 },
        { x: 320, z: 290, r: 85, rot: -1, sx: 1.25, peak: 40, profile: 'cove', dry: 0.1 },
        { x: 0, z: 280, r: 62, sx: 1.35, rot: -0.3, peak: 26, profile: 'ridge', dry: 0.2 },
        { x: 0, z: -280, r: 62, sx: 1.35, rot: 0.3, peak: 26, profile: 'twins', dry: 0.6 },
        { x: -175, z: 20, r: 58, sx: 1.2, rot: 1.2, peak: 34, profile: 'cape', dry: 0.88 },
        { x: 175, z: -20, r: 58, sx: 1.2, rot: -1.2, peak: 34, profile: 'ridge', dry: 0.49 },
      ],
      harbours: [
        { island: 0, angle: 1.3, faction: 1, name: 'Naxos', hq: true, hall: 1, tower: 2, yard: 1 },
        { island: 1, angle: -1.8, faction: 2, name: 'Halikarnassos', hq: true, hall: 1, tower: 2, yard: 1 },
        { island: 2, angle: 1.2, faction: 3, name: 'Gull Rock', tower: 1, yard: 1 },
        { island: 3, angle: -2.0, faction: 0, name: 'Astypalaia' },
        { island: 4, angle: -0.2, faction: 0, name: 'Ios' },
        { island: 5, angle: 0.3, faction: 0, name: 'Tenos' },
        { island: 6, angle: -1.2, faction: 0, name: 'Seriphos' },
        { island: 7, angle: 1.5, faction: 0, name: 'Amorgos' },
      ],
      shoals: [
        { x: -135, z: 245 }, { x: 135, z: -245 },
        { x: -160, z: -150 }, { x: 160, z: 150 },
        { x: 0, z: 0 },
      ],
      amber: [
        { x: -175, z: 365 }, { x: 175, z: -365 },
        { x: -245, z: 105 }, { x: 245, z: -105 },
        { x: 95, z: 190 }, { x: -95, z: -190 },
      ],
      chests: [
        { x: -65, z: 45 }, { x: 65, z: -45 },
        { x: -300, z: 0 }, { x: 300, z: 0 },
      ],
    },
    setup(w, r) {
      const p1 = w.harbours[0].dock;
      const p2 = w.harbours[1].dock;
      spawnGroup(w, 1, { x: p1.x + 35, z: p1.z - 25 }, 0.8, ['boat', 'boat', 'trader', 'scout', 'ram']);
      spawnGroup(w, 2, { x: p2.x - 35, z: p2.z + 25 }, -2.3, ['boat', 'boat', 'trader', 'scout', 'ram']);
      const ra = w.harbours[2].dock;
      spawnGroup(w, 3, { x: ra.x + 40, z: ra.z }, 1.3, ['ram', 'boarder']);
      w.spawn('monster', 4, { x: 0, z: -60 }, 0);
      w.realms[1].amber = 520; w.realms[1].fish = 220;
      w.realms[2].amber = 520; w.realms[2].fish = 220;
      w.realms[3].amber = 200; w.realms[3].fish = 200;
      // Neutral AI raiders + Kraken only; Factions 1 and 2 are human players.
      r.assign('standard-orders', { faction: 3, system: true });
      r.assign('raiders', { faction: 3, params: { rest: 780, pack: 4 } });
      r.assign('kraken-mind', { faction: 4, params: { wakes: 600 } });
    },
    objectives: (w) => {
      const foe: FactionId = w.me === 1 ? 2 : 1;
      const foeHq = w.harbours[foe === 1 ? 0 : 1];
      return [
        { text: `Capture ${foeHq.name}`, done: foeHq.faction === w.me },
        { text: 'Hold four harbours', done: w.harbours.filter((h) => h.faction === w.me).length >= 4, progress: `${w.harbours.filter((h) => h.faction === w.me).length}/4` },
      ];
    },
    outcome: (w) => {
      const p1Down = w.harbours[0].faction !== 1 || !aliveSide(w, 1);
      const p2Down = w.harbours[1].faction !== 2 || !aliveSide(w, 2);
      if (p2Down && !p1Down) return { won: w.me === 1, winner: 1, text: 'Halikarnassos has fallen. The Greek league wins the Cyclades.' };
      if (p1Down && !p2Down) return { won: w.me === 2, winner: 2, text: 'Naxos has fallen. The Persian fleet wins the Cyclades.' };
      return null;
    },
  },
];

export function findMpScenario(id: string): Mission {
  return MP_SCENARIOS.find((m) => m.id === id) ?? MP_SCENARIOS[0];
}
