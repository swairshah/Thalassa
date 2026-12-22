import type { FactionId, Role, ShipClass, WeaponDef } from './types';

const W = (w: Partial<WeaponDef> & Pick<WeaponDef, 'kind' | 'range' | 'reload' | 'hull' | 'crew'>): WeaponDef =>
  ({ min: 0, speed: 50, splash: 6, spread: 0.05, volley: 1, ...w });

export const CLASSES: Record<Role, ShipClass> = {
  scout: {
    role: 'scout', name: 'Pentekonter', plural: 'Scouts', blurb: 'Fast eyes of the fleet. Outruns everything, fights nothing.',
    hull: 95, crew: 14, speed: 17.5, turn: 1.15, accel: 6, length: 13, vision: 165, ram: 0, boarding: 0.6,
    weapons: [W({ kind: 'arrows', range: 46, reload: 2.6, hull: 3, crew: 1.1, volley: 6 })],
    gold: 120, fish: 40, time: 14, yard: 1,
  },
  boarder: {
    role: 'boarder', name: 'Marine Galley', plural: 'Boarders', blurb: 'Sixty hoplites and grapnels. Takes ships and harbours intact.',
    hull: 200, crew: 60, speed: 13.6, turn: 0.85, accel: 4, length: 17, vision: 110, ram: 0, boarding: 1.6,
    weapons: [W({ kind: 'arrows', range: 40, reload: 3, hull: 3.5, crew: 1.6, volley: 8 })],
    gold: 260, fish: 120, time: 24, yard: 1,
  },
  ram: {
    role: 'ram', name: 'Trireme', plural: 'Rams', blurb: 'Bronze beak, 170 oars. Sprint and strike the flank at speed.',
    hull: 230, crew: 32, speed: 15.2, turn: 0.9, accel: 5.4, length: 18, vision: 115, ram: 1, boarding: 0.9,
    weapons: [W({ kind: 'bolt', range: 56, reload: 3.6, hull: 10, crew: 0.8, speed: 75, splash: 5 })],
    gold: 280, fish: 90, time: 24, yard: 1,
  },
  bomber: {
    role: 'bomber', name: 'Catapult Barge', plural: 'Bombers', blurb: 'Outranges everything. Helpless when anything gets close.',
    hull: 165, crew: 20, speed: 9.8, turn: 0.55, accel: 2.4, length: 18, vision: 120, ram: 0, boarding: 0.6,
    weapons: [W({ kind: 'stone', range: 112, min: 26, reload: 5.4, hull: 34, crew: 1.6, speed: 38, splash: 7, spread: 0.045 })],
    gold: 340, fish: 80, time: 30, yard: 2,
  },
  fire: {
    role: 'fire', name: 'Fire Siphon', plural: 'Fire ships', blurb: 'Pours burning naphtha at arm’s length. Fire spreads.',
    hull: 150, crew: 18, speed: 15, turn: 1, accel: 5, length: 15, vision: 105, ram: 0, boarding: 0.6,
    weapons: [W({ kind: 'flame', range: 27, reload: 0.25, hull: 2.1, crew: 0.1 })],
    gold: 320, fish: 100, time: 26, yard: 2,
  },
  trader: {
    role: 'trader', name: 'Merchantman', plural: 'Traders', blurb: 'Fishes shoals and runs cargo between harbours.',
    hull: 120, crew: 8, speed: 11.4, turn: 0.75, accel: 3, length: 14, vision: 90, ram: 0, boarding: 0.4,
    weapons: [], gold: 140, fish: 0, time: 12, yard: 1,
  },
  flagship: {
    role: 'flagship', name: 'Royal Quinquereme', plural: 'Flagships', blurb: 'Twin catapults, eighty marines. Nearby ships reload faster.',
    hull: 540, crew: 90, speed: 12, turn: 0.6, accel: 3.2, length: 24, vision: 140, ram: 0.8, boarding: 1.4,
    weapons: [
      W({ kind: 'stone', range: 98, min: 18, reload: 5, hull: 30, crew: 1.6, speed: 40, splash: 7 }),
      W({ kind: 'bolt', range: 60, reload: 3, hull: 11, crew: 1, speed: 75, splash: 5 }),
      W({ kind: 'arrows', range: 44, reload: 2.4, hull: 4, crew: 2, volley: 12 }),
    ],
    gold: 900, fish: 300, time: 60, yard: 2,
  },
  monster: {
    role: 'monster', name: 'Kraken', plural: 'Krakens', blurb: 'The old thing under the strait.',
    hull: 1100, crew: 200, speed: 10, turn: 1.4, accel: 5, length: 22, vision: 90, ram: 0, boarding: 9,
    weapons: [W({ kind: 'slam', range: 25, reload: 3, hull: 34, crew: 3 })],
    gold: 3200, fish: 0, time: 0, yard: 99,
  },
};

export const BUILDABLE: Role[] = ['trader', 'scout', 'boarder', 'ram', 'bomber', 'fire', 'flagship'];

export const FACTIONS: Record<FactionId, { name: string; adj: string; css: string; primary: number; secondary: number; hull: number }> = {
  0: { name: 'Free Cities', adj: 'neutral', css: '#cfc6ae', primary: 0xd9d0b8, secondary: 0x9a9079, hull: 0x7a5a3c },
  1: { name: 'Hellenic League', adj: 'Greek', css: '#f0643c', primary: 0xd8432a, secondary: 0xf6ead2, hull: 0x8a5a34 },
  2: { name: 'Persian Empire', adj: 'Persian', css: '#b48cff', primary: 0x6a35b8, secondary: 0xe9d9a6, hull: 0x54382a },
  3: { name: 'Sea Peoples', adj: 'raider', css: '#e8c93a', primary: 0x20242a, secondary: 0xd9a520, hull: 0x3f3128 },
  4: { name: 'The Deep', adj: 'monstrous', css: '#4fd6b8', primary: 0x1f6b5c, secondary: 0x89e0c4, hull: 0x1f4a48 },
};

export const UPGRADES = {
  tower: { max: 3, cost: [0, 250, 400, 650], name: 'Tower' },
  yard: { max: 2, cost: [0, 200, 450], name: 'Shipyard' },
  market: { max: 3, cost: [0, 220, 380, 600], name: 'Market' },
} as const;
export type Upgrade = keyof typeof UPGRADES;

export const SHIP_NAMES: Record<FactionId, string[]> = {
  0: ['Wanderer'],
  1: ['Argo', 'Nike', 'Thetis', 'Halcyon', 'Amphitrite', 'Kalliope', 'Artemisia', 'Galene', 'Eos', 'Aigle', 'Delphis', 'Euryale', 'Hebe', 'Iris', 'Kymothoe', 'Leto', 'Nereis', 'Okyrhoe', 'Paralos', 'Salaminia', 'Theoris', 'Xanthe', 'Zephyra', 'Antigone', 'Doris', 'Melite', 'Pherousa', 'Skylla', 'Tyche', 'Aura', 'Electra', 'Phoebe'],
  2: ['Anahita', 'Simurgh', 'Mithra', 'Tishtrya', 'Atar', 'Rashnu', 'Vayu', 'Zurvan', 'Haoma', 'Verethra', 'Arta', 'Khshathra', 'Spenta', 'Daena', 'Ashi', 'Sraosha', 'Hvare', 'Mah', 'Apam', 'Yima'],
  3: ['Bone Gull', 'Black Oar', 'Wolf’s Tooth', 'Widow', 'Salt Hag', 'Red Tide', 'Carrion', 'Grim Tern', 'Old Hunger', 'Knucklebone', 'Rotgut', 'Gallows', 'Sea Louse', 'Hookjaw'],
  4: ['Kraken'],
};
