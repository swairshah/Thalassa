import type { Berth, LaunchSite } from './berths';
export interface Vec { x: number; z: number }
export type FactionId = 0 | 1 | 2 | 3 | 4;
export type Role = 'siege' | 'scout' | 'boarder' | 'ram' | 'bomber' | 'fire' | 'trader' | 'boat' | 'flagship' | 'monster';
export type Ammo = 'stone' | 'fire' | 'lime';
export type Good = 'fish' | 'amber';
export type Supply = Good | 'shot';
export type Building = 'moorage' | 'yard' | 'workshop' | 'smithy' | 'tower' | 'market' | 'sea' | 'war' | 'school' | 'hall';
/** A weapon from the workshop, fitted to a ship besides its own. */
export type Gear = 'catapult' | 'scorpion';
export type Craft = 'armour' | 'speed' | 'ram' | 'power' | 'range' | 'siegecraft';
export type Power = 'wrath' | 'fury' | 'mending' | 'wind' | 'fire' | 'shield';
export type ShieldTarget = { ship: number } | { harbour: number; fort?: number };
export interface Price { amber: number }
export type ProjectileKind = 'arrows' | 'bolt' | 'stone' | 'fire' | 'lime';

export interface WeaponDef {
  kind: ProjectileKind | 'flame' | 'slam';
  range: number;
  min: number;
  reload: number;
  hull: number;
  crew: number;
  speed: number;
  splash: number;
  spread: number;
  volley: number;
}

export interface ShipClass {
  role: Role;
  name: string;
  plural: string;
  blurb: string;
  hull: number;
  crew: number;
  speed: number;
  turn: number;
  accel: number;
  length: number;
  vision: number;
  ram: number;
  boarding: number;
  weapons: WeaponDef[];
  amber: number;
  fish: number;
  time: number;
  yard: number;
}

export type Helm =
  | { k: 'move'; x: number; z: number; arrive: number; face?: number }
  | { k: 'engage'; target: number; dist?: number }
  | { k: 'keep'; target: number; dist: number }
  | { k: 'board'; target: number }
  | { k: 'ram'; target: number }
  | { k: 'flee'; x: number; z: number }
  | { k: 'dock'; harbour: number }
  | { k: 'assault'; harbour: number; fort?: number }
  | { k: 'steer'; heading: number; throttle: number }
  | { k: 'fish'; shoal: number }
  | { k: 'hold' };

export type Guns = { k: 'free' } | { k: 'ceasefire' } | { k: 'target'; id: number } | { k: 'harbour'; id: number; fort?: number };

export interface Claim<T> { v: T; by: string }

export type Order =
  | { k: 'move'; x: number; z: number; face?: number; cap?: number; attack?: boolean; treasure?: number }
  | { k: 'attack' | 'board' | 'ram' | 'escort'; target: number }
  | { k: 'repair' | 'assault' | 'bombard'; harbour: number; fort?: number }
  | { k: 'patrol'; ax: number; az: number; bx: number; bz: number; leg: number }
  | { k: 'fish'; shoal: number }
  | { k: 'settle'; x: number; z: number; fort?: boolean; convert?: boolean }
  | { k: 'dock'; harbour: number; unload?: boolean }
  /** Sail around an area until all of it has been seen since the order was given. `tx, tz` is where the ship is heading now. */
  | { k: 'scout'; area: Vec[]; since: number; tx?: number; tz?: number; until?: number; home?: Vec }
  /** Carry goods back and forth between home and another harbour. */
  | { k: 'trade'; harbour: number }
  | { k: 'hold' };

export interface Ship {
  machines?: import('./artillery').Machine[];
  id: number;
  cls: ShipClass;
  role: Role;
  faction: FactionId;
  name: string;
  x: number; z: number; h: number; speed: number;
  px: number; pz: number; ph: number;
  throttle: number;
  turnRate?: number;
  passing?: { ship: number; side: number; until: number };
  landing?: Vec & { bed: number };
  hull: number; maxHull: number;
  crew: number; maxCrew: number;
  stamina: number;
  sprinting: boolean;
  burning: number;
  reload: number[];
  ammo: Ammo;
  grapple: number;
  firePolicy?: 'guard' | 'return' | 'silent';
  aimCrew?: boolean;
  marines?: number;
  grain?: boolean;
  ramRun: number;
  boardProgress: number;
  ramCooldown: number;
  orders: Order[];
  helm: Claim<Helm> | null;
  guns: Claim<Guns> | null;
  sprint: Claim<boolean> | null;
  ammoClaim: Claim<Ammo> | null;
  shieldUntil?: number;
  speedCap: number;
  path: Vec[];
  pathGoal: Vec | null;
  pathAt: number;
  stuck: number;
  alive: boolean;
  sinkAt: number;
  lastHitAt: number;
  lastHitBy: number;
  kills: number;
  cargo: { kind: Good | 'trade'; amount: number } | null;
  /** Return here after harvesting unless the quay can no longer receive the cargo. */
  unloadAt?: number;
  /** Manually loaded goods stay aboard until the player unloads them. */
  freight?: Partial<Record<Supply, number>>;
  handling?: { kind: Supply; load: boolean; until: number; harbour: number };
  tradeFrom: number;
  post: Vec;
  say: { text: string; until: number } | null;
  mem: Record<string, unknown>;
  docked: boolean;
  /** Where the ship is tying up: 0 on the way, 1 sliding in, 2 tied, 3 backing out. */
  berth: { b: Berth; stage: 0 | 1 | 2 | 3; t: number } | null;
  /** Where the ship last made headway. If it stops getting anywhere, it squeezes past others until `free`. */
  way: { x: number; z: number; t: number; free: number; detour?: Vec };
  /** Fortune in the boarding under way. */
  luck: number;
  gear: Gear | null;
  /** Gear bought and waiting for the ship to reach a quay. */
  refit: { gear: Gear; t: number } | null;
}

/** Where one building stands, and the way it faces. */
export interface Plot { fortHp?: number; shieldUntil?: number; id: number; what: Building; x: number; z: number; r: number; battery?: import('./artillery').Battery; /** Where ships lie, for a moorage. */ dock?: Vec }

export interface Harbour extends Record<Building, number> {
  shieldUntil?: number;
  sponsor?: number;
  outpost?: boolean;
  stores?: Record<Good, number>;
  shot?: number;
  supplied?: boolean;
  arsenal?: Partial<Record<import('./artillery').Machine, number>>;
  id: number;
  name: string;
  faction: FactionId;
  hq: boolean;
  /** Built on a wide levelled shore, with the long quay. */
  big: boolean;
  x: number; z: number;
  dock: Vec;
  dir: number;
  hp: number; maxHp: number;
  garrison: number; maxGarrison: number;
  /** The building going up, if any. */
  works: { what: Building; t: number; total: number; paid: Price; treasury?: Price; plot: Plot | null } | null;
  plots: Plot[];
  reload: number;
  lastHitAt: number;
  queue: { cls: Role; t: number; paid: { fish: number; amber: number }; site?: LaunchSite }[];
  rally: Vec | null;
}

export interface Projectile {
  flaming?: boolean;
  id: number;
  kind: ProjectileKind;
  faction: FactionId;
  from: number;
  x0: number; y0: number; z0: number;
  x1: number; z1: number;
  t: number; dur: number;
  apex: number;
  hull: number; crew: number; splash: number; volley: number;
  target: number;
  fort?: number;
  mul: number;
}

export interface Treasure extends Vec { id: number; amount: number; until: number; chest: boolean }
/** A place to gather: a fishing ground or an amber bed. `fish` is what is left, whatever the kind. */
export interface Shoal extends Vec {
  id: number;
  kind: 'fish' | 'amber';
  r: number;
  fish: number;
  capacity: number;
  origin: Vec;
  destination?: Vec;
  returnsAt?: number;
}
export interface Region { name: string; x: number; z: number; r: number }

export interface Realm {
  research?: import('./artillery').Research;
  faction: FactionId;
  fish: number;
  amber: number;
  craft: Record<Craft, number>;
  learned: Partial<Record<Power, boolean>>;
  /** When each power can next be called, and when lasting ones end. */
  ready: Record<Power, number>; until: Record<Power, number>;
  explored: Uint8Array;
  visible: Uint8Array;
  defeated: boolean;
  built: number; lost: number; sunk: number; captured: number;
  earned: number;
}

export type SimEvent =
  | { k: 'shot'; x: number; z: number; kind: WeaponDef['kind']; faction: FactionId; h: number; tx: number; tz: number }
  | { k: 'impact'; x: number; z: number; kind: ProjectileKind; hit: boolean; power: number }
  | { k: 'ram'; x: number; z: number; power: number; ship: number; target: number }
  | { k: 'grapple'; x: number; z: number; ship: number; target: number }
  | { k: 'captured'; ship: number; from: FactionId; to: FactionId; x: number; z: number; name: string }
  | { k: 'sunk'; ship: number; x: number; z: number; faction: FactionId; name: string; by: number }
  | { k: 'harbour'; harbour: number; from: FactionId; to: FactionId; name: string }
  | { k: 'towerDown'; harbour: number }
  | { k: 'built'; ship: number; harbour: number; faction: FactionId }
  | { k: 'founded'; harbour: number; faction: FactionId; x: number; z: number }
  | { k: 'fitted'; ship: number; what: Gear; faction: FactionId; x: number; z: number }
  | { k: 'alarm'; text: string; x: number; z: number; interception?: boolean; ship?: number; fort?: number }
  | { k: 'moored'; ship: number; harbour: number; faction: FactionId; x: number; z: number }
  | { k: 'upgraded'; harbour: number; what: string }
  | { k: 'found'; shoal: number; what: 'fish' | 'amber'; x: number; z: number; faction: FactionId }
  | { k: 'power'; what: Power; x: number; z: number; faction: FactionId }
  | { k: 'scouted'; ship: number; faction: FactionId }
  | { k: 'treasure'; x: number; z: number; amount: number; resource: 'amber'; faction: FactionId; ship: number }
  | { k: 'delivered'; ship: number; amount: number; what: Good; faction: FactionId; x: number; z: number }
  | { k: 'hit'; ship: number; by: number }
  | { k: 'harbourHit'; harbour: number; faction: FactionId }
  | { k: 'wave'; n: number; of: number }
  | { k: 'message'; text: string; tone?: 'good' | 'bad' };

export const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.z - b.z);
export const angTo = (a: Vec, b: Vec) => Math.atan2(b.x - a.x, b.z - a.z);
export const wrap = (a: number) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
