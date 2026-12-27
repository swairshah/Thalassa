import { passage } from './passage';
import { CROSSINGS, Cyclades, GRAIN_FISH } from './cyclades';
import { civil } from './defs';
import type { Runtime } from '../doctrine/runtime';
import type { MapDef } from './map';
import { World } from './world';
import { clamp, dist, type FactionId, type Order, type Role, type Vec } from './types';

export type Sky = 'morning' | 'noon' | 'dusk' | 'storm';
export interface Objective { text: string; done: boolean; progress?: string }
export interface Mission {
  id: string;
  title: string;
  kicker: string;
  brief: string;
  sky: Sky;
  map: MapDef;
  setup(w: World, r: Runtime): void;
  objectives(w: World): Objective[];
  tick?(w: World, r: Runtime): void;
  outcome(w: World): { won: boolean; text: string } | null;
}

const warships = (w: World, f: FactionId) => w.fleet(f).filter((s) => !civil(s.role));
/** The last stragglers give up instead of being chased across the map. */
const routed = (w: World) => { const foe = w.fleet(2).length; return !foe || (foe <= 2 && warships(w, 1).length >= foe * 3); };
const since = new WeakMap<World, { bare: number; raid: number; next: number; band: number[] }>();
const dominance = (w: World) => w.time - (since.get(w)?.bare ?? w.time) > 45 &&
  w.harbours.filter(h => h.faction === 1).length >= 4 && warships(w,1).length >= 8;

const group = (w: World, f: FactionId, at: Vec, face: number, roles: Role[]) => {
  const ships = roles.map((r) => w.spawn(r, f, at, face));
  const slots = w.formation(ships, at, face);
  for (const s of ships) { const p = slots.get(s.id)!; s.x = s.px = p.x; s.z = s.pz = p.z; s.post = { ...p }; }
  return ships;
};
const mind = (r: Runtime, f: FactionId, id: string, params = {}) => {
  r.assign('standard-orders', { faction: f, system: true });
  r.assign('merchant-routine', { faction: f, system: true });
  r.assign('repair-when-hurt', { faction: f, system: true, params: { leaveAt: 0.2 } });
  r.assign(id, { faction: f, params });
};
const waves: Role[][] = [
  ['scout', 'scout', 'ram'],
  ['ram', 'ram', 'boarder'],
  ['boarder', 'boarder', 'ram', 'scout', 'scout'],
  ['bomber', 'ram', 'ram', 'boarder'],
  ['fire', 'fire', 'ram', 'ram', 'boarder'],
  ['bomber', 'bomber', 'boarder', 'boarder', 'ram', 'ram'],
  ['fire', 'fire', 'fire', 'bomber', 'bomber', 'boarder', 'boarder', 'ram'],
  ['flagship', 'ram', 'ram', 'ram', 'ram', 'boarder', 'boarder', 'boarder', 'bomber', 'bomber', 'fire', 'fire'],
];
/** Where your settlers arrive. */
const SHORE: Vec = { x: -140, z: 345 };
const GATES: Vec[] = [{ x: -430, z: -300 }, { x: 430, z: -330 }, { x: 0, z: -450 }];
const WAVE_GAP = 75;

export const MISSIONS: Mission[] = [
  {
    id: 'strait', title: 'The Narrow Strait', kicker: 'A single battle', sky: 'dusk',
    brief: 'A Persian squadron is forcing the strait at sunset. You are outnumbered in rams and better off in catapults. Take their ships, or sink them.',
    map: {
      seed: 11,
      islands: [
        { x: -230, z: -40, r: 125, sx: 1.2, rot: 0.6, peak: 46, profile:'cove', dry:.12 }, { x: 245, z: 30, r: 130, sx: 1.25, rot: -0.5, peak: 54, profile:'twins', dry:.8 },
        { x: -330, z: 300, r: 90, peak: 30, profile:'cape' }, { x: 330, z: -300, r: 95, peak: 34, profile:'caldera', dry:1 }, { x: 40, z: -20, r: 26, peak: 16 }, { x: -120, z: 270, r: 34, peak: 12, profile:'ridge' },
      ],
      harbours: [{ island: 2, angle: 1.9, faction: 1, name: 'Aulis', hq: true, hall: 1, tower: 1, yard: 1, workshop: 1, sea: 1, market: 1 }],
      shoals: [{ x: 60, z: 330 }], chests: [{ x: 90, z: 110 }, { x: -330, z: -330 }],
    },
    setup(w, r) {
      const f = group(w, 1, { x: -30, z: 215 }, Math.PI, ['flagship', 'boarder', 'boarder', 'boarder', 'ram', 'ram', 'bomber', 'bomber', 'bomber', 'scout']);
      f[0].name = 'Artemision';
      group(w, 2, { x: 10, z: -300 }, 0, ['flagship', 'ram', 'ram', 'ram', 'ram', 'boarder', 'boarder', 'bomber', 'bomber', 'fire', 'fire', 'scout']);
      w.realms[1].amber = 400; w.realms[1].fish = 200;
      mind(r, 2, 'onslaught');
    },
    objectives: (w) => [
      { text: 'Break the Persian squadron', done: !w.fleet(2).length, progress: `${w.fleet(2).length} left` },
      { text: 'Capture at least two ships', done: w.realms[1].captured >= 2, progress: `${w.realms[1].captured}/2` },
    ],
    outcome: (w) => routed(w) ? { won: true, text: 'The strait is yours. The survivors will tell Susa what they saw.' }
      : !w.fleet(1).filter((s) => !civil(s.role)).length ? { won: false, text: 'The last Greek hull slid under at dusk.' } : null,
  },
  passage,
  {
    id: 'cyclades', title: 'War for the Cyclades', kicker: 'Full campaign map', sky: 'morning',
    brief: `Take Halikarnassos, destroy Persia’s fleet and hold four ports, or keep your home town and escort ${CROSSINGS} grain shipments across the islands. Persian forts depend on ammunition merchants.`,
    map: {
      seed: 5,
      islands: [
        { x: -330, z: 320, r: 150, sx: 1.3, rot: 0.4, peak: 58, profile:'twins', dry:.23, landing:1.45 },
        { x: 345, z: -320, r: 150, sx: 1.3, rot: 0.5, peak: 52, profile:'cape', dry:.72 },
        { x: -330, z: -290, r: 88, rot: 1, sx: 1.3, peak: 40, profile:'caldera', dry:1 },
        { x: 20, z: 290, r: 62, sx: 1.4, rot: -0.3, peak: 26, profile:'ridge', dry:.17 },
        { x: 300, z: 250, r: 84, sx: 1.2, rot: 0.9, peak: 44, profile:'cove', dry:.09 },
        { x: -30, z: -260, r: 66, sx: 1.3, rot: 0.3, peak: 30, profile:'twins', dry:.6 },
        { x: -170, z: 30, r: 58, sx: 1.2, rot: 1.2, peak: 34, profile:'cape', dry:.92 },
        { x: 180, z: -30, r: 56, sx: 1.4, rot: -0.7, peak: 28, profile:'ridge', dry:.49 },
        { x: 20, z: 70, r: 20, peak: 18, dry:1 }, { x: 430, z: 30, r: 40, peak: 20, profile:'cove' }, { x: -440, z: 40, r: 42, peak: 18, profile:'ridge' },
      ],
      harbours: [
        { island: 1, angle: -1.7, faction: 2, name: 'Halikarnassos', hq: true, tower: 3 },
        { island: 2, angle: 1.3, faction: 3, name: 'Gull Rock', tower: 1, yard: 1 }, { island: 3, angle: -0.2, faction: 0, name: 'Ios' },
        { island: 4, angle: -2.2, faction: 0, name: 'Astypalaia' }, { island: 5, angle: 0.3, faction: 0, name: 'Tenos' },
        { island: 6, angle: -1.2, faction: 0, name: 'Seriphos' }, { island: 7, angle: 1.5, faction: 0, name: 'Amorgos' },
      ],
      shoals: [{ x: -92, z: 318 }, { x: -130, z: 210 }, { x: -230, z: 160 }, { x: 180, z: -200 }, { x: 160, z: 150 }, { x: -160, z: -170 }],
      amber: [{ x: -150, z: 420 }, { x: -200, z: 250 }, { x: -60, z: 130 }, { x: -260, z: 70 }, { x: 210, z: -200 }, { x: 330, z: -90 }, { x: 90, z: 190 }],
      chests: [{ x: -40, z: 380 }, { x: -120, z: 170 }, { x: -260, z: 130 }, { x: 60, z: 20 }, { x: -60, z: -30 }, { x: 440, z: 180 }, { x: -440, z: -100 }],
    },
    setup(w, r) {
      w.cyclades = new Cyclades(w);
      const crew = group(w, 1, SHORE, 0.6, ['trader', 'boat', 'boat']); crew[0].name = 'Settlers'; for (const q of crew) q.orders = [{ k: 'hold' }];
      const en = w.harbours[0].dock;
      group(w, 2, { x: en.x - 50, z: en.z + 20 }, -1.7, ['boat', 'boat', 'trader', 'scout']);
      const ra = w.harbours[1].dock;
      group(w, 3, { x: ra.x + 45, z: ra.z }, 1.3, ['ram', 'boarder']);
      w.spawn('monster', 4, { x: 20, z: -90 }, 0);
      w.realms[1].amber = 520; w.realms[1].fish = 140; w.realms[2].amber = 450; w.realms[2].fish = 260; w.realms[3].amber = 200; w.realms[3].fish = 200;
      mind(r, 2, 'persian-admiral', { traders: 2, mass: 20, pace: 62, peace: 420 }); mind(r, 3, 'raiders', { rest: 780, pack: 4 }); r.assign('kraken-mind', { faction: 4, params: { wakes: 600 } });
    },
    tick(w) {
      w.cyclades!.tick();
      const s = since.get(w) ?? { bare: w.time, raid: 0, next: 0, band: [] }; since.set(w, s); if (warships(w, 2).length || w.time < 480) s.bare = w.time;
      const h = w.harbours.find((q) => q.faction === 1 && q.hq), mine = warships(w, 1).length;
      // Lone pirates come for your boats once you can answer them, each a little bolder than the last.
      // After that raids keep pace with your fleet until Gull Rock is taken, one band at a time.
      const later = (): [Role[], number, number] | null => w.harbours[1].faction !== 3 || mine < 4 || s.band.some((id) => w.get(id)?.alive && w.get(id)!.faction === 3) ? null : [(['ram', 'boarder', 'scout', 'ram', 'boarder'] as Role[]).slice(0, clamp(Math.round(mine / 3), 2, 5)), 0.8, 0.7];
      const RAIDS: [Role[], number, number][] = [[['scout'], 0.6, 0.7], [['scout', 'boarder'], 0.55, 0.4], [['ram', 'scout'], 0.7, 0.7]], raid: (typeof RAIDS)[number] | null = RAIDS[s.raid] ?? later(), fishers = w.fleet(1).filter((q) => civil(q.role));
      if (h && raid && !s.next && (mine > s.raid || s.raid >= RAIDS.length || w.time > 420 + s.raid * 150)) s.next = w.time + (s.raid >= RAIDS.length ? 190 : s.raid ? 95 : 25);
      if (w.harbours[1].faction === 3 && h && raid && s.next && w.time > s.next && fishers.length) {
        s.raid++; s.next = 0; s.band = []; const prey = fishers.sort((a, b) => dist(b, h) - dist(a, h))[0], a = h.dir + (s.raid % 2 ? 0.5 : -0.5), at = w.map.nearestOpen({ x: h.x + Math.sin(a) * 190, z: h.z + Math.cos(a) * 190 });
        for (const q of group(w, 3, at, a + Math.PI, raid[0])) { s.band.push(q.id); q.hull *= raid[1]; q.crew *= raid[2]; q.orders = [{ k: q.cls.boarding > 1 ? 'board' : 'attack', target: prey.id }, ...fishers.filter((x) => x !== prey).slice(0, 3).map((x): Order => ({ k: 'attack', target: x.id })), { k: 'assault', harbour: h.id }]; }
        w.emit({ k: 'alarm', text: s.raid > RAIDS.length ? 'Raiders from Gull Rock are coming' : raid[0].length > 1 ? 'Pirates are coming for your boats' : 'A pirate is hunting your boats', x: at.x, z: at.z });
      }
    },
    objectives: (w) => [
      { text: 'Found a settlement', done: w.harbours.some((h) => h.faction === 1) },
      { text: 'Win by capturing Halikarnassos', done: w.harbours[0].faction === 1 },
      { text: 'Or hold four harbours and eight warships with no Persian warships for 45s after 8:00', done: dominance(w), progress: `${w.harbours.filter(h => h.faction === 1).length}/4 ports · ${warships(w,1).length}/8 ships` },
      { text: `Or hold ${w.cyclades!.home?.name ?? 'home'} and deliver grain to the ${w.cyclades!.gate ? w.cyclades!.destination : 'far passage'}. Dispatch empty merchants from your home Town for ${GRAIN_FISH} fish each.`, done:w.cyclades!.won, progress:w.cyclades!.report },
      { text: 'Optional: silence the raiders at Gull Rock', done: w.harbours[1].faction !== 3 },
    ],
    outcome: (w) => w.harbours[0].faction === 1 ? { won: true, text: 'Halikarnassos has fallen. The islands are free, and they owe you a statue.' }
      : w.cyclades!.won ? { won:true, text:'The grain route is open. The islands can feed themselves again.' }
      : dominance(w) ? { won: true, text: 'Persia has no fleet left to fight with. Halikarnassos opens its gates.' }
      : !w.harbours.some((h) => h.faction === 1) && !w.fleet(1).some((q) => civil(q.role)) ? { won: false, text: 'Your last harbour burns, and there is nobody left to found another.' } : null,
  },
  {
    id: 'lessons', title: 'First Voyage', kicker: 'Learn to play', sky: 'morning',
    brief: 'Just you, an empty coast and one pirate fortress. Learn to settle, gather, build, ram and board, one step at a time.',
    map: {
      seed: 11,
      islands: [{ x: -210, z: 130, r: 120, sx: 1.4, rot: 0.3, peak: 44, profile:'cove', dry:.15, landing:1.65 }, { x: 230, z: -150, r: 95, sx: 1.2, rot: 0.6, peak: 36, profile:'caldera', dry:1 }, { x: 60, z: 210, r: 34, peak: 16, profile:'ridge' }],
      harbours: [{ island: 1, angle: -2.1, faction: 3, name: 'Black Rock', tower: 1, garrison: 16 }],
      shoals: [{ x: -40, z: 60 }], amber: [{ x: -60, z: 175 }],
    },
    setup(w, r) {
      const [settlers, boat] = group(w, 1, { x: -45, z: 118 }, -1.2, ['trader', 'boat']); settlers.name = 'Settlers'; settlers.orders = [{ k: 'hold' }]; boat.orders = [{ k: 'hold' }];
      w.realms[1].amber = 930; w.realms[1].fish = 300;
    },
    objectives: (w) => [{ text: 'Take the fortress at Black Rock', done: w.harbours[0].faction === 1 }],
    outcome: (w) => w.harbours[0].faction === 1 ? { won: true, text: 'Black Rock is yours. You can settle, gather, build, ram and board. The Cyclades are waiting.' } : null,
  },
  {
    id: 'salamis', title: 'Hold Salamis', kicker: 'Eight waves', sky: 'storm',
    brief: 'The evacuation needs time. Eight waves are coming out of the storm from three directions. Draw your regions, set your doctrines, and hold the harbour.',
    map: {
      seed: 23,
      islands: [
        { x: 0, z: 330, r: 150, sx: 1.7, rot: 0, peak: 60, profile:'twins', dry:.3 }, { x: -280, z: 40, r: 88, sx: 1.2, rot: 0.8, peak: 40, profile:'cove', dry:.18 }, { x: 290, z: 20, r: 92, sx: 1.2, rot: -0.7, peak: 44, profile:'cape', dry:.88 },
        { x: -90, z: -190, r: 38, peak: 22, profile:'ridge' }, { x: 130, z: -230, r: 42, peak: 26, dry:1 },
      ],
      harbours: [{ island: 0, angle: Math.PI, faction: 1, name: 'Salamis', hq: true, hall: 1, tower: 2, yard: 2, workshop: 1, market: 1, sea: 1, smithy: 1, war: 1 }, { island: 1, angle: 1.9, faction: 1, name: 'Megara' }, { island: 2, angle: -1.9, faction: 1, name: 'Phaleron' }],
      shoals: [{ x: -120, z: 100 }, { x: 120, z: 110 }], amber: [{ x: -60, z: 130 }, { x: 180, z: 130 }, { x: -170, z: -60 }], chests: [{ x: 0, z: -300 }],
    },
    setup(w, r) {
      group(w, 1, { x: 0, z: 70 }, Math.PI, ['ram', 'ram', 'boarder', 'boarder', 'bomber', 'bomber', 'scout', 'trader', 'trader']);
      group(w, 1, { x: 0, z: 120 }, Math.PI, ['boat', 'boat']);
      group(w, 1, { x: 12, z: 32 }, Math.PI, ['flagship', 'bomber']);
      w.realms[1].amber = 2400; w.realms[1].fish = 800;
      mind(r, 2, 'onslaught');
    },
    tick(w) {
      const n = w.realms[2].built;
      if (n < waves.length && w.time > 25 + n * WAVE_GAP) {
        const g = GATES[n % 3];
        group(w, 2, g, Math.atan2(-g.x, 150 - g.z), waves[n]);
        w.realms[2].built++;
        w.emit({ k: 'wave', n: n + 1, of: waves.length });
      }
    },
    objectives: (w) => {
      const n = w.realms[2].built;
      return [
        { text: 'Break all eight waves', done: n >= waves.length && !w.fleet(2).length, progress: n >= waves.length ? `last wave, ${w.fleet(2).length} left` : `next in ${Math.max(0, Math.ceil(25 + n * WAVE_GAP - w.time))}s, ${n}/8` },
        { text: 'Keep Salamis', done: false },
      ];
    },
    outcome: (w) => w.harbours[0].faction !== 1 ? { won: false, text: 'Salamis is lost, and the city with it.' }
      : w.realms[2].built >= waves.length && routed(w) ? { won: true, text: 'The storm clears on empty water. Everyone got out.' } : null,
  },
  {
    id: 'proving', title: 'Proving Grounds', kicker: 'Doctrine sandbox', sky: 'noon',
    brief: 'No stakes and unlimited amber. Spawn any fleet for either side, give the enemy any doctrine, and find out whether your code is as good as you think.',
    map: {
      seed: 42,
      islands: [{ x: -330, z: 260, r: 105, peak: 36, profile:'cape' }, { x: 330, z: -260, r: 105, peak: 36, profile:'twins' }, { x: 60, z: 40, r: 30, peak: 18, profile:'ridge' }, { x: -260, z: -260, r: 60, peak: 24, profile:'cove', dry:.1 }, { x: 270, z: 270, r: 60, peak: 24, profile:'caldera', dry:1 }],
      harbours: [{ island: 0, angle: 1.9, faction: 1, name: 'Academy', hq: true, hall: 1, yard: 2, moorage: 3, workshop: 1, smithy: 1, sea: 1, war: 1, school: 1, market: 2 }, { island: 1, angle: -1.3, faction: 2, name: 'Rival', hq: true, hall: 1, yard: 2, workshop: 1, smithy: 1, sea: 1, war: 1 }],
      shoals: [{ x: -120, z: 260 }], amber: [{ x: 60, z: 240 }],
    },
    setup(w, r) {
      group(w, 1, { x: -90, z: 150 }, 2.4, ['boarder', 'boarder', 'ram', 'ram', 'bomber', 'bomber']);
      w.revealed = true; w.realms[1].amber = 99999; w.realms[1].fish = 99999;
      mind(r, 2, 'onslaught');
    },
    objectives: () => [{ text: 'Experiment', done: false }],
    outcome: () => null,
  },
];

export function startMission(m: Mission, r: Runtime, seed?: number) {
  const w = new World(m.map, seed);
  r.attach(w);
  m.setup(w, r);
  w.onTick = () => {
    m.tick?.(w, r);
    if (!w.over && w.tick % 20 === 0 && w.time > 2) w.over = m.outcome(w);
  };
  return w;
}
export const spawnGroup = group;
