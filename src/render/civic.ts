import * as THREE from 'three';
import type { Building } from '../sim/types';
import type { Kit } from './kit';

type P3 = [number, number, number];
export interface Lot { x: number; z: number; y: number; r: number }
/** Ground each civic building takes up, across and deep. */
export const PLOT: Partial<Record<Building, [number, number]>> = { workshop: [11, 9], smithy: [10, 9], sea: [13, 13], war: [10, 13], school: [12, 11] };
const CREAM = 0xeadfc6, STONE = 0xd3c8b0, DARK = 0xa89a80, TILE = 0xb85c3e, WOOD = 0x7a5836, BRONZE = 0xc99a42;

const place = (l: Lot) => (a: number, b: number, d: number): P3 => [l.x + a * Math.cos(l.r) + d * Math.sin(l.r), l.y + b, l.z - a * Math.sin(l.r) + d * Math.cos(l.r)];

/** A coastal fighting terrace with one or two covered watch posts. */
export function fortress(k: Kit, l: Lot, colour: number, tier: number, worn: boolean, ruined: boolean, armed: boolean) {
  const L = place(l), rot: P3 = [0,l.r,0], w = 7.6 + tier*1.65, d = 6.6 + tier*.85;
  const top = ruined ? 2 : 4.2 + tier*1.3, stone = worn ? 0x97856e : 0xc9b598;
  const block = (x:number,y:number,z:number,a:number,b:number,c:number,tint:number, surf=3) => {
    k.surface = surf; k.box(a,b,c,tint,L(x,y,z),rot);
  };
  block(0,-1,0,w+.7,4,d+.7,DARK);
  block(0,top/2,0,w,top,d,stone);
  block(0,top-.28,0,w+.3,.48,d+.3,worn ? DARK : CREAM);
  for (let i=0;i<4;i++) block(0,.2+i*.22,d/2+1.7-i*.42,2.65,.32,.48,STONE);
  for (let i=0;i<2;i++) block(0,1.18+i*.33,0,w+1-i*.45,.34,d+.62-i*.28,i ? stone : DARK);
  for (const e of [-1,1]) {
    for (let i=-1;i<=1;i++) {
      const x = i*w*.33;
      if (!ruined && (!worn || i !== e)) block(x,top+.47,e*(d/2-.3),w*.328,1,.62,stone);
      if (!ruined) block(x,top*.61,e*(d/2+.04),.28,1.2,.14,0x352719,0);
    }
    block(e*(w/2-.32),top+.45,0,.63,.9,d-1.3,stone);
  }
  block(0,2.04,d/2+.21,1.65,2.44,.26,0x412b1c,4);
  block(0,3.38,d/2+.21,2.3,.32,.42,DARK);
  if (worn || ruined) {
    for (let i=0; i<13; i++) {
      k.surface = 3;
      k.box(.6+i%3*.24,.55,.8,i%2 ? DARK : STONE,
        L(Math.sin(i*4)*w*.45,i%3 ? top+.24 : .3,i%3 ? Math.cos(i*2)*d*.4 : d/2+.7),[i*.5,l.r+i, .25]);
    }
    k.surface = 4;
    k.rod(L(-w*.4,top+.32,1),L(.8,top+1.32,d/2),.16,WOOD);
  }
  if (ruined) return top;
  // Round bronze-rimmed shields, not heraldic banners.
  if (!worn) for (const e of [-1,1]) {
    const x = e*w*.32;
    k.surface = 0;
    k.rod(L(x,top+.25,d/2),L(x,top+.25,d/2+.15),.75,BRONZE,.75,14);
    k.rod(L(x,top+.25,d/2+.15),L(x,top+.25,d/2+.36),.63,colour,.36,14);
    k.rod(L(x,top+.25,d/2+.36),L(x,top+.25,d/2+.45),.17,BRONZE,.1,10);
    for (let i=0; i<3; i++) {
      k.add(new THREE.IcosahedronGeometry(.36,1),0x685a4c,L(e*(w/2-1.28),top+.37,.24+i*.78));
    }
  }
  for (const e of [-1,1]) {
    for (const z of [-d*.3,0,d*.3]) {
      block(e*w/2,top*.65,z,.14,1.1,.25,0x372515,0);
      block(e*(w/2+.08),top*.65+.65,z,.26,.24,.7,DARK);
    }
    if (tier === 2) for (const z of [-d*.4,d*.4]) {
      block(e*w*.485,top*.44,z,1.6,top*.91,1.85,stone);
      block(e*w*.485,top*.91,z,1.84,.38,2.04,CREAM);
    }
  }
  const posts = tier === 0 ? [] : tier === 1 ? [0] : [-3.4,3.4];
  for (const x of posts) {
    const z = -d/2+1.7;
    block(x,top+1.24,z,3.25,2.5,3.2,stone);
    block(x,top+2.56,z,3.6,.25,3.5,WOOD,4);
    for (const side of [-1,1]) for (const end of [-1,1]) {
      k.surface = 4;
      k.rod(L(x+1.37*side,top+2.6,z+1.32*end),L(x+1.37*side,top+4.6,z+1.32*end),.16,WOOD);
    }
    block(x,top+4.63,z,3.65,.27,3.55,WOOD,4);
    if (!worn || x>0) {
      k.surface = 2;
      k.roof(3.8,3.7,1.36,.84,TILE,L(x,top+4.74,z),l.r);
    }
  }
  if (armed) {
    block(0,top+.65,1,1.3,1.3,1.4,WOOD,4);
    k.rod(L(0,top+1.25,-.5),L(0,top+2.23,3.7),.19,0x513521);
    k.rod(L(-2.1,top+1.8,1.5),L(2.1,top+1.8,1.5),.16,BRONZE);
    for (const e of [-1,1]) k.rod(L(e*2.1,top+1.8,1.5),L(0,top+1.38,-.3),.055,0x352719);
  }
  return top + (tier ? 3 : 0);
}

/** Distinct silhouettes, so each building can be told apart from the game's usual camera height. */
export function civic(k: Kit, what: Building, l: Lot, colour: number, dock = false) {
  const L = place(l), rot: P3 = [0, l.r, 0], as = (n: number) => { k.surface = n; return k; };
  const box = (s: number, w: number, h: number, d: number, c: number, x: number, y: number, z: number) => as(s).box(w, h, d, c, L(x, y, z), rot);
  const roof = (w: number, d: number, rise: number, x: number, y: number, z: number, turn = 0) => k.roof(w, d, rise, 0, TILE, L(x, y, z), l.r + turn);
  const column = (x: number, z: number, y: number, h: number, r = 0.38) => as(3).rod(L(x, y, z), L(x, y + h, z), r, CREAM, r * 0.84, 10);
  const gable = (w: number, rise: number, x: number, y: number, z: number, c: number) => { for (const e of [-1, 1]) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(e > 0 ? [-w / 2, 0, 0, w / 2, 0, 0, 0, rise, 0] : [w / 2, 0, 0, -w / 2, 0, 0, 0, rise, 0], 3)); g.computeVertexNormals(); as(1).add(g, c, L(x, y, z * e), rot); } };
  const door = (x: number, y: number, z: number, w: number, h: number) => box(0, w, h, 0.12, 0x2a1d14, x, y + h / 2, z);
  const [w, d] = PLOT[what] ?? [8, 8];
  if (what !== 'moorage') { box(3, w, 2.4, d, DARK, 0, -0.9, 0); box(3, w - 0.5, 0.2, d - 0.5, STONE, 0, 0.36, 0); }
  if (what === 'workshop') {
    box(1, 5, 4.4, 7.4, 0xe2d3b4, -2.5, 2.4, 0); gable(5, 1.5, -2.5, 4.6, 3.68, 0xe2d3b4); roof(5, 7.4, 1.5, -2.5, 4.65, 0); door(-2.5, 0.4, 3.76, 2.2, 2.9);
    // A catapult under construction in the open yard.
    as(4); for (const e of [-0.8, 0.8]) { k.rod(L(2.8 + e, 0.9, -2.2), L(2.8 + e, 0.9, 2.2), 0.2, WOOD); k.rod(L(2.8 + e, 0.9, 0.6), L(2.8 + e, 3.2, -0.2), 0.17, WOOD); k.rod(L(2.8 + e, 0.9, -1.4), L(2.8 + e, 3.2, -0.2), 0.15, WOOD); }
    k.rod(L(1.8, 3.2, -0.2), L(3.8, 3.2, -0.2), 0.2, 0x5f452c); k.rod(L(2.8, 1.3, 1.6), L(2.8, 5.2, -1.7), 0.17, 0x94714a); k.box(0.9, 0.5, 0.9, 0x5f452c, L(2.8, 5.2, -1.7), rot);
    for (let i = 0; i < 6; i++) k.rod(L(4.9, 0.7 + (i % 3) * 0.42, -3.4 + (i > 2 ? 0.45 : 0)), L(4.9, 0.7 + (i % 3) * 0.42, 1.2), 0.2, 0x94714a);
  } else if (what === 'smithy') {
    box(3, 5.4, 3.6, 6.8, 0x9d9180, -1.9, 2, 0); gable(5.4, 1.4, -1.9, 3.8, 3.38, 0x9d9180); roof(5.4, 6.8, 1.4, -1.9, 3.85, 0); door(-1.9, 0.4, 3.46, 2, 2.6);
    box(3, 2.6, 7.6, 2.6, 0x7d7266, 2.9, 4, -2.2); box(3, 3, 0.5, 3, DARK, 2.9, 7.9, -2.2); box(0, 1.7, 0.3, 1.7, 0xff7a2a, 2.9, 8.1, -2.2); box(0, 1.3, 1.2, 0.14, 0xff8a34, 2.9, 1.4, -0.85);
    box(4, 1, 0.8, 1, 0x5f452c, 1.9, 0.9, 2.2); box(0, 1.3, 0.45, 0.6, 0x4a4a4e, 1.9, 1.5, 2.2); for (let i = 0; i < 4; i++) box(0, 1.5, 0.22, 0.5, BRONZE, 3.7, 0.6 + i * 0.24, 2 + (i % 2) * 0.2);
  } else if (what === 'sea') {
    // A colonnade around a sacred pool.
    box(3, 12, 0.5, 12, CREAM, 0, 0.6, 0); box(0, 6.6, 0.12, 6.6, 0x2fb4b4, 0, 0.9, 0); for (const e of [-1, 1]) { box(3, 7.4, 0.55, 0.45, STONE, 0, 1, e * 3.5); box(3, 0.45, 0.55, 7.4, STONE, e * 3.5, 1, 0); }
    for (let i = 0; i < 6; i++) for (const e of [-5.2, 5.2]) { column(-5.2 + i * 2.08, e, 0.8, 4.2); if (i && i < 5) column(e, -5.2 + i * 2.08, 0.8, 4.2); }
    for (const e of [-1, 1]) { box(3, 12, 0.5, 2.6, CREAM, 0, 5.2, e * 4.7); box(3, 2.6, 0.5, 6.9, CREAM, e * 4.7, 5.2, 0); box(0, 12.1, 0.3, 2.7, 0x2f6f88, 0, 5.6, e * 4.7); box(0, 2.7, 0.3, 6.8, 0x2f6f88, e * 4.7, 5.6, 0); }
    k.surface = 0; k.rod(L(0, 0.9, 0), L(0, 5.4, 0), 0.15, BRONZE); for (const e of [-0.75, 0, 0.75]) k.rod(L(e, 5.2, 0), L(e, 6.9, 0), 0.11, BRONZE); k.rod(L(-0.75, 5.2, 0), L(0.75, 5.2, 0), 0.11, BRONZE);
  } else if (what === 'war') {
    for (let i = 0; i < 3; i++) box(3, 9.6 - i * 0.8, 0.45, 12.4 - i * 0.8, CREAM, 0, 0.6 + i * 0.45, 0);
    box(1, 5, 5, 8, 0x9c3a2c, 0, 4.2, -0.6); door(0, 1.7, 3.5, 1.6, 3.4); for (let i = 0; i < 4; i++) for (const e of [-5, 5]) column(-3.3 + i * 2.2, e, 1.7, 5, 0.46); for (let i = 1; i < 5; i++) for (const e of [-3.3, 3.3]) column(e, -5 + i * 2, 1.7, 5, 0.46);
    box(0, 7.8, 0.7, 11.2, 0x7a1f18, 0, 7, 0); gable(7.8, 2, 0, 7.4, 5.5, CREAM); roof(7.8, 11.2, 2, 0, 7.45, 0);
    k.surface = 0; k.add(new THREE.TorusGeometry(0.75, 0.16, 6, 18), BRONZE, L(0, 8.2, 5.62), rot); for (const e of [-3.4, 3.4]) { k.rod(L(e, 0.4, 6.1), L(e, 2.1, 6.1), 0.16, BRONZE); k.box(0.9, 0.4, 0.9, 0xff8a34, L(e, 2.3, 6.1), rot); }
  } else if (what === 'school') {
    box(1, 10.4, 3.4, 4.2, CREAM, 0, 2, -1.6); gable(4.2, 1.2, 0, 3.7, 0, CREAM); roof(4.2, 10.4, 1.2, 0, 3.75, -1.6, Math.PI / 2); box(1, 4.2, 3.4, 5, CREAM, 0, 2, 2); gable(4.2, 1.2, 0, 3.7, 4.48, CREAM); roof(4.2, 7, 1.2, 0, 3.8, 1);
    for (const e of [-3.8, -2.4, 2.4, 3.8]) column(e, 1.6, 0.4, 2.9, 0.26); for (const e of [-3.1, 3.1]) box(3, 3.2, 0.35, 2.2, STONE, e, 3.4, 1.4); door(0, 0.4, 4.56, 1.3, 2.4);
    // Armillary sphere on the roof ridge.
    k.surface = 0; k.rod(L(0, 4.6, -1.6), L(0, 6.2, -1.6), 0.14, BRONZE); for (const a of [0, 1.05, 2.1]) k.add(new THREE.TorusGeometry(1.2, 0.09, 6, 26), BRONZE, L(0, 7.2, -1.6), [a, l.r + a, 0]);
  }
  else if (what === 'yard') {
    // The timber slip is open to the sky. A dock adds a vaulted shed and lifting gear.
    for (const side of [-1, 1]) {
      box(4, 0.42, 0.38, 11, WOOD, side * 1.7, 0.7, 0.9);
      for (let i = 0; i < 9; i++) {
        const z = -3.5 + i;
        as(4).rod(L(0, 1, z), L(side * 1.9 * Math.sin(0.5 + i * 0.27), 2.8, z), 0.14, 0xb58a58);
      }
      if (dock) {
        box(3, 1.4, 3.5, 14, STONE, side * 4.3, -0.9, 2);
        for (let i = 0; i < 5; i++) column(side * 4.3, -4 + i * 2.8, 0.7, 5.5, 0.5);
        box(4, 0.8, 0.6, 13, WOOD, side * 4.3, 6.1, 1.5);
      } else {
        for (let i = 0; i < 3; i++) box(4, 0.56, 0.48, 7.8, 0xa5794d, side * 3.3, 0.7 + i * 0.49, 0);
      }
    }
    if (dock) {
      k.roof(9.6, 12.6, 2.5, 0, 0x30616b, L(0, 6.5, 1.4), l.r);
      for (const side of [-1, 1]) {
        as(4).rod(L(-4.3, 0.9, 8 + side), L(-4.3, 10, 8), 0.23, WOOD);
        k.rod(L(-4.3, 3, 8), L(-2.6, 8, 11.5), 0.26, WOOD);
      }
      as(0).rod(L(-4.3, 10, 8), L(-2.6, 8, 11.5), 0.06, CREAM);
      k.rod(L(-2.6, 8, 11.5), L(-2.6, 5.4, 11.5), 0.06, CREAM);
      k.add(new THREE.TorusGeometry(0.4, 0.12, 6, 12), BRONZE, L(-2.6, 5.1, 11.5), rot);
    } else {
      for (const x of [-3.5, 3.5]) {
        as(4).rod(L(x, 0.6, -3), L(x, 5.1, -3), 0.19, WOOD);
        k.rod(L(x, 0.6, 3.4), L(x, 7.8, 3.4), 0.23, WOOD);
        k.rod(L(x, 5.1, 3.4), L(x * 0.45, 7.6, 3.4), 0.16, WOOD);
        as(0).rod(L(x, 5, -3), L(x, 7.6, 3.4), 0.06, CREAM);
        box(0, 1.6, 2.1, 0.12, colour, x, 6.4, 3.72);
      }
      box(4, 9.4, .55, .6, WOOD, 0, 7.7, 3.4);
      for (let i = 0; i < 8; i++) box(0, 1, 0.12, 4.5, i % 2 ? CREAM : 0xb44326, (i - 3.5), 5, -3);
    }
  } else if (what === 'moorage') {
    for (const e of [-1, 1]) for (let q = 0; q < 4; q++) as(3).rod(L(e * 3.1, -5, -3.6 + q * 3.2), L(e * 3.1, 3.8, -3.6 + q * 3.2), 0.32, CREAM, 0.27, 9); box(4, 6, 0.3, 4, WOOD, 0, 0.6, -4); roof(6.6, 11.2, 1.7, 0, 4.1, 1.2); box(0, 1.7, 1.1, 0.1, colour, 0, 4.3, 7);
  } else if (what === 'market') {
    for (let i = 0; i < 3; i++) { const x = (i - 1) * 3.2, z = i % 2 ? 1.2 : -0.8; as(4); for (const a of [-1.2, 1.2]) for (const b of [-1, 1]) k.rod(L(x + a, 0.4, z + b), L(x + a, b > 0 ? 2.6 : 3.2, z + b), 0.09, WOOD); box(4, 2.2, 0.9, 1, WOOD, x, 0.9, z + 0.4); for (let q = 0; q < 6; q++) as(0).box(0.46, 0.08, 2.7, q % 2 ? 0xf4ead6 : i % 2 ? 0x2f6f88 : colour, L(x - 1.15 + q * 0.46, 2.95, z), [0.26, l.r, 0]); for (let q = 0; q < 5; q++) as(0).add(new THREE.SphereGeometry(0.24, 8, 6), [0xd8662a, 0x8aa544, 0xe2b254][q % 3], L(x - 0.8 + q * 0.4, 1.5, z + 0.5)); }
  } else if (what === 'tower') {
    fortress(k,l,colour,1,false,false,true);
  }
  k.surface = 0; if (what === 'workshop' || what === 'smithy') k.box(1, 1.7, 0.08, colour, L(what === 'workshop' ? -4.2 : -3.8, 3.1, what === 'workshop' ? 3.8 : 3.48), rot);
}

/** Covered slips in the water between the piers, one bay for each level. */
export function moorage(k: Kit, level: number, colour: number, bay = 6.7) {
  const u = bay / 6.7;
  for (let i = 0; i < level; i++) {
    const x = (i - (level - 1) / 2) * bay; k.surface = 3; for (const e of [-1, 1]) for (let q = 0; q < 4; q++) k.rod([x + e * 3.1 * u, -4, 5.4 + q * 3.3], [x + e * 3.1 * u, 5, 5.4 + q * 3.3], 0.32, CREAM, 0.27, 9);
    k.surface = 0; k.box(6.6 * u, 0.45, 11.6, CREAM, [x, 5.1, 10.3]); k.box(1.7, 1.2, 0.1, colour, [x, 5.6, 16.2]); k.roof(6.6 * u, 11.6, 1.7, 0, TILE, [x, 5.35, 10.3], 0);
  }
}

/** Poles, planks and a crane while the builders are at work. */
export function scaffold(k: Kit, l: Lot, w: number, d: number) {
  const L = place(l), rot: P3 = [0, l.r, 0]; k.surface = 3; k.box(w, 1.6, d, DARK, L(0, -0.2, 0), rot); k.surface = 4;
  for (const a of [-1, 0, 1]) for (const b of [-1, 1]) k.rod(L(a * w * 0.46, 0, b * d * 0.46), L(a * w * 0.46, 6.2, b * d * 0.46), 0.13, WOOD); for (const y of [2.2, 4.4]) for (const b of [-1, 1]) k.box(w, 0.14, 0.9, 0xa07d54, L(0, y, b * d * 0.46), rot);
  k.box(w * 0.55, 2.6, d * 0.5, STONE, L(0, 1.6, 0), rot); k.rod(L(0, 1, 0), L(0, 8.6, 0), 0.2, 0x5f452c); k.rod(L(0, 8.2, 0), L(w * 0.45, 9.8, 0), 0.15, 0x5f452c); k.surface = 0; k.rod(L(w * 0.45, 9.8, 0), L(w * 0.45, 4.2, 0), 0.04, 0x2a2420); k.surface = 3; k.box(1.3, 0.9, 1.1, STONE, L(w * 0.45, 3.9, 0), rot);
}
