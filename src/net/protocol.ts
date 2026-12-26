import type {
  Ammo, Building, Craft, FactionId, Gear, Good, Harbour, Helm, Guns, Order,
  Plot, Power, Projectile, Role, Ship, SimEvent, Supply, Treasure, Vec,
} from '../sim/types';
import type { Formation } from '../sim/world';

/** Player-issued commands sent from Guest -> Host (validated against sender's faction). */
export type NetCommand =
  | { k: 'order'; ships: number[]; order: Order; queue?: boolean }
  | { k: 'formation'; ships: number[]; at: Vec; face: number; width?: number; shape: Formation; queue?: boolean; attack?: boolean }
  | { k: 'stop'; ships: number[] }
  | { k: 'clearOrders'; ships: number[] }
  | { k: 'ammo'; ships: number[]; ammo: Ammo }
  | { k: 'firePolicy'; ships: number[]; policy: 'guard' | 'return' | 'silent' }
  | { k: 'aimCrew'; ships: number[]; aimCrew: boolean }
  | { k: 'buildShip'; harbour: number; role: Role }
  | { k: 'cancelBuild'; harbour: number; index: number }
  | { k: 'upgrade'; harbour: number; building: Building; at?: Vec }
  | { k: 'cancelWorks'; harbour: number }
  | { k: 'craft'; craft: Craft }
  | { k: 'power'; power: Power; at?: Vec }
  | { k: 'buyFood'; harbour?: number }
  | { k: 'hire'; harbour: number }
  | { k: 'chart' }
  | { k: 'fit'; ship: number; gear: Gear }
  | { k: 'rally'; harbour: number; at: Vec | null }
  | { k: 'transfer'; ship: number; harbour: number; kind: Supply; amount: number; load: boolean }
  | { k: 'focusFort'; harbour: number; plotId: number; target: number }
  | {
      k: 'fortAction';
      harbour: number;
      plotId?: number;
      action: 'research' | 'produce' | 'repair' | 'replenish' | 'expand' | 'fit' | 'unfocus' | 'scrap' | 'pack' | 'load' | 'unload' | 'install';
      group?: import('../sim/artillery').Group;
      stat?: import('../sim/artillery').Improvement;
      machine?: import('../sim/artillery').Machine;
      source?: 'stock';
      ship?: number;
      index?: number;
    }
  | { k: 'makeShot'; harbour: number }
  | { k: 'claims'; claims: ShipClaimDelta[] };

/** Compact doctrine output for a single ship owned by the Guest (keeps Guest JS local & private). */
export interface ShipClaimDelta {
  id: number;
  helm?: Helm | null;
  guns?: Guns | null;
  sprint?: boolean | null;
  ammo?: Ammo | null;
}

export interface ShipSnap {
  id: number;
  role: Role;
  faction: FactionId;
  name: string;
  x: number;
  z: number;
  h: number;
  speed: number;
  throttle: number;
  hull: number;
  maxHull: number;
  crew: number;
  maxCrew: number;
  stamina: number;
  sprinting: boolean;
  burning: number;
  ammo: Ammo;
  grapple: number;
  ramRun: number;
  boardProgress: number;
  alive: boolean;
  sinkAt: number;
  kills: number;
  cargo: Ship['cargo'];
  freight?: Ship['freight'];
  machines?: Ship['machines'];
  docked: boolean;
  berth?: Ship['berth'];
  gear: Gear | null;
  refit: Ship['refit'];
  firePolicy?: Ship['firePolicy'];
  aimCrew?: boolean;
  marines?: number;
  grain?: boolean;
  orders?: Order[];
}

export interface HarbourSnap extends Record<Building, number> {
  id: number;
  name: string;
  faction: FactionId;
  hq: boolean;
  big: boolean;
  outpost?: boolean;
  x: number;
  z: number;
  dock: Vec;
  dir: number;
  hp: number;
  maxHp: number;
  garrison: number;
  maxGarrison: number;
  works: Harbour['works'];
  plots: Plot[];
  queue: Harbour['queue'];
  rally: Vec | null;
  stores?: Record<Good, number>;
  shot?: number;
  supplied?: boolean;
  arsenal?: Harbour['arsenal'];
  lastHitAt: number;
}

export interface ShoalSnap {
  id: number;
  kind: 'fish' | 'amber';
  x: number;
  z: number;
  fish: number;
  capacity: number;
  returnsAt?: number;
}

export interface RealmSnap {
  fish: number;
  amber: number;
  craft: Record<Craft, number>;
  research?: import('../sim/types').Realm['research'];
  ready: Record<Power, number>;
  until: Record<Power, number>;
  defeated: boolean;
  built: number;
  lost: number;
  sunk: number;
  captured: number;
  earned: number;
}

export interface WorldSnapshot {
  seq: number;
  tick: number;
  time: number;
  wind: { dir: number; strength: number };
  over: { won: boolean; text: string; winner?: FactionId } | null;
  ships: ShipSnap[];
  harbours: HarbourSnap[];
  projectiles: Projectile[];
  shoals: ShoalSnap[];
  treasures: Treasure[];
  realms: Record<FactionId, RealmSnap>;
  /** Packed 10,000-bit fog of war grids for the guest faction (base64), sent periodically. */
  vis?: string;
  exp?: string;
}

/** Reliable control/lobby/command/event messages sent over the reliable RTCDataChannel. */
export type ReliableMsg =
  | { t: 'hello'; name: string; version: string }
  | { t: 'lobby'; scenarioId: string; hostName: string; guestName?: string; hostReady: boolean; guestReady: boolean }
  | { t: 'ready'; ready: boolean }
  | { t: 'start'; scenarioId: string; seed: number; guestFaction: FactionId }
  | { t: 'cmd'; cmd: NetCommand }
  | { t: 'events'; events: SimEvent[] }
  | { t: 'ping'; id: number; sentAt: number }
  | { t: 'pong'; id: number; sentAt: number }
  | { t: 'chat'; from: string; text: string }
  | { t: 'leave' };

/** State snapshot message sent over the unreliable/state RTCDataChannel. */
export type StateMsg = { t: 'snap'; snap: WorldSnapshot };

export type SignalMsg =
  | { t: 'create'; room?: string }
  | { t: 'created'; room: string }
  | { t: 'join'; room: string }
  | { t: 'joined'; room: string }
  | { t: 'peer-joined' }
  | { t: 'peer-left' }
  | { t: 'sdp'; sdp: RTCSessionDescriptionInit }
  | { t: 'ice'; candidate: RTCIceCandidateInit }
  | { t: 'error'; message: string };
