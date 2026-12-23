import { dist, type Role, type Ship, type Vec } from '../sim/types';
import type { World } from '../sim/world';
import type { Step } from './guide';

/** What the lessons can see of the player: the ships held, and how far the camera has gone. */
export interface Pupil { w: World; sel: Ship[]; at: { x: number; z: number; d: number }; from: { x: number; z: number; d: number }; mem: Record<string, number>; auto(): void }
interface Lesson { title: string; how: string | ((p: Pupil) => string); at?(p: Pupil): Vec | undefined; tab?: Step['tab']; focus?: Step['focus']; select?: Role[]; enter?(p: Pupil): void; done(p: Pupil): boolean; progress?(p: Pupil): number }

const mine = (w: World, r: Role) => w.fleet(1).filter((s) => s.role === r);
const home = (w: World) => w.harbours.find((h) => h.faction === 1);
const lair = (w: World) => w.harbours[0];
const prey = (p: Pupil) => p.w.get(p.mem.prey);
/** A pirate for practice, off your own harbour. */
const target = (p: Pupil, role: Role, crew: number, hull: number, name: string) => {
  // Always in plain sight, and out of reach of ships that would join in unasked.
  const h = home(p.w)!, war = p.w.fleet(1).filter((s) => s.cls.weapons.length); let at = h.dock, best = -1e9;
  for (let i = -6; i <= 6; i++) for (const r of [80, 100, 114]) { const q = p.w.map.nearestOpen({ x: h.x + Math.sin(h.dir + i * 0.17) * r, z: h.z + Math.cos(h.dir + i * 0.17) * r }), near = Math.min(150, ...war.map((s) => dist(s.post, q))), v = near - Math.abs(i) * 3 + r * 0.1 - (p.w.map.joined(q, h.dock) && p.w.visible(1, q.x, q.z) && dist(q, h) < 118 ? 0 : 9999); if (v > best) { best = v; at = q; } }
  const s = p.w.spawn(role, 3, at, h.dir + 1.8, name);
  s.crew = s.maxCrew * crew; s.hull = s.maxHull * hull; s.post = { ...at }; p.mem.prey = s.id;
};

const LESSONS: Lesson[] = [
  { title: 'Look around', how: 'Swipe, use W A S D or push the pointer to the edge of the screen to move. Pinch or roll the wheel to zoom.', done: (p) => dist(p.at, p.from) > 35 || Math.abs(p.at.d - p.from.d) > 35 },
  { title: 'Choose your settlers', how: 'This merchant ship carries your people. Click it.', at: (p) => mine(p.w, 'trader')[0], done: (p) => p.sel.some((s) => s.role === 'trader') },
  { title: 'Found a settlement', how: 'Point at the coast and click where you want your town.', at: (p) => ({ x: p.mem.sx, z: p.mem.sz }), select: ['trader'], done: (p) => !!home(p.w) },
  { title: 'Send a boat fishing', how: 'Click your fishing boat, then click the fish. It fills its hold, then ties up at your pier to unload.', at: (p) => (p.sel.some((s) => s.role === 'boat') ? p.w.shoals.find((s) => s.kind === 'fish') : mine(p.w, 'boat')[0]), select: ['boat'], enter: (p) => { p.mem.fish = p.w.realms[1].fish; }, done: (p) => p.w.fleet(1).some((s) => s.cargo?.kind === 'fish' && s.cargo.amount > 6) },
  { title: 'Build a Shipyard', how: 'Click your town, choose the Shipyard, then a spot on the shore. Warships are built here.', at: (p) => home(p.w), tab: 'buildings', focus: 'yard', done: (p) => !!p.w.has(1, 'yard'), progress: (p) => { const k = home(p.w)?.works; return k ? 1 - k.t / k.total : 0; } },
  { title: 'Dig for amber', how: 'Amber lies on the beach. Click a boat, then click the amber. Better buildings and weapons need it.', at: (p) => p.w.shoals.find((s) => s.kind === 'amber'), select: ['boat'], enter: (p) => { p.mem.amber = p.w.realms[1].amber; }, done: (p) => p.w.realms[1].amber > p.mem.amber || p.w.fleet(1).some((s) => s.cargo?.kind === 'amber' && s.cargo.amount > 4) },
  { title: 'Build a Trireme', how: 'Click your Shipyard, then the Trireme. It has a bronze ram on its bow.', at: (p) => home(p.w), tab: 'ships', focus: 'ram', enter: (p) => p.auto(), done: (p) => mine(p.w, 'ram').length > 0, progress: (p) => { const q = home(p.w)?.queue[0]; return q ? 1 - q.t / 24 : 0; } },
  { title: 'Ram the pirate', how: 'Click your Trireme, press R, then click the pirate. Hit it from the side: that does the most damage.', at: (p) => prey(p), select: ['ram'], enter: (p) => target(p, 'trader', 1, 1, 'Black Gull'), done: (p) => !prey(p) || prey(p)!.faction === 1 },
  { title: 'Board a ship', how: 'A pirate Trireme is short of crew. Select your Marine Galley, press B, then click it. The number shown is your chance of taking it.', at: (p) => prey(p), select: ['boarder'], enter: (p) => { const h = home(p.w)!; if (!mine(p.w, 'boarder').length) p.w.spawn('boarder', 1, h.dock, h.dir); for (const s of mine(p.w, 'ram')) s.orders = [{ k: 'hold' }]; target(p, 'ram', 0.55, 0.6, 'Sea Wolf'); }, done: (p) => { if (!prey(p)) target(p, 'ram', 0.55, 0.6, 'Sea Wolf'); return prey(p)!.faction === 1; } },
  { title: 'Repair at the pier', how: 'Your ships are hurt. Select them, then click the pier. Watch them tie up and mend.', at: (p) => { const h = home(p.w); return h && { x: h.x + Math.sin(h.dir) * 20, z: h.z + Math.cos(h.dir) * 20 }; }, select: ['ram', 'boarder'], enter: (p) => { for (const s of p.w.fleet(1)) if (s.role === 'ram' || s.role === 'boarder') s.hull = Math.min(s.hull, s.maxHull * 0.6); }, done: (p) => p.w.fleet(1).some((s) => s.berth?.stage === 2 && s.role !== 'boat' && s.role !== 'trader') },
  { title: 'Take the pirate fortress', how: (p) => (lair(p.w).hp > lair(p.w).maxHp * 0.15 ? 'Two Catapult Barges have joined you. Drag a box around your warships, then click the fortress. Catapults break the walls first.' : 'The walls are down. Your Marine Galleys are landing to take it.'), at: (p) => lair(p.w), select: ['ram', 'boarder', 'bomber'], enter: (p) => { const h = home(p.w)!; p.w.unveil(1, lair(p.w), 90); for (const r of ['bomber', 'bomber', 'boarder'] as Role[]) p.w.spawn(r, 1, p.w.map.nearestOpen({ x: h.dock.x + p.w.rng.range(-25, 25), z: h.dock.z + p.w.rng.range(5, 30) }), h.dir); }, done: (p) => lair(p.w).faction === 1, progress: (p) => 1 - Math.max(0, lair(p.w).garrison) / lair(p.w).maxGarrison },
];
export const LESSON_COUNT = LESSONS.length;

/** Teaches one thing at a time and moves on when the player has done it. */
export function lesson(p: Pupil): Step | null {
  p.mem.n ??= 0; let L = LESSONS[p.mem.n]; if (!L) return null;
  // Losing the ships a lesson needs never leaves the player stuck.
  if (p.mem.n >= 7 && home(p.w)) for (const r of (L.select ?? []) as Role[]) if (!mine(p.w, r).length) p.w.spawn(r, 1, home(p.w)!.dock, home(p.w)!.dir);
  if (L.done(p)) { p.mem.n++; p.mem.fresh = 1; L = LESSONS[p.mem.n]; if (!L) return null; L.enter?.(p); }
  const v = L.progress?.(p) ?? 0;
  return { title: L.title, how: typeof L.how === 'string' ? L.how : L.how(p), at: L.at?.(p), tab: L.tab, focus: L.focus, select: L.select, progress: v || undefined, n: p.mem.n + 1 };
}
