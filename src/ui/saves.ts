import { Runtime } from '../doctrine/runtime';
import { MISSIONS, startMission, type Mission } from '../sim/missions';
import type { Formation, World } from '../sim/world';
import type { Pupil } from './lessons';

export const SLOT_COUNT = 6;
const VERSION = 1;

export interface CommandState {
  camera: { x: number; z: number; d: number; yaw: number };
  tilt: number;
  follow: number | null;
  selection: Set<number>;
  groups: Record<string, number[]>;
  port: number | null;
  site: { h: number; id: number } | null;
  shape: Formation;
  speed: number;
  acc: number;
  pupil: Pick<Pupil, 'from' | 'mem'>;
  firstHauls: Set<string>;
}

export function capture(slot: number, m: Mission, w: World, rt: Runtime, commands: CommandState) {
  return structuredClone({
    version: VERSION, slot, savedAt: Date.now(), mission: m.id, commands,
    world: w.snapshot(), runtime: rt.snapshot(),
  });
}
export type Save = ReturnType<typeof capture>;

export function restore(save: Save, library: Record<string, string>) {
  const m = MISSIONS.find(m => m.id === save.mission);
  if (save.version !== VERSION || !m || !Number.isFinite(save.commands.camera.d) ||
      !(save.commands.selection instanceof Set) || !Number.isFinite(save.world.state.time))
    throw new Error('Incompatible save');
  const rt = new Runtime();
  for (const [id, source] of Object.entries(library)) rt.define(id, source);
  const w = startMission(m, rt);
  w.restore(save.world);
  rt.restore(save.runtime);
  return { m, w, rt, commands: save.commands };
}

/** IndexedDB preserves shared references, typed fog grids, Sets and infinite timers. */
async function transaction<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('thalassa.saves', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('games', { keyPath: 'slot' });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => resolve(open.result);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('games', mode);
      const request = run(tx.objectStore('games'));
      tx.onabort = () => reject(tx.error);
      tx.oncomplete = () => resolve(request.result);
    });
  } finally { db.close(); }
}

export const readSlots = () => transaction<Save[]>('readonly', store => store.getAll());

/** Check the slot shown when choosing Replace, under the same lock as the write. */
export async function writeSlot(save: Save, expected?: number) {
  let changed = false;
  await transaction('readwrite', store => {
    const current = store.get(save.slot);
    current.onsuccess = () => {
      changed = current.result?.savedAt !== expected;
      if (!changed) store.put({ ...save, savedAt: Math.max(save.savedAt, (expected ?? 0) + 1) });
    };
    return current;
  });
  return !changed;
}

export function describe(save: Save) {
  const m = MISSIONS.find(m => m.id === save.mission), time = Math.floor(save.world?.state?.time);
  if (!m || save.version !== VERSION || !Number.isFinite(time)) return 'Incompatible save';
  const clock = `${Math.floor(time / 60)}:${String(time % 60).padStart(2, '0')}`;
  return `${m.title} · ${clock} <small>${new Date(save.savedAt).toLocaleString()}</small>`;
}
