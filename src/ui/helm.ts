import { fbm } from '../sim/rng';
import type { FactionId, Role } from '../sim/types';
import { FACTIONS } from '../sim/defs';
import { HALF, WORLD } from '../sim/map';
import type { World } from '../sim/world';

const tiles: Role[] = ['boat','trader','scout','boarder','ram','bomber','fire','siege','flagship'];
export function vessel(role: Role) {
  const i = tiles.indexOf(role);
  if (i < 0) return '';
  return `<span class="vessel" aria-hidden="true" style="background-position:${i%3*50}% ${Math.floor(i/3)*50}%"></span>`;
}

const points = ['N', 'E', 'S', 'W'];
export function compass(yaw: number, direction: number) {
  const rotation = Math.round(yaw * 180 / Math.PI);
  const arrow = Math.round(180 - direction * 180 / Math.PI + rotation);
  return `<svg viewBox="-36 -36 72 72" aria-hidden="true">
    <circle r="23" fill="#161719" stroke="#978871" stroke-width="1.5"/>
    <g transform="rotate(${rotation})">
      <circle r="20" fill="none" stroke="#d0b374" stroke-dasharray="1 2.927"/>
      ${points.map((p, i) => `<g transform="rotate(${i * 90})">
        <path d="M0-24 5 0H-5Z M13-13 5 0H-5Z" fill="#c5b69c"/>
        <path d="M0-24 5 0H0Z M13-13 5 0H0Z" fill="#756b60"/>
        <text y="4" transform="translate(0 -30) rotate(${-rotation-i*90})" fill="#fff1c3" font-size="12" text-anchor="middle">${p}</text>
      </g>`).join('')}
    </g>
    <g transform="rotate(${arrow})" stroke="#201410" stroke-width="1">
      <path d="M0 21-5 0H5Z" fill="#eee8d8"/><path d="M0-22-6 0H6Z" fill="#ff4123"/>
      <path d="M0-21-5-1H0Z" fill="#ff9b6c" stroke="none"/><circle r="3" fill="#f7d47b"/>
    </g></svg>`;
}

/** Generate the fog once; it contains no information about hidden terrain. */
export function chartFog(size: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!, pixels = g.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const n = Math.round(112 * fbm((i % size) / 40, Math.floor(i / size) / 40, 5));
    pixels.data[4*i] = 28 + n;
    pixels.data[4*i+1] = 53 + n;
    pixels.data[4*i+2] = 68 + n;
    pixels.data[4*i+3] = 255;
  }
  g.putImageData(pixels, 0, 0);
  return canvas;
}

// Thicken the sail emblems to stay legible on a roughly ten-pixel flag.
function flag(g: CanvasRenderingContext2D, faction: FactionId, selected: boolean) {
  const colour = (n: number) => '#' + n.toString(16).padStart(6, '0');
  const { primary, secondary } = FACTIONS[faction];
  g.fillStyle = selected ? '#ffdc48' : '#101518';
  g.fillRect(-11, -9, 22, 18);
  g.fillRect(-11, -10, 3, 24);
  g.fillStyle = '#efcf8c';
  g.fillRect(-11, -10, 1.5, 24);
  g.fillStyle = colour(primary);
  g.fillRect(-9, -7, 18, 14);
  g.fillStyle = colour(secondary);
  if (faction === 1) {
    g.fillRect(-9, -5, 18, 10);
    g.fillStyle = colour(primary);
    g.beginPath();
    for (let i = 0; i < 16; i++) {
      const angle = Math.PI * i / 8, r = i % 2 ? 2.5 : 5;
      g.lineTo(Math.cos(angle) * r, Math.sin(angle) * r);
    }
    g.fill();
  } else if (faction === 2) {
    for (const x of [-6, -1, 4]) g.fillRect(x, -7, 2, 14);
    g.fillStyle = '#efb530';
    g.fillRect(-7, -2, 14, 3);
    g.fillRect(-2, -3, 4, 6);
  } else if (faction === 3) {
    g.fillRect(-5,-5,10,8);
    g.fillRect(-3,3,6,2);
    g.fillStyle = colour(primary);
    g.fillRect(-4,-2,3,3);
    g.fillRect(1,-2,3,3);
  } else g.fillRect(-9, -2, 18, 4);
}

export function chartMarkers(w: World, selected: ReadonlySet<number>, size: number) {
  const pos = (v: number) => (v + HALF) * size / WORLD;
  const ships = w.ships.filter(s => s.alive && w.sees(1, s)).map(s => ({
    s, x: pos(s.x), y: pos(s.z), dx: 0, dy: 0,
  }));
  // Spread overlapping flags locally, without moving the actual order target.
  for (let i = 0; i < ships.length; i++) {
    const a = ships[i];
    for (let j = 0; j < i; j++) {
      const b = ships[j], x = a.x - b.x, y = a.y - b.y;
      if (Math.abs(x) >= 22 || Math.abs(y) >= 18) continue;
      if (Math.abs(x) > Math.abs(y)) {
        const d = (Math.sign(x) * 22 - x) / 2;
        a.dx += d; b.dx -= d;
      } else {
        const d = ((Math.sign(y) || 1) * 18 - y) / 2;
        a.dy += d; b.dy -= d;
      }
    }
  }
  const fit = (p: number, d: number) => Math.round(Math.max(11, Math.min(size - 11, p + Math.max(-10, Math.min(10, d)))));
  // Keep the selected pennant on top even in a crowded harbour.
  ships.sort((a, b) => Number(selected.has(a.s.id)) - Number(selected.has(b.s.id)));
  return ships.map(({ s, x, y, dx, dy }) => ({ s, x: fit(x, dx), y: fit(y, dy) }));
}

export function chartTarget(w: World, selected: ReadonlySet<number>, size: number, x: number, y: number) {
  const hit = chartMarkers(w, selected, size).findLast(m =>
    m.s.role === 'monster' ? Math.hypot(x - m.x, y - m.y) <= 9
      : Math.abs(x - m.x) <= 11 && Math.abs(y - m.y) <= 9);
  return hit ? { x: hit.s.x, z: hit.s.z } : { x: x * WORLD / size - HALF, z: y * WORLD / size - HALF };
}

export function chartShips(g: CanvasRenderingContext2D, w: World, selected: ReadonlySet<number>) {
  for (const { s, x, y } of chartMarkers(w, selected, g.canvas.width)) {
    g.save();
    g.translate(x, y);
    if (s.role === 'monster') {
      g.strokeStyle = '#101518';
      g.lineWidth = 2;
      g.fillStyle = FACTIONS[s.faction].css;
      g.beginPath(); g.arc(0, 0, 9, 0, 2*Math.PI); g.fill(); g.stroke();
    } else {
      flag(g, s.faction, selected.has(s.id));
      if (s.grain) {
        g.translate(9, -7);
        g.rotate(Math.PI / 4);
        g.fillStyle = '#101518';
        g.fillRect(-4, -4, 8, 8);
        g.fillStyle = s.faction === 1 ? '#ffcc56' : '#ff6959';
        g.fillRect(-3, -3, 6, 6);
      }
    }
    g.restore();
  }
}
