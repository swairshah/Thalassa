import { clamp, type FactionId, type Role, type Vec } from '../sim/types';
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

const flagWidth = 20, flagHeight = 16;

function flag(g: CanvasRenderingContext2D, faction: FactionId, selected: boolean) {
  const colour = (n: number) => '#' + n.toString(16).padStart(6, '0');
  const { primary, secondary } = FACTIONS[faction];
  g.save();
  g.fillStyle = '#0b161c';
  g.fillRect(-10, -8, 3, 20);
  g.fillStyle = '#f3d99d';
  g.fillRect(-9.5, -9, 1.5, 20);
  const cloth = new Path2D('M-8 -6 Q-4 -8 1 -6 T10 -6 L8 0 L10 5 Q6 7 1 5 T-8 6 Z');
  g.lineJoin = 'round';
  g.lineWidth = selected ? 4 : 2.5;
  g.strokeStyle = selected ? '#ffdf78' : '#09151c';
  g.stroke(cloth);
  g.clip(cloth);
  g.fillStyle = faction === 1 ? '#cc3825' : colour(primary);
  g.fillRect(-9, -8, 20, 16);
  g.fillStyle = colour(secondary);
  if (faction === 1) {
    g.translate(-1, -1);
    g.beginPath();
    for (let i = 0; i < 16; i++) {
      const angle = Math.PI * i / 8, r = i % 2 ? 2.5 : 5;
      g.lineTo(Math.cos(angle) * r, Math.sin(angle) * r);
    }
    g.fill();
  } else if (faction === 2) {
    g.fillStyle = '#ffcf61';
    g.fill(new Path2D('M-7 -3L0 -1L7 -3L4 1H-4Z'));
    g.beginPath(); g.arc(0, -1, 3.5, 0, 2 * Math.PI); g.fill();
  } else if (faction === 3) {
    g.fillRect(-5,-5,10,8);
    g.fillRect(-3,3,6,2);
    g.fillStyle = colour(primary);
    g.fillRect(-4,-2,3,3);
    g.fillRect(1,-2,3,3);
  } else g.fillRect(-9, -2, 18, 4);
  const silk = g.createLinearGradient(-8, 0, 10, 2);
  silk.addColorStop(0, '#fff7bd66');
  silk.addColorStop(.35, '#ffffff00');
  silk.addColorStop(.7, '#0b07155e');
  silk.addColorStop(1, '#fff4bc47');
  g.fillStyle = silk;
  g.fillRect(-10, -8, 22, 17);
  g.restore();
}

export function chartWindow(center?: Vec) {
  const span = center ? WORLD * .7 : WORLD;
  const edge = (v: number) => clamp(v - span/2, -HALF, HALF - span);
  const left = edge(center?.x ?? 0), top = edge(center?.z ?? 0);
  return { left, top, span, point: (u: number, v: number) => ({ x:left + u*span, z:top + v*span }) };
}

export function chartMarkers(w: World, selected: ReadonlySet<number>, size: number, frame = chartWindow()) {
  const { left, top, span } = frame;
  const ships = w.ships.filter(s => s.alive && s.x >= left && s.x <= left+span && s.z >= top && s.z <= top+span && w.sees(w.me, s)).map(s => ({
    s, x: (s.x-left)*size/span, y: (s.z-top)*size/span, dx: 0, dy: 0,
  }));
  // Small groups can spread out. Tight formations need narrower pennants too.
  for (let i = 0; i < ships.length; i++) {
    const a = ships[i];
    for (let j = 0; j < i; j++) {
      const b = ships[j], x = a.x - b.x, y = a.y - b.y;
      if (Math.abs(x) >= flagWidth || Math.abs(y) >= flagHeight) continue;
      if (Math.abs(x) > Math.abs(y)) {
        const d = (Math.sign(x) * flagWidth - x) / 2;
        a.dx += d; b.dx -= d;
      } else {
        const d = ((Math.sign(y) || 1) * flagHeight - y) / 2;
        a.dy += d; b.dy -= d;
      }
    }
  }
  const fit = (p: number, d: number) => Math.round(Math.max(11, Math.min(size - 11, p + Math.max(-12, Math.min(12, d)))));
  const markers = ships.map(({ s, x, y, dx, dy }) => ({ s, x: fit(x, dx), y: fit(y, dy), scale: 1 }));
  for (let i = 0; i < markers.length; i++) for (let j = 0; j < i; j++) {
    const a = markers[i], b = markers[j];
    const gap = Math.max(Math.abs(a.x - b.x) / flagWidth, Math.abs(a.y - b.y) / flagHeight);
    if (gap >= 1) continue;
    const scale = Math.max(.78, gap);
    a.scale = Math.min(a.scale, scale);
    b.scale = Math.min(b.scale, scale);
  }
  // Keep the selected pennant on top even in a crowded harbour.
  return markers.sort((a, b) => Number(selected.has(a.s.id)) - Number(selected.has(b.s.id)));
}

export function chartTarget(w: World, selected: ReadonlySet<number>, size: number, x: number, y: number, frame = chartWindow()) {
  const hit = chartMarkers(w, selected, size, frame).findLast(m => {
    const dx = (x - m.x) / m.scale, dy = (y - m.y) / m.scale;
    if (m.s.role === 'monster') return Math.hypot(dx, dy) <= 9;
    return (Math.abs(dx) <= flagWidth / 2 && Math.abs(dy) <= flagHeight / 2)
      || (dx >= -10 && dx <= -7 && dy >= -9 && dy <= 12)
      || (m.s.grain && Math.abs(dx - 9) + Math.abs(dy + 7) <= 6);
  });
  return hit ? { x: hit.s.x, z: hit.s.z } : frame.point(x/size,y/size);
}

export function chartShips(g: CanvasRenderingContext2D, w: World, selected: ReadonlySet<number>, frame: ReturnType<typeof chartWindow>) {
  for (const { s, x, y, scale } of chartMarkers(w, selected, g.canvas.width,frame)) {
    g.save();
    g.translate(x, y);
    g.scale(scale, scale);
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
        g.fillStyle = s.faction === w.me ? '#ffcc56' : '#ff6959';
        g.fillRect(-3, -3, 6, 6);
      }
    }
    g.restore();
  }
}
