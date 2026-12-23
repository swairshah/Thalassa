import type { World } from '../src/sim/world';

/** Founds the player's first settlement on the nearest good coast, as a person would. */
export function found(w: World) {
  w.step(); const s = w.fleet(1).find((q) => q.role === 'trader')!; let best = null, bd = Infinity;
  for (let x = -200; x <= 200; x += 5) for (let z = -200; z <= 200; z += 5) { const p = { x: s.x + x, z: s.z + z }, d = Math.hypot(x, z); if (d < bd && !w.canSettle(1, s, p)) { bd = d; best = p; } }
  if (!best || !w.settle(1, s, best)) throw new Error('No coast to settle'); for (const q of w.fleet(1)) q.orders = []; return w.harbours[w.harbours.length - 1];
}
