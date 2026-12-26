import { HALF, WORLD, type GameMap } from '../sim/map';
import { fbm, Rng } from '../sim/rng';
import { smooth, type Vec } from '../sim/types';
import { FACTIONS } from '../sim/defs';
import type { World } from '../sim/world';

export function chartSites(g: CanvasRenderingContext2D, w: World, pos: (v: number) => number, charted: (h: Vec) => boolean) {
  g.save();
  g.strokeStyle = '#0a1720';
  g.lineWidth = 2.5;
  g.lineJoin = 'round';
  const mark = (x: number, z: number, path: Path2D, color: string, detail: Path2D) => {
    g.save(); g.translate(pos(x), pos(z));
    g.stroke(path);
    g.fillStyle = color; g.fill(path);
    g.fillStyle = '#fff4c7bd'; g.fill(detail);
    g.restore();
  };
  const tower = new Path2D('M-8 7L-7 -2H-9V-8H-5V-5H-2V-8H2V-5H5V-8H9V-2H7L8 7H2V3A2 2 0 0 0 -2 3V7Z');
  const lintel = new Path2D('M-7 -3H7V-1H-7Z');
  for (const h of w.harbours) if (charted(h)) mark(h.x, h.z, tower, FACTIONS[h.faction].css, lintel);
  const amber = new Path2D('M1 -8L6 -2L3 6H-4L-6 -1Z'), facet = new Path2D('M1 -8L-1 0L-4 6L-6 -1Z');
  const fish = new Path2D('M-9 0Q-4 -8 4 -1L8 -4V4L4 1Q-4 8 -9 0Z'), fin = new Path2D('M-8 0Q-4 -7 4 -1Z');
  for (const b of w.shoals) if (b.fish && w.known(w.me, b)) {
    if (b.kind === 'amber') mark(b.x, b.z, amber, '#f49627', facet);
    else mark(b.x, b.z, fish, '#82b4bc', fin);
  }
  const gem = new Path2D('M0 -5L5 0L0 5L-5 0Z'), glint = new Path2D('M0 -5V5L-5 0Z');
  for (const q of w.treasures) if (w.visible(w.me, q.x, q.z)) mark(q.x, q.z, gem, '#ffd363', glint);
  g.restore();
}

function square(size: number) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}

/** Engraving beneath unexplored water. No terrain data goes into this layer. */
function compassRose(g: CanvasRenderingContext2D) {
  g.save();
  g.translate(82, 84);
  g.strokeStyle = '#bfad801e';
  g.beginPath();
  for (const radius of [29, 34, 45]) {
    g.moveTo(radius, 0);
    g.arc(0, 0, radius, 0, Math.PI * 2);
  }
  for (let i = 0; i < 16; i++) {
    g.moveTo(0, 34);
    g.lineTo(0, 640);
    g.rotate(Math.PI / 8);
  }
  g.stroke();
  g.setLineDash([1, 3]);
  g.strokeStyle = '#ead39a66';
  g.lineWidth = 4;
  g.beginPath(); g.arc(0, 0, 31.5, 0, Math.PI * 2); g.stroke();
  for (let i = 0; i < 8; i++) {
    const length = i % 2 ? 26 : 45;
    for (const side of [-1, 1]) {
      g.fillStyle = side < 0 ? '#ddc49177' : '#c0ad841f';
      g.beginPath();
      g.moveTo(0, 0); g.lineTo(side * 5, -8); g.lineTo(0, -length);
      g.fill();
    }
    g.rotate(Math.PI / 4);
  }
  g.font = '16px Georgia';
  g.textAlign = 'center';
  g.fillStyle = '#e7cc98ae';
  g.fillText('N', 0, -49);
  g.restore();
}

/** Bake hillshade and soundings once, not during HUD refresh. */
export function surveyChart(map: GameMap, size: number, visibilitySize: number) {
  const land = square(size), fog = square(size), grid = square(size);
  const g = land.getContext('2d')!, f = fog.getContext('2d')!;
  const relief = g.createImageData(size, size), blank = f.createImageData(size, size);
  const step = WORLD / size, grain = new Rng(33);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = (i + .5) * step - HALF, z = (j + .5) * step - HALF;
    const index = 4 * (j * size + i);
    const paper = grain.range(-7, 7) + 17 * (fbm(i / 84, j / 84) - .5);
    const ink = paper + ((i + j) % 6 === 0 ? 6 : 0);
    blank.data[index] = 16 + ink;
    blank.data[index + 1] = 31 + ink;
    blank.data[index + 2] = 43 + ink;
    blank.data[index + 3] = 255;

    const h = map.h(x, z);
    const dx = map.h(x + step, z) - map.h(x - step, z);
    const dz = map.h(x, z + step) - map.h(x, z - step);
    const slope = Math.hypot(dx, dz);
    const light = (dx + dz) / (1 + slope);
    const line = (level: number) => 1 - smooth(0, .15 + slope * .35, Math.abs(h - level));
    const coast = line(0);
    if (h < 0) {
      const shelf = smooth(-20, -2, h);
      const tone = paper + light * 7 + 58 * coast - 18 * line(-7) - 12 * line(-12);
      relief.data[index] = 21 + shelf * 50 + tone;
      relief.data[index + 1] = 65 + shelf * 70 + tone;
      relief.data[index + 2] = 87 + shelf * 48 + tone;
    } else {
      const sand = 1 - smooth(0, 4, h), rock = smooth(5, 28, h);
      const dry = map.dryAt(x, z);
      const tone = paper * 2 + light * 64 + 35 * coast - 29 * line(2);
      relief.data[index] = 96 + dry * 57 + sand * 102 + rock * 58 + tone;
      relief.data[index + 1] = 112 + dry * 25 + sand * 75 + rock * 35 + tone;
      relief.data[index + 2] = 73 + dry * 10 + sand * 62 + rock * 36 + tone;
    }
    relief.data[index + 3] = 255;
  }
  f.putImageData(blank, 0, 0);
  compassRose(f);
  g.putImageData(relief, 0, 0);

  const rim = grid.getContext('2d')!;
  for (let edge = 0; edge < 4; edge++) {
    for (let i = 1; i < 50; i++) {
      const x = Math.round(size * i / 50);
      if (i % 5 === 0 && edge < 2) {
        rim.fillStyle = '#d2e3d318';
        rim.fillRect(x, 0, 1, size);
      }
      rim.fillStyle = i % 5 ? '#e9cd8666' : '#f9d99bc9';
      rim.fillRect(x, 0, 1, i % 5 ? 4 : 9);
    }
    rim.translate(size, 0);
    rim.rotate(Math.PI / 2);
  }
  rim.strokeStyle = '#cab2838c';
  rim.strokeRect(.5, .5, size - 1, size - 1);
  return { land, fog, grid, mask: square(visibilitySize), tmp: square(size) };
}
