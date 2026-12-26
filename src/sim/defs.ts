import type { Building, Craft, FactionId, Gear, Power, Price, Role, ShipClass, WeaponDef } from './types';

const W = (w: Partial<WeaponDef> & Pick<WeaponDef, 'kind' | 'range' | 'reload' | 'hull' | 'crew'>): WeaponDef =>
  ({ min: 0, speed: 50, splash: 6, spread: 0.05, volley: 1, ...w });

export const CLASSES: Record<Role, ShipClass> = {
  siege: {
    role: 'siege', name: 'Siege Ship', plural: 'Siege Ships', blurb: 'A deep hull carrying a ballista and heavy catapult.',
    hull: 1200, crew: 48, speed: 8, turn: 0.5, accel: 2.4, length: 24, vision: 185, ram: 0, boarding: 0.8,
    weapons: [W({ kind: 'stone', range: 140, min: 35, reload: 8, hull: 55, crew: 2 }), W({ kind: 'bolt', range: 85, min: 18, reload: 4, hull: 14, crew: 1, speed: 75, splash: 5 })],
    amber: 900, fish: 800, time: 52, yard: 1,
  },
  scout: {
    role: 'scout', name: 'Pentekonter', plural: 'Scouts', blurb: 'Fast eyes of the fleet. Outruns everything, fights nothing.',
    hull: 95, crew: 14, speed: 17.5, turn: 1.15, accel: 6, length: 13, vision: 165, ram: 0, boarding: 0.6,
    weapons: [W({ kind: 'arrows', range: 46, reload: 2.6, hull: 3, crew: 1.1, volley: 6 })],
    amber: 120, fish: 40, time: 14, yard: 0,
  },
  boarder: {
    role: 'boarder', name: 'Marine Galley', plural: 'Boarders', blurb: 'Sixty hoplites and grapnels. Takes ships and harbours intact.',
    hull: 200, crew: 60, speed: 13.6, turn: 0.85, accel: 4, length: 17, vision: 110, ram: 0, boarding: 1.6,
    weapons: [W({ kind: 'arrows', range: 40, reload: 3, hull: 3.5, crew: 1.6, volley: 8 })],
    amber: 260, fish: 120, time: 24, yard: 1,
  },
  ram: {
    role: 'ram', name: 'Trireme', plural: 'Rams', blurb: 'Bronze beak, 170 oars. Sprint and strike the flank at speed.',
    hull: 230, crew: 32, speed: 15.2, turn: 0.9, accel: 5.4, length: 18, vision: 115, ram: 1, boarding: 0.9,
    weapons: [W({ kind: 'bolt', range: 56, reload: 3.6, hull: 10, crew: 0.8, speed: 75, splash: 5 })],
    amber: 280, fish: 90, time: 24, yard: 1,
  },
  bomber: {
    role: 'bomber', name: 'Catapult Barge', plural: 'Bombers', blurb: 'Outranges everything. Helpless when anything gets close.',
    hull: 165, crew: 20, speed: 9.8, turn: 0.55, accel: 2.4, length: 18, vision: 120, ram: 0, boarding: 0.6,
    weapons: [W({ kind: 'stone', range: 112, min: 26, reload: 5.4, hull: 34, crew: 1.6, speed: 38, splash: 7, spread: 0.045 })],
    amber: 340, fish: 80, time: 30, yard: 1,
  },
  fire: {
    role: 'fire', name: 'Fire Siphon', plural: 'Fire ships', blurb: 'Pours burning naphtha at arm’s length. Fire spreads.',
    hull: 150, crew: 18, speed: 15, turn: 1, accel: 5, length: 15, vision: 105, ram: 0, boarding: 0.6,
    weapons: [W({ kind: 'flame', range: 27, reload: 0.25, hull: 2.1, crew: 0.1 })],
    amber: 320, fish: 100, time: 26, yard: 1,
  },
  trader: {
    role: 'trader', name: 'Merchantman', plural: 'Traders', blurb: 'Fishes shoals and runs cargo between harbours.',
    hull: 120, crew: 8, speed: 11.4, turn: 0.75, accel: 3, length: 11, vision: 90, ram: 0, boarding: 0.4,
    weapons: [], amber: 140, fish: 0, time: 12, yard: 0,
  },
  boat: {
    role: 'boat', name: 'Fishing Boat', plural: 'Boats', blurb: 'Small and cheap. Finds and gathers fish and amber.',
    hull: 55, crew: 4, speed: 13, turn: 1.3, accel: 5, length: 8, vision: 95, ram: 0, boarding: 0.3,
    weapons: [], amber: 45, fish: 0, time: 6, yard: 0,
  },
  flagship: {
    role: 'flagship', name: 'Royal Quinquereme', plural: 'Flagships', blurb: 'Twin catapults, eighty marines. Nearby ships reload faster.',
    hull: 540, crew: 90, speed: 12, turn: 0.6, accel: 3.2, length: 24, vision: 140, ram: 0.8, boarding: 1.4,
    weapons: [
      W({ kind: 'stone', range: 98, min: 18, reload: 5, hull: 30, crew: 1.6, speed: 40, splash: 7 }),
      W({ kind: 'bolt', range: 60, reload: 3, hull: 11, crew: 1, speed: 75, splash: 5 }),
      W({ kind: 'arrows', range: 44, reload: 2.4, hull: 4, crew: 2, volley: 12 }),
    ],
    amber: 900, fish: 300, time: 60, yard: 2,
  },
  monster: {
    role: 'monster', name: 'Kraken', plural: 'Krakens', blurb: 'The old thing under the strait.',
    hull: 1100, crew: 200, speed: 10, turn: 1.4, accel: 5, length: 22, vision: 90, ram: 0, boarding: 9,
    weapons: [W({ kind: 'slam', range: 25, reload: 3, hull: 34, crew: 3 })],
    amber: 3200, fish: 0, time: 0, yard: 99,
  },
};

export const BUILDABLE: Role[] = ['boat', 'trader', 'scout', 'boarder', 'ram', 'bomber', 'fire', 'siege', 'flagship'];

export const FACTIONS: Record<FactionId, { name: string; adj: string; css: string; primary: number; secondary: number; hull: number }> = {
  0: { name: 'Free Cities', adj: 'neutral', css: '#cfc6ae', primary: 0xd9d0b8, secondary: 0x9a9079, hull: 0x7a5a3c },
  1: { name: 'Hellenic League', adj: 'Greek', css: '#f0643c', primary: 0xd8432a, secondary: 0xf6ead2, hull: 0x8a5a34 },
  2: { name: 'Persian Empire', adj: 'Persian', css: '#b48cff', primary: 0x6a35b8, secondary: 0xe9d9a6, hull: 0x54382a },
  3: { name: 'Sea Peoples', adj: 'raider', css: '#e8c93a', primary: 0x20242a, secondary: 0xd9a520, hull: 0x3f3128 },
  4: { name: 'The Deep', adj: 'monstrous', css: '#4fd6b8', primary: 0x1f6b5c, secondary: 0x89e0c4, hull: 0x1f4a48 },
};

export interface BuildingDef { name: string; max: number; cost: Price[]; time: number; needs?: Building[]; blurb: string; gives: string }
const price = (amber: number): Price => ({ amber });
export const BUILDINGS: Record<Building, BuildingDef> = {
  moorage: { name: 'Moorage', max: 3, cost: [price(120), price(240), price(400)], time: 14, blurb: 'Covered slips along the quay.', gives: 'Room for 4 more ships, and more ships repair at once.' },
  yard: { name: 'Shipyard', max: 2, cost: [price(180), price(480)], time: 20, blurb: 'Where warships are laid down.', gives: 'Builds triremes and marine galleys. Improve it into a Dock for the flagship, faster building and bigger merchant holds.' },
  market: { name: 'Market', max: 3, cost: [price(140), price(280), price(460)], time: 14, blurb: 'Stalls for merchants from every island.', gives: 'Sell nearby ships and stored weapons for 50%, 60% or 70% of their value. Buy fish and improve trade.' },
  workshop: { name: 'Workshop', max: 1, cost: [price(250)], time: 22, needs: ['yard'], blurb: 'Timber, sinew and engineers.', gives: 'Research armour, rams and siege engines. Build weapons for ships and forts.' },
  smithy: { name: 'Smithy', max: 1, cost: [price(240)], time: 22, needs: ['yard'], blurb: 'Bronze for hulls and beaks.', gives: 'Improve fleet speed and unlock the Temple of War.' },
  tower: { name: 'Fortress', max: 4, cost: [price(180), price(300), price(470), price(690)], time: 24, blurb: 'Walls and catapults over the harbour.', gives: 'Stronger walls, a larger garrison and faster shots.' },
  sea: { name: 'Temple of the Sea', max: 1, cost: [price(410)], time: 30, needs: ['hall', 'workshop'], blurb: 'Command the wind and tides.', gives: 'Learn Fair Wind, Mending Tide and Wrath of the Sea.' },
  war: { name: 'Temple of War', max: 1, cost: [price(430)], time: 30, needs: ['hall', 'smithy'], blurb: 'Offerings in amber, answered in battle.', gives: 'Learn Power of Fire to unlock Fire Siphons, or study Ammunition Shield and War Cry.' },
  school: { name: 'Sage School', max: 1, cost: [price(290)], time: 24, needs: ['hall'], blurb: 'Star charts, tides and arguments.', gives: 'Ships see further, and every upgrade costs a quarter less.' },
  hall: { name: 'Town', max: 1, cost: [price(215)], time: 18, blurb: 'A settlement becomes a town.', gives: 'Local forts grow to Medium within the fort limit. Unlocks temples, the Sage School and merchant ships.' },
};
/** Buildings that stand on a plot. Becoming a town is not one of them. */
export const BUILDING_LIST = (Object.keys(BUILDINGS) as Building[]).filter((b) => b !== 'hall');
export const UPGRADES = BUILDINGS;
export type Upgrade = Building;
/** What a ship needs besides the shipyard level in its class. */
export const SHIP_NEEDS: Partial<Record<Role, Building>> = { bomber: 'workshop', trader: 'hall' };
export const CRAFTS: Record<Craft, { name: string; max: number; cost: Price[]; blurb: string }> = {
  armour: { name: 'Bronze plating', max: 3, cost: [price(220), price(380), price(590)], blurb: 'Every hull takes 11% less damage for each level.' },
  speed: { name: 'Long oars', max: 3, cost: [price(180), price(320), price(510)], blurb: 'Every ship is 6% faster for each level.' },
  power: { name: 'Twisted sinew', max: 3, cost: [price(210), price(370), price(570)], blurb: 'Every ship weapon hits 14% harder for each level.' },
  range: { name: 'Long arms', max: 3, cost: [price(195), price(340), price(540)], blurb: 'Every ship weapon reaches 8% further for each level.' },
  ram: { name: 'Bronze beaks', max: 3, cost: [price(210), price(370), price(570)], blurb: 'Rams hit 22% harder for each level.' },
  siegecraft: { name: 'Siegecraft', max: 1, cost: [price(480)], blurb: 'Unlock Siege Ships at the Shipyard, heavy catapults for forts and quicklime for ship catapults.' },
};
/** Which building sells each craft. */
export const CRAFT_AT: Record<Craft, Building> = { armour: 'workshop', speed: 'smithy', ram: 'workshop', power: 'workshop', range: 'workshop', siegecraft: 'workshop' };
export const GEAR: Record<Gear, { name: string; cost: Price; blurb: string; weapon: WeaponDef }> = {
  scorpion: { name: 'Scorpion', cost: price(100), blurb: 'Fast bolts that thin out a crew.', weapon: W({ kind: 'bolt', range: 64, reload: 2.8, hull: 8, crew: 2.2, speed: 80, splash: 4 }) },
  catapult: { name: 'Catapult', cost: price(175), blurb: 'Heavy stones that break hulls and walls from afar.', weapon: W({ kind: 'stone', range: 90, min: 24, reload: 7, hull: 24, crew: 1.2, speed: 38, splash: 7 }) },
};
/** What a boat needs to found a settlement. */
export const SETTLE = { cost: price(240), apart: 105, names: ['Delos', 'Paros', 'Syros', 'Melos', 'Kythera', 'Thera', 'Andros', 'Kea', 'Lemnos', 'Skyros'] };

export const POWERS: Record<Power, { name: string; temple: 'war' | 'sea'; learn: number; amber: number; wait: number; lasts: number; radius: number; blurb: string }> = {
  wind: { name: 'Fair Wind', temple:'sea', learn:120, amber:25, wait:60, lasts:30, radius:0, blurb:'Your fleet sails 35% faster for 30s.' },
  mending: { name: 'Mending Tide', temple:'sea', learn:180, amber:45, wait:60, lasts:0, radius:55, blurb:'Extinguish fires and restore 40% hull and 25% crew in a circle.' },
  wrath: { name: 'Wrath of the Sea', temple:'sea', learn:270, amber:60, wait:75, lasts:0, radius:42, blurb:'Break a wave over enemy ships in a circle.' },
  fire: { name:'Power of Fire', temple:'war', learn:320, amber:70, wait:75, lasts:25, radius:0, blurb:'Ship and fort catapults hurl burning stones for 25s. +50% impact damage. Unlocks Fire Siphons and fire pots.' },
  shield: { name:'Ammunition Shield', temple:'war', learn:220, amber:45, wait:0, lasts:20, radius:0, blurb:'Block incoming projectiles for 20s on one ship, tower or town. Rams and boarding still work.' },
  fury: { name:'War Cry', temple:'war', learn:160, amber:40, wait:80, lasts:25, radius:0, blurb:'For 25s your fleet reloads faster and fights harder on deck.' },
};
export const civil = (r: Role) => r === 'trader' || r === 'boat';

export const SHIP_NAMES: Record<FactionId, string[]> = {
  0: ['Wanderer'],
  1: ['Argo', 'Nike', 'Thetis', 'Halcyon', 'Amphitrite', 'Kalliope', 'Artemisia', 'Galene', 'Eos', 'Aigle', 'Delphis', 'Euryale', 'Hebe', 'Iris', 'Kymothoe', 'Leto', 'Nereis', 'Okyrhoe', 'Paralos', 'Salaminia', 'Theoris', 'Xanthe', 'Zephyra', 'Antigone', 'Doris', 'Melite', 'Pherousa', 'Skylla', 'Tyche', 'Aura', 'Electra', 'Phoebe'],
  2: ['Anahita', 'Simurgh', 'Mithra', 'Tishtrya', 'Atar', 'Rashnu', 'Vayu', 'Zurvan', 'Haoma', 'Verethra', 'Arta', 'Khshathra', 'Spenta', 'Daena', 'Ashi', 'Sraosha', 'Hvare', 'Mah', 'Apam', 'Yima'],
  3: ['Bone Gull', 'Black Oar', 'Wolf’s Tooth', 'Widow', 'Salt Hag', 'Red Tide', 'Carrion', 'Grim Tern', 'Old Hunger', 'Knucklebone', 'Rotgut', 'Gallows', 'Sea Louse', 'Hookjaw'],
  4: ['Kraken'],
};
