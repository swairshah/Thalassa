import * as THREE from 'three';
import { FACTIONS } from '../sim/defs';
import type { FactionId, Role } from '../sim/types';
import { Kit } from './kit';

type V3 = THREE.Vector3Tuple;
type Hull = Exclude<Role, 'monster'>;
type Station = [along: number, halfWidth: number, railHeight: number];

// From stern to bow. Offsets are measured from the keel of each individual hull.
const lines: Record<Hull, Station[]> = {
  boat: [[0,1.08,1.05],[.18,1.38,1],[.45,1.52,.96],[.7,1.32,1],[.88,.85,1.18],[1,.08,1.65]],
  trader: [[0,.32,4.1],[.05,1.8,3.65],[.16,2.96,2.96],[.32,3.55,2.62],[.56,3.72,2.57],[.73,3.4,2.74],[.88,2.6,3.12],[.97,1.34,3.75],[1,.19,4.36]],
  scout: [[0,.08,3],[.1,.48,1.85],[.28,.89,1.22],[.56,1,1.15],[.76,.8,1.32],[.91,.45,1.93],[1,.06,2.86]],
  boarder: [[0,.38,3.8],[.04,1.84,3.47],[.11,2.94,3.15],[.21,3.61,2.98],[.33,3.78,2.93],[.67,3.78,2.93],[.79,3.61,2.98],[.89,2.94,3.15],[.96,1.84,3.47],[1,.38,3.8]],
  ram: [[0,.19,4.7],[.09,1.49,3.35],[.21,2.1,2.52],[.38,2.15,2.17],[.66,1.76,1.91],[.86,1.02,1.6],[1,.2,.95]],
  fire: [[0,.6,1.65],[.14,1.29,1.49],[.42,1.96,1.63],[.65,2.72,2.1],[.81,2.66,2.5],[1,1.04,2.74]],
  bomber: [[0,.93,2.24],[.11,1.45,1.77],[.64,1.6,1.77],[.82,1.46,1.93],[1,.14,2.88]],
  siege: [[0,3.36,4],[.07,4.08,4],[.78,4.08,4],[.91,3.25,4.33],[1,.72,5.2]],
  flagship: [[0,.23,7.2],[.07,1.78,5.3],[.18,2.63,3.78],[.32,2.94,3.05],[.61,2.91,2.96],[.8,2.42,3.45],[.94,1.23,4.83],[1,.17,6.27]],
};

export function hullForm(role: Hull, length: number) {
  const stations = lines[role], offset = role === 'bomber' ? 3 : 0;
  const section = (t: number, axis: 1 | 2) => {
    let i = 1;
    while (i < stations.length - 1 && stations[i][0] < t) i++;
    const a = stations[i-1], b = stations[i];
    return THREE.MathUtils.lerp(a[axis], b[axis], (t-a[0])/(b[0]-a[0]));
  };
  const Z = (t: number) => length * (t - .5);
  const half = (t: number) => offset + section(t,1);
  const top = (t: number) => section(t,2);
  const railFloor = (t: number) => top(t) - Math.min(.55, top(t)*.29);
  const deckY = (t: number) => offset ? 2.08 : railFloor(t);
  const beam = Math.max(...stations.map(s => s[1])) + offset;
  const keels = offset ? [-offset,offset] : [0];
  return { stations, keels, Z, half, top, deckY, railFloor, beam };
}

type Form = ReturnType<typeof hullForm>;

export function plankHull(k: Kit, role: Hull, faction: FactionId, form: Form) {
  const { stations, keels, railFloor, Z } = form, f = FACTIONS[faction];
  const wood = role === 'fire' ? 0x392929 : role === 'siege' ? 0x3e5059 : f.hull;
  const gold = role === 'flagship' || role === 'ram' ? 0xffc45c : f.secondary;
  const plank = new THREE.Color(wood).multiplyScalar(.64).getHex();
  const flat = role === 'siege' || role === 'bomber';
  // Port and starboard planks, inner gunwales, deck and transoms meet at the same vertices.
  const colors = [0x241a17,plank,wood,plank,f.primary,gold,0x5e4128,wood];
  const vertices: number[] = [], tones: THREE.Color[] = [];
  const quad = (a: V3, b: V3, c: V3, d: V3, color: number) => {
    vertices.push(...a,...b,...c,...c,...b,...d);
    const tone = new THREE.Color(color);
    for (let i=0; i<6; i++) tones.push(tone);
  };
  const ratios = role === 'boarder' ? [0,.65,.92,1.04,1.03,1,.97,.86,.86]
    : [0, flat ? .84 : .57, flat ? .92 : .78, flat ? .97 : .93,1,1,1,.89,.89];
  const sections = stations.map(([t,w,h]) => {
    const z = Z(t), rake = (2*t-1)**5 * .38;
    const heights = [-1.55,-.65,.12,h*.42,h*.69,h*.89,h,h,railFloor(t)];
    const side = (e: number) => heights.map((v,i): V3 => [
      e*w*ratios[i], v, z - rake * (i<6 ? 1-v/h : i===6 ? 0 : .14),
    ]);
    return [side(-1),side(1)];
  });
  for (let i=1; i<sections.length; i++) {
    const [a,b] = sections[i-1], [c,d] = sections[i];
    for (let j=0; j<colors.length; j++) {
      quad(a[j],c[j],a[j+1],c[j+1],colors[j]);
      quad(b[j],b[j+1],d[j],d[j+1],colors[j]);
    }
    quad(a[8],c[8],b[8],d[8],i%2 ? 0xa77c4d : 0xbc905f);
  }
  for (const end of [0,sections.length-1]) {
    const [a,b] = end ? sections[end] : [...sections[end]].reverse();
    for (let j=0; j<8; j++) quad(a[j],b[j],a[j+1],b[j+1],colors[j]);
  }
  for (const e of [-1,1]) {
    const rail = stations.map(([t,w,h]): V3 => [e*w*ratios[6],h,Z(t)]);
    for (const x of keels)
      k.tube(rail.map(([u,y,z])=>[u+x,y,z]),role === 'flagship' ? .22 : .11,role === 'flagship' ? gold : 0x57321f,20);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  g.computeVertexNormals();
  for (const x of keels) {
    let i=0;
    k.add(g,()=>tones[i++],[x,0,0]);
  }
}

const oak = 0x583322, cedar = 0xaf6a32, brass = 0xe6a344, gold = 0xffcf64, iron = 0x344352;
const sides = [-1,1];

export function fitDeck(k: Kit, role: Hull, faction: FactionId, form: Form) {
  const { Z, half, top, deckY } = form, f = FACTIONS[faction];
  const arms: V3[] = [];
  const engine = (t: number, y: number) => {
    const z = Z(t);
    k.box(3.5,.55,4.1,oak,[0,y+.24,z]);
    for (const e of sides) {
      const x = e*1.35;
      k.box(.48,2.6,.62,cedar,[x,y+1.3,z+.6]);
      k.rod([x,y+.4,z-1.9],[x,y+2.6,z+.6],.24,brass);
      k.rod([x,y+.4,z+1.8],[x,y+2.6,z+.6],.22,cedar);
      k.rod([x-.3,y+1.5,z],[x+.3,y+1.5,z],.5,iron);
    }
    k.box(3.6,.45,.6,oak,[0,y+2.6,z+.6]);
    arms.push([0,y+1.5,z]);
  };
  const shields = (n: number, radius: number) => {
    for (let i=0; i<n; i++) for (const e of sides) {
      const t = .16 + .68*i/(n-1), y = top(t)+.38, x = e*(half(t)+.22);
      const disc = (r: number, lift: number, color: number) =>
        k.add(new THREE.CylinderGeometry(r,r,.15,12),color,[x+e*lift,y+lift,Z(t)],[0,0,-e*.86]);
      disc(radius,0,gold); disc(radius*.81,.1,i%2 ? f.primary : iron); disc(radius*.34,.2,gold);
    }
  };
  switch (role) {
    case 'boat': {
      // Open skiff with a hauling frame and a net slung over the gunwale.
      for (const z of [-2,-.4,1.35]) k.box(2.4,.15,.42,cedar,[0,.9,z]);
      for (const z of [-2.2,.34]) {
        k.rod([0,1.9,-1],[ -3.35,.43,z],.08,oak);
        k.rod([-1.25,1,z],[-3.35,.43,z],.09,cedar);
      }
      k.rod([0,.65,-1],[0,1.98,-1],.11,oak);
      for (let i=0; i<=6; i++) {
        const u = i/6, z = -2.2+2.54*u, x = -1.25-2.1*u;
        k.rod([-1.25,1,z],[-3.35,.43,z],.035,0xe5c286);
        k.rod([x,1-.57*u,-2.2],[x,1-.57*u,.34],.035,0xe5c286);
        if (i%2===0) k.add(new THREE.IcosahedronGeometry(.15),brass,[-3.35,.43,z]);
      }
      k.add(new THREE.CylinderGeometry(.53,.4,.72,9),0xb58349,[.37,1.16,2.12]);
      break;
    }
    case 'trader': {
      // Roundship, hooped canvas hold and vented ends.
      const z = Z(.34);
      k.box(4.66,1.96,5.1,oak,[0,3,z]);
      k.add(new THREE.CylinderGeometry(2.44,2.44,5.2,16,1,false,-Math.PI/2,Math.PI),
        0xe2bc86,[0,3.85,z],[-Math.PI/2,0,0],[1,1,.72]);
      for (let i=0; i<5; i++) {
        const p = z-2.55+1.275*i;
        for (const e of sides) k.box(.2,2,.21,cedar,[e*2.4,3.03,p]);
        k.add(new THREE.TorusGeometry(2.45,.1,5,12,Math.PI),oak,[0,3.85,p],[0,0,0],[1,.72,1]);
      }
      for (const e of sides) {
        for (let i=0; i<3; i++) {
          const x=e*1.22, p=Z(.66)+i*1.12;
          k.add(new THREE.SphereGeometry(.62,8,6),0xb26039,[x,3.01,p],[0,0,0],[.9,1.25,.9]);
          k.rod([x,3.5,p],[x,4,p],.24,0xcb8052,.32);
        }
        k.tube([[e*.64,3.5,Z(.03)],[e*.55,5,Z(0)-.56],[0,5.65,Z(.06)]],.2,cedar);
      }
      break;
    }
    case 'scout': {
      for (const e of sides) {
        k.tube([[0,1.9,e*5.7],[0,3,e*6.55],[0,3.6,e*7.36],[0,3.81,e*8.09]],.15,brass);
        k.rod([e*.92,1.25,-3],[e*.92,1.25,2.7],.1,f.primary);
      }
      for (let j=-3; j<=3; j++) k.box(1.42,.13,.37,cedar,[0,1.1,j*.92]);
      break;
    }
    case 'boarder': {
      shields(7,.94);
      for (const e of sides) for (let i=0; i<9; i++) {
        const t = .1+i*.1, x=e*half(t), h=top(t), z=Z(t);
        k.tube([[x*.88,0,z],[x*1.06,h*.47,z],[x*.98,h,z],[x*.74,h+.12,z]],.14,brass,6);
      }
      // Raised boarding bridge, with a pulley post to either side.
      for (const e of sides) {
        k.rod([e*1.47,1.66,Z(.79)],[e*1.47,7.18,Z(.79)],.19,oak);
        k.rod([e*1.47,7.18,Z(.79)],[e*1.23,5.95,Z(1)+1.43],.064,oak);
        k.rod([e*1.47,7.18,Z(.79)],[e*2.54,2.2,Z(.54)],.054,oak);
        k.rod([e*1.18,2.16,Z(.8)],[e*1.18,6.02,Z(1)+1.56],.18,brass);
        k.rod([e*1.18,6.05,Z(1)+1.56],[e*1.18,5.02,Z(1)+2],.23,iron,.04);
      }
      k.rod([-1.64,7.14,Z(.79)],[1.64,7.14,Z(.79)],.18,brass);
      for (let j=0; j<11; j++) k.box(2.35,.26,.54,j%2 ? cedar : 0xca9451,[0,2.25+.365*j,Z(.8)+.48*j],[-.65,0,0]);
      break;
    }
    case 'ram': {
      // Armoured wedge, three waterline blades and a swept stern.
      for (const e of sides) {
        k.tube([[e*2,2.4,Z(.26)],[e*1.8,2.2,Z(.53)],[e*.86,1.7,Z(.88)],[0,.86,Z(1)+2.3]],.29,brass);
        k.rod([e*1.9,2.7,Z(.22)],[0,5.62,Z(0)-.81],.42,f.primary,.08);
        k.rod([e*1.42,1.26,Z(.71)],[e*.73,.65,Z(1)+2.3],.51,0xbd732d,.02,4);
      }
      k.add(new THREE.ConeGeometry(1.75,8.9,4).rotateX(Math.PI/2),gold,[0,1.2,Z(.93)],[.14,0,0],[1,.56,1]);
      k.rod([0,.24,Z(.84)],[0,.33,Z(1)+3.45],.81,brass,.05,4);
      break;
    }
    case 'fire': {
      // Twin pressure vessels feeding the flared bow siphon.
      for (const e of sides) {
        const x = e*1.14;
        k.rod([x,2.52,-2.6],[x,2.52,2.62],1.01,0xae542a,1.01,12);
        for (const z of [-2.5,-.86,.86,2.5]) k.rod([x,2.52,z-.13],[x,2.52,z+.13],1.11,brass,1.11,12);
        k.tube([[x,2.6,2.38],[x,3.02,3.54],[0,3.1,4.45]],.31,brass);
        k.rod([e*2.5,2.05,2],[e*2.24,3.6,5.45],.32,iron,.07);
      }
      k.rod([0,2,Z(.82)],[0,3.65,Z(.82)],.69,iron,1.36,12);
      k.rod([0,3.56,Z(.82)],[0,3.76,Z(.82)],1.4,gold,1.4,12);
      k.rod([0,3,4.22],[0,3,8.3],.5,brass);
      k.rod([0,3,8.21],[0,3,9.47],.48,gold,.95);
      k.rod([0,3,9.46],[0,3,9.5],.72,0x281f1c);
      break;
    }
    case 'bomber': {
      // The throwing bed sits between the two hulls, below the cross-deck.
      const pivot = Z(.54);
      for (let i=-5; i<=5; i++) {
        const color = i%2 ? 0xa4794c : 0x92613a;
        if (i < -3 || i > 2) k.box(9.1,.55,1,color,[0,1.8,i]);
        else for (const e of sides) k.box(3.45,.55,1,color,[e*2.825,1.8,i]);
      }
      k.box(2.42,.34,6.2,oak,[0,1.28,-.5]);
      k.rod([-1.65,2.42,pivot],[1.65,2.42,pivot],.34,iron);
      arms.push([0,2.42,pivot]);
      for (const e of sides) {
        k.box(.43,.91,6.56,oak,[e*1.18,2.16,-.5]);
        k.rod([e*1.19,2.42,pivot],[e*1.56,2.42,pivot],.41,brass);
        k.box(.43,.92,11.2,oak,[e*4.3,2.36,0]);
        k.box(.47,.15,11.26,brass,[e*4.3,2.86,0]);
        for (let j=-2; j<=2; j++) k.box(.53,1.28,.29,iron,[e*4.32,2.25,j*2.53]);
        k.tube([[e*4.3,2.86,5.55],[e*3.91,2.76,7.1],[e*3,2.88,9]],.18,brass);
        k.tube([[e*1.18,2.58,2.69],[e*1.81,2.63,6.1],[e*3,2.88,9]],.16,brass);
      }
      break;
    }
    case 'siege': {
      for (const e of sides) for (let j=0; j<9; j++) {
        const z=-9.54+j*1.86;
        k.box(.61,3.15,1.77,iron,[e*4,2.68,z]);
        k.box(.69,.23,1.77,brass,[e*4,4.3,z]);
        k.box(.65,.68,.97,0x111c22,[e*4,3.33,z]);
      }
      for (const t of [.19,.76]) {
        const z = Z(t), y = t < .5 ? 9.17 : 6.42;
        k.box(5.55,y-3.3,5.2,iron,[0,(y+3.3)/2,z]);
        for (const e of sides) {
          for (const j of [-1,0,1]) {
            k.box(.28,y-3.5,.36,0x897456,[e*2.77,(y+3.5)/2,z+j*2.41]);
            k.box(.86,1.45,1.18,0xd0c3a0,[e*2.6,y+.78,z+j*2.04]);
          }
          k.box(.24,.64,1.52,0x151e27,[e*2.72,y-1.37,z+1.23]);
          k.box(.24,.64,1.52,0x151e27,[e*2.72,y-1.37,z-1.23]);
        }
        k.box(6.15,.43,5.68,brass,[0,y,z]);
        if (t < .5) engine(t,y+.19);
        else {
          k.box(1.51,1.36,3.94,oak,[0,y+.84,z]);
          k.tube([[-3, y+1.69,z-.5],[0,y+1.69,z+1.61],[3,y+1.69,z-.5]],.27,brass);
          k.rod([0,y+1.8,z-1.8],[0,y+1.8,z+4.28],.19,cedar);
          k.rod([0,y+1.8,z+4.1],[0,y+1.8,z+5.5],.58,iron,.01,4);
        }
      }
      break;
    }
    case 'flagship': {
      shields(13,.62);
      engine(.29,deckY(.29)); engine(.74,deckY(.74));
      // Open command pavilion and a gilded, swept-back fan at each end.
      for (const e of sides) {
        for (const z of [-2,0,2]) k.rod([e*1.86,2.37,z],[e*1.86,6.69,z],.24,0xffe4a0);
        const high = e<0 ? 7.3 : 6.3;
        for (let j=0; j<4; j++) for (const side of sides) {
          const x=j*.58*side;
          k.rod([x*.48,high-2.65,e*10.54],[x,high+2.82-j*.83,e*(13.48-j*.38)],.51,j%2 ? brass : gold,.04);
        }
        k.tube([[0,high-2.6,e*10.5],[0,high,e*12],[0,high+2.62,e*13.38],[0,high+3.58,e*12.1]],.33,gold);
      }
      k.box(4.86,.48,5.22,brass,[0,6.61,0]);
      k.roof(4.46,4.9,1.69,.81,f.primary,[0,6.93,0]);
      k.rod([0,.43,10],[0,.49,14],.89,gold,.09,4);
      break;
    }
  }
  return arms;
}
