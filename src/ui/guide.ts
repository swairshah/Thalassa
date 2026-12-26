import { civil } from '../sim/defs';
import { dist, type Building, type Role, type Vec } from '../sim/types';
import type { World } from '../sim/world';

export interface Step { title: string; how: string; progress?: number; at?: Vec; tab?: 'buildings' | 'ships' | 'workshop' | 'powers'; focus?: Building | Role; select?: Role[]; ship?: number; n?: number }

/** The next useful thing to do, worked out from the state of the war, so it stays right however the player gets there. */
export function guide(w: World): Step | null {
  const r = w.realms[1], home = w.harbours.find((h) => h.faction === 1 && h.hq) ?? w.harbours.find((h) => h.faction === 1);
  const route = w.cyclades, ship = route?.convoy;
  if (route?.home && route.home.faction !== 1 && (ship || route.delivered))
    return {title:`retake ${route.home.name}`,how:'The grain route needs your original home port. Retake it to resume deliveries.',at:route.home};
  if (route && ship) {
    if (ship.faction !== 1) return {title:'recover the grain',how:'Board the captured merchant before it reaches an enemy port.',at:w.sees(1,ship) ? ship : undefined};
    return {title:`escort ${ship.name} · ${route.report}`,how:`Select warships, press G and click the merchant. Persia knows the ${route.destination}, not your course.`,at:ship,select:['trader'],ship:ship.id};
  }
  if (!home) return { title: 'found your first settlement', how: 'Click your settlers, then the coast where you want to live. Fish and amber close by will save your boats a long trip.', at: w.fleet(1).find((s) => s.role === 'trader') ?? w.fleet(1)[0], select: ['trader'] };
  const idle = w.fleet(1).find((s) => s.role === 'boat' && (!s.orders.length || s.orders[0]?.k === 'hold') && !s.helm?.by.includes('Merchant Routine'));
  if (idle) return { title: `give ${idle.name} a job`, how: 'Click the boat, then click fish or amber. It goes back and forth by itself from then on.', select: ['boat'], ship: idle.id, at: idle };
  const known = w.shoals.filter((s) => w.known(1, s)), fish = known.filter((s) => s.kind === 'fish'), amber = known.filter((s) => s.kind === 'amber'), boats = w.fleet(1).filter((s) => s.role === 'boat').length, war = w.fleet(1).filter((s) => !civil(s.role) && s.role !== 'scout').length;
  const has = (b: Building) => w.has(1, b), near = (l: Vec[]) => l.slice().sort((a, b) => dist(a, home) - dist(b, home))[0];
  const raise = (b: Building, title: string, how: string): Step => { const works = home.works; return works ? { title, how: 'The builders are at work. You can watch it go up in the town.', progress: 1 - works.t / works.total, tab: 'buildings', focus: works.what } : { title, how, tab: 'buildings', focus: b }; };
  if (!has('yard') && !fish.length) return { title: 'find fish', how: 'Click a boat, then drag a box over the clouds. It scouts everything inside.', select: ['boat'], at: home.dock };
  if (!has('yard')) return raise('yard', 'build a Shipyard', 'Click your town, then the Shipyard. It lets you build warships.');
  if (!amber.length && !w.fleet(1).some((s) => s.role === 'scout')) return { title: 'build a Scout', how: 'Nobody has found amber yet. A Scout is fast and sees far. Click your town, then Build ships.', tab: 'ships', focus: 'scout', progress: home.queue[0]?.cls === 'scout' ? 1 - home.queue[0].t / 14 : undefined };
  if (!amber.length) return { title: 'find amber', how: 'Amber washes up on beaches. Click your Scout and drag a box along a coast, over the clouds.', select: ['scout'] };
  if (boats < (war < 2 && !has('workshop') ? 5 : 2)) return { title: 'put more boats to work', how: 'Click your town, then Build ships. Select a new boat and click a fishing ground or amber.', progress: boats / 5, tab: 'ships', focus: 'boat' };
  if (r.amber < 40 && !has('smithy') && !has('workshop')) return { title: 'gather amber', how: 'Drag a box around your boats, then click the amber to send them there.', progress: r.amber / 40, at: near(amber), select: ['boat'] };
  if (!has('hall') && war) return raise('hall', 'become a town', 'Choose your town, then Become a town. It unlocks merchant ships, which earn amber through trade, and later the temples.');
  if (has('hall') && w.fleet(1).filter((q) => q.role === 'trader').length < 2 && war) return { title: 'send out merchants', how: 'Click your town, then Build ships. Select a merchant and click a free port to start a trade route.', progress: w.fleet(1).filter((q) => q.role === 'trader').length / 2, tab: 'ships', focus: 'trader' };
  const full = w.fleet(1).length + home.queue.length >= w.fleetCap(1);
  if (war >= 2 && !has('workshop')) return raise('workshop', 'build a Workshop', 'Research speed, armour and stronger rams. Build Catapult Barges at your Shipyard.');
  if (war < 4) return { title: 'build your first warships', how: 'Triremes ram. Marine Galleys board. Four of them will hold off a raid.', progress: war / 4, tab: 'ships', focus: war % 2 ? 'boarder' : 'ram' };
  if (r.amber > 600 && !has('smithy')) return raise('smithy', 'build a Smithy', 'A Smithy opens the Temple of War for fire and shields.');
  if (r.amber > 600 && r.craft.armour + r.craft.ram + r.craft.speed < 2) return { title: 'strengthen your fleet', how: 'Research armour or rams at the Workshop. Every ship gets it at once.', tab: 'workshop' };
  const free = w.harbours.filter((h) => h.faction === 0), taken = w.harbours.filter((h) => h.faction === 1).length;
  if (taken < 2 && free.length) return { title: 'take a free harbour', how: 'Drag a box around your warships, then click it. Catapults break the walls, then marines land.', at: near(free), select: ['ram', 'boarder', 'bomber', 'fire', 'flagship'] };
  const rock = w.harbours[1]; if (war >= 10 && rock?.faction === 3 && rock.name === 'Gull Rock') return { title: 'silence Gull Rock', how: 'The raids come from here and will not stop until you take it. Bring a catapult for the walls and marines to land.', at: rock, select: ['ram', 'boarder', 'bomber', 'fire', 'flagship'] };
  if (!has('smithy')) return raise('smithy', 'build a Smithy', 'Unlock the Temple of War for fire and shields.');
  if (r.craft.armour + r.craft.ram + r.craft.speed === 0) return { title: 'buy an upgrade', how: 'Research armour or rams at the Workshop.', tab: 'workshop' };
  if (!has('war')) return raise('war', 'build a Temple of War', 'Learn Power of Fire to unlock Fire Siphons at the Shipyard. Cast it for burning stones, or learn Shield or War Cry.');
  if (!has('sea')) return raise('sea', 'build a Temple of the Sea', 'Learn Fair Wind, Mending Tide or Wrath of the Sea. Each cast costs amber.');
  if (war < 14 && full && home.moorage < 3) return raise('moorage', 'make room for more ships', 'Your fleet is at its limit. A Moorage holds four more ships.');
  if (war < 14 && !full) return { title: 'gather a war fleet', how: 'Halikarnassos is well defended. Bring at least fourteen warships.', progress: war / 14, tab: 'ships', focus: 'bomber' };
  const foe = w.harbours.find((h) => h.faction === 2); return foe ? { title: `attack ${foe.name}`, how: 'Bring catapults for the walls and marines to land. Keep a power ready.', at: foe, select: ['ram', 'boarder', 'bomber', 'fire', 'flagship'] } : null;
}
