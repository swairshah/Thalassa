import { Vector3, type Object3D } from 'three';
import type { View } from '../render/view';
import { clamp, type Ship } from '../sim/types';

const point = new Vector3();

/** Follow the interpolated hull (including the launch slide), not the next simulation tick. */
export function markShip(g: CanvasRenderingContext2D, view: View, ship: Ship) {
  const v = view.ships.get(ship.id);
  if (!v?.root.visible || !v.model) return;
  const { x, y, z } = v.root.position;
  const p = view.project(x, y+2, z);
  if (!p.on) return;
  let left = p.x-10, right = p.x+10, top = p.y-10, bottom = p.y+10;
  const include = (object: Object3D, local: Vector3) => {
    point.copy(local).applyMatrix4(object.matrixWorld);
    const q = view.project(point.x,point.y,point.z);
    left = Math.min(left,q.x); right = Math.max(right,q.x);
    top = Math.min(top,q.y); bottom = Math.max(bottom,q.y);
  };
  const { outline, form, masts } = v.model;
  for (const vertex of outline) include(v.body,vertex);
  for (const arm of v.arms) include(arm,point.set(0,2.45,-3.4));
  if (v.flame?.visible) include(v.flame,point.set(0,2.8,0));
  for (const sign of [-1, 1]) {
    include(v.body,point.set(sign*(form.beam+2),0,0));
    v.sails.forEach((sail,i) => {
      const m = masts[i];
      include(sail,point.set(sign*m.w*.54,0,0));
      include(sail,point.set(sign*m.w*.5,-m.h,0));
    });
  }
  left = Math.round(left)-4; right = Math.round(right)+4;
  top = Math.round(top)-4; bottom = Math.round(bottom)+4;
  const arm = clamp(Math.round(Math.min(right-left,bottom-top)*.19), 5, 13);
  g.save();
  g.lineJoin = 'miter'; g.lineCap = 'butt';
  g.beginPath();
  for (const x of [left,right]) for (const y of [top,bottom]) {
    g.moveTo(x + (x === left ? arm : -arm),y);
    g.lineTo(x,y); g.lineTo(x,y + (y === top ? arm : -arm));
  }
  g.strokeStyle = '#14232be6'; g.lineWidth = 4; g.stroke();
  g.strokeStyle = '#ffe587'; g.lineWidth = 2; g.stroke();
  const width = Math.min(46, right-left-2*arm-6), start = Math.round((left+right-width)/2);
  const hp = clamp(ship.hull / ship.maxHull,0,1);
  g.fillStyle = '#10212a'; g.fillRect(start-1, top-3, width+2, 5);
  g.fillStyle = hp > .55 ? '#8de6a2' : hp > .28 ? '#ffd060' : '#ff6845';
  g.fillRect(start,top-2,Math.round(width*hp),3);
  g.restore();
  return { x: (left+right)/2, y: top-16 };
}

/** Screen-space highlights stay visible even when sand grains are subpixel. */
export function shimmer(g: CanvasRenderingContext2D, view: View) {
  const {w} = view, t = performance.now() / 1000;
  g.save();
  for (const b of w.shoals) {
    if (b.kind !== 'amber' || b.fish <= 0 || !w.known(w.me,b)) continue;
    const p = view.project(b.x, w.map.h(b.x,b.z) + .3, b.z);
    if (!p.on) continue;
    const far = clamp((view.at.d - 120)/270, 0, 1);
    const count = 2 + Math.ceil(Math.min(1, b.fish/b.capacity)*48);
    for (let i=0; i<count; i++) {
      const a = 2.4*i + b.id, r = .88*Math.sqrt(i);
      const x = b.x + Math.sin(a)*r, z = b.z + Math.cos(a)*r, y = w.map.h(x,z);
      if (y < 0) continue;
      const q = view.project(x,y+.25,z);
      const shine = Math.max(0,Math.cos(t*(2.3 + i%4*.23)+a)) ** 12;
      g.globalAlpha = .56 + .44*shine;
      g.fillStyle = i%3 ? '#ffc021' : '#ff9416';
      g.fillRect(q.x-1,q.y-1,2+far,2+far);
      if (shine < .19) continue;
      const s = (5 + far*4)*shine;
      g.globalAlpha = shine;
      const halo = g.createRadialGradient(q.x,q.y,0,q.x,q.y,s*1.65);
      halo.addColorStop(0,'#fff9ac'); halo.addColorStop(.34,'#ffb40099'); halo.addColorStop(1,'#ff860000');
      g.fillStyle = halo; g.fillRect(q.x-2*s,q.y-2*s,4*s,4*s);
      g.fillStyle = '#ffffeb';
      g.beginPath();
      for (let j=0; j<8; j++) {
        const angle = j*Math.PI/4, radius = j%2 ? .21*s : s;
        g.lineTo(q.x + Math.cos(angle)*radius,q.y + Math.sin(angle)*radius*1.25);
      }
      g.fill();
    }
  }
  g.restore();
}
