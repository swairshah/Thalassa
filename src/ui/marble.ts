import * as THREE from 'three';
import { BUILDING_LIST } from '../sim/defs';
import type { Building, Role } from '../sim/types';
import { civic, moorage } from '../render/civic';
import { Kit } from '../render/kit';
import { duskAt, nightAt } from '../render/env';

export const DEFS = `<svg width="0" height="0" style="position:absolute"><defs>
<filter id="rl" x="-10%" y="-10%" width="120%" height="125%" color-interpolation-filters="sRGB"><feGaussianBlur in="SourceAlpha" stdDeviation=".8" result="b"/><feDiffuseLighting in="b" surfaceScale="2.4" diffuseConstant="1.28" lighting-color="#fffaf0" result="l"><feDistantLight azimuth="235" elevation="52"/></feDiffuseLighting><feBlend in="SourceGraphic" in2="l" mode="multiply" result="m"/><feComposite in="m" in2="SourceAlpha" operator="in"/></filter>
<filter id="rs" x="-20%" y="-20%" width="150%" height="150%" color-interpolation-filters="sRGB"><feOffset in="SourceAlpha" dx=".7" dy="1.1" result="o"/><feFlood flood-color="#1d0b06" flood-opacity=".65"/><feComposite in2="o" operator="in" result="s"/><feMerge><feMergeNode in="s"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
<linearGradient id="fl" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ffd76a"/><stop offset=".45" stop-color="#f58a25"/><stop offset="1" stop-color="#d23a10"/></linearGradient>
<pattern id="rough" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(38)"><rect width="5" height="5" fill="#c9bfb1"/><path d="M0 1.2H5" stroke="#9c9081" stroke-width="1"/></pattern>
</defs></svg>`;
/** Carved lettering with even spacing. */
export const st = (t: string, w = 13) => `<span class="st" style="--c:${w}px" aria-label="${t}">${[...t].map((c) => `<i aria-hidden="true">${c === ' ' ? '&nbsp;' : c.replace('&', '&amp;')}</i>`).join('')}</span>`;

/* Emblems on a 24 grid. */
const F='fill="currentColor"',S='fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="square" stroke-linejoin="miter"';
const E: Record<string, string> = {
fight:`<g ${S}><path d="M4 4 17 17M20 4 7 17"/><path d="M13.5 19.5 19.5 13.5M4.5 13.5 10.5 19.5" stroke-width="2.6"/><path d="M18 18l2.4 2.4M6 18l-2.4 2.4" stroke-width="3"/></g>`,
ram:`<g ${F}><path d="M2 6h9c1.5 4 4.500 6.500 11 8.500-4 1.200-7 1.500-9.500 1.500H2z"/><path d="M2 18.500h12v2H2z"/></g><path d="M5 9.200h4M5 12.500h6" stroke="#5a2016" stroke-width="1.200"/>`,
board:`<g ${S}><path d="M4 20 15 4M10 21 21 5"/><path d="M7.500 17.500 12 19M10.500 13 15.300 14.500M13.500 8.500 18.300 10"/></g>`,
escort:`<path ${F} d="M12 2c3 1.800 5.500 2.300 8.500 2.300C20.500 13 18 18.500 12 22 6 18.500 3.500 13 3.500 4.300 6.500 4.300 9 3.800 12 2z"/><path d="M7.500 15.500 12 7l4.500 8.500" fill="none" stroke="#5a2016" stroke-width="1.900"/>`,
patrol:`<g ${S}><path d="M4 12V6h13M20 12v6H7"/></g><g ${F}><path d="M15.500 1.800 21.500 6l-6 4.200zM8.500 13.800 2.500 18l6 4.200z"/></g>`,
hold:`<g ${S}><path d="M12 7v14M7.500 10h9M4 14c.8 4.500 4 7 8 7s7.200-2.500 8-7"/><rect x="10" y="2.500" width="4" height="4"/></g>`,
repair:`<g ${F}><path d="M9.500 2 20 8.200l-2.800 4.900L6.700 6.900z"/><path d="m11.200 10.800 2.900 1.700L7.300 23l-3.200-1.900z"/></g>`,
formation:`<g ${F}><path d="M12 2.500 14.800 9h-5.600zM5.800 8.500 8.600 15H3zM18.200 8.500 21 15h-5.600zM12 13l2.800 6.500H9.200z"/></g>`,
pots:`<path ${F} d="M9 9.500h6v2.200c2.500 1 3.800 2.800 3.800 5 0 2.800-2.200 4.600-4.300 5.300h-5c-2.100-.7-4.300-2.500-4.300-5.300 0-2.200 1.300-4 3.800-5z"/><path ${F} d="M12.500 1c.5 2.300 3 3 2.600 5.300-.2 1.300-1.200 2-2.600 2-1.800 0-3-1-2.900-2.700C9.700 4 12 3.300 12.500 1z"/><path d="M6.500 16.200h11" stroke="#5a2016" stroke-width="1.500"/>`,
standard:`<g ${F}><path d="M5 2h2.200v20H5z"/><path d="M7.200 4H20l-3 4 3 4H7.200z"/></g>`,
eye:`<path ${F} d="M1 12.500C5 6.500 9 5 12.500 5 17 5 20 8 23 12c-3 4-6 6.500-10.500 6.500C8.500 18.500 5 17 1 12.500z"/><path d="M12.300 7.500a4.400 4.400 0 1 0 .1 0z" fill="#8a170d"/><path d="M12.300 10a1.900 1.900 0 1 0 .1 0z" fill="currentColor"/>`,
bow:`<g ${S}><path d="M7 2.500c9 2 12 10 11 19M7 2.500 18 21.500M4 20 17 7"/></g><path ${F} d="M20.500 3.500l-1.700 6-4.300-4.300z"/>`,
tower:`<path ${F} d="M5 2.500h3v2.500h2.500V2.500h3V5H16V2.500h3V9l-1.500 1.500V22h-11V10.500L5 9z"/><path d="M12 13.500v4" stroke="#5a2016" stroke-width="2.200"/>`,
trident:`<g ${S}><path d="M12 3v19M5 4v4c0 3.500 3 5 7 5s7-1.500 7-5V4"/></g>`,
chisel:`<g ${F}><path d="M16.500 2 22 7.500 11 18.500 5.500 13z"/><path d="M4.500 14.500 9.500 19.500 3 21z"/></g>`,
coin:`<path fill="#b98222" d="M12 1.500l7.400 3.100 3.100 7.400-3.100 7.400-7.400 3.100-7.400-3.100L1.500 12l3.100-7.400z"/><path d="M7 7.500l2.500 1.300h5L17 7.500v5.500c0 3-2 5-5 5s-5-2-5-5z" fill="#fff0c9"/><path d="M9 11.300h2M13 11.300h2M12 12.500v2" stroke="#5d3a08" stroke-width="1.600"/>`,
jar:`<path fill="#8f3b22" d="M8.500 1.500h7v2.200h-1.300v2.600c3 1 4.800 3.400 4.800 6.300 0 4-3 6.400-4.800 8.200v1.700H9.800v-1.700C8 19 5 16.600 5 12.600c0-2.900 1.800-5.300 4.800-6.300V3.700H8.500z"/><path d="M5.500 11.500h13" stroke="#fff0dc" stroke-width="1.600"/><path d="M8.800 4.500H5v5M15.200 4.500H19v5" fill="none" stroke="#8f3b22" stroke-width="1.600"/>`,
hull:`<path ${F} d="M1 12c2 1.200 3 1.500 5 1.500h13l4 3.500-5 3H7C3.500 20 2 17 1 12zM8 3h9v8.500H8z"/>`,
yard:`<path ${F} d="M2 10c1.500 2 3 2.800 5 2.800h15c-.5 3.700-2.500 5.700-6 5.700H8C4.500 18.500 2.500 15.500 2 10zM4 20.500h16v2H4zM10.500 2h2.300v9h-2.300z"/>`,
market:`<path ${F} d="M3 3h18l1.500 6h-21zM4 10.500h2.200V22H4zM17.800 10.500H20V22h-2.200zM8 14h8v2H8z"/>`,
amber:`<path fill="#c96a0c" d="M12 1.500 19.500 9 16.500 21h-9L4.500 9z"/><path fill="#ffc35a" d="M12 4l4.500 5.200L12 11 7.500 9.200z"/><path fill="#f0962a" d="M7.500 10.800 12 12.600V19H9z"/>`,
lime:`<path ${F} d="M7 10h10v3c1.800 1.200 2.500 3 2.500 4.500 0 2.500-1.700 4.500-3.500 5H8c-1.800-.5-3.500-2.500-3.500-5C4.500 16 5.200 14.200 7 13z"/><g ${F}><path d="M8 5.500a2 2 0 1 0 .1 0zM12.500 2a2.200 2.200 0 1 0 .1 0zM16.500 5.800a1.800 1.800 0 1 0 .1 0z"/></g>`,
wrath:`<g ${S}><path d="M2 20c3 0 3-2 5-2s3 2 5 2 3-2 5-2 3 2 5 2"/><path d="M3 14C4 7 9 3 15 4c3.500.7 5 3.500 4 6-1 2.200-4 2-4.500 0"/></g>`,
mending:`<path ${F} d="M12 2c4 5.500 7 8.800 7 13a7 7 0 0 1-14 0c0-4.200 3-7.500 7-13z"/><path d="M12 10.500v8M8 14.500h8" stroke="#5a2016" stroke-width="2.200"/>`,
fury:`<g ${F}><path d="M3 9.500 13 4v15L3 14.500zM5 15.500l4 1.800V22H6z"/></g><path d="M16 8.500c2 2 2 4.500 0 6.500M19 5.500c3.800 3.500 3.800 8.500 0 12" ${S.slice(12)}/>`,
wind:`<g ${S}><path d="M2 9h12c4 0 4-5 1-5-1.500 0-2.300 1-2.300 2M2 13.500h16.500c4 0 4 5.500.5 5.500-1.700 0-2.500-1-2.500-2.200M2 18h9"/></g>`,
};
export const em = (n: string, r = 1) => `<svg viewBox="0 0 24 24" style="color:#fff5e6"><g ${r===0?'':'filter="url(#rs)"'}>${E[n]}</g></svg>`;
export const ic = (n: string) => `<svg viewBox="0 0 24 24">${E[n]}</svg>`;


const M = '#f3ebdf';
const KIND: Record<Role, string> = { siege: 'catapult', scout: 'pentekonter', boarder: 'marine', ram: 'trireme', bomber: 'catapult', fire: 'siphon', trader: 'merchant', boat: 'boat', flagship: 'flagship', monster: 'flagship' };
/** Ship reliefs, 84 by 58, bow to the right. */
export function ship(role: Role, o: { off?: boolean; fire?: boolean } = {}) {
 const t = KIND[role] as string;
 const pt=o.off?'#a89c8e':'#a3241a',dk=o.off?'#a0968a':'#54382b',body=o.off?'#d3cbc0':M;
 const sail=(x: number,y: number,w: number,h: number)=>`<g filter="url(#rl)"><path d="M${x+w/2-1} ${y-4}h2.400V46h-2.400z" fill="${body}"/><path d="M${x} ${y}h${w}q3 ${h/2} -1 ${h}q-${w/2} -4 -${w-1} 0q3 -${h/2} 0 -${h}z" fill="${body}"/></g><path d="M${x+.6} ${y+.8}h${w-1}l.5 3h-${w-.6}z" fill="${pt}"/>`+(w>18?`<g transform="translate(${x+w/2+1.300} ${y+h/2+1})" stroke="${pt}" stroke-width="1.500"><path d="M0-5.500V5.500M-5.500 0H5.500M-3.800-3.800 3.800 3.800M3.800-3.800-3.800 3.800"/><path d="M0-3 3 0 0 3-3 0z" fill="${pt}" stroke="none"/></g>`:'');
 const oars=(a: number,b: number,s: number)=>{let d='';for(let x=a;x<=b;x+=s)d+=`M${x} 48l-2.500 7.500`;return `<path d="${d}" stroke="${body}" stroke-width="1.500" fill="none"/>`};
 const stern='C6 33 5 26 11 22.500c1.500-.8 3 .8 1.800 2C8.500 28.500 11 34 15 36.500';
 const h: Record<string, string>={
 std:`M12 48C7 44 5 39 5.500 33.500 ${stern}L62 37.500c3-.5 5-2.500 6-5.500l2.500.8c-.3 3.500 0 6 1.500 8.200l7 3.500-9 2.500c-2 1.500-4 2-7 2H17c-2 0-3.500 0-5-1z`,
 long:`M10 48C5 44 3 39 3.500 33.500 ${stern}L64 38c3-.5 4-2.500 5-5.500l2.500.8c-.3 3.500 0 6 1.500 8L82 45.500l-12 2c-2 1-4 1.500-7 1.500H15c-2 0-3.500 0-5-1z`,
 round:`M20 50C11 46 6 39 6.500 32.500 C7 27 9 25 12 24c1.500-.5 2.500 1 1.500 2-2.500 3-.5 6.500 3 8L62 35.500c5-.5 8-3 10-7l2.500 1C74 38 69 46 60 50z`,
 small:`M18 48c-4-3-6-7-6-12.500 0-5 2-8.500 5-10 1.500-.6 2.800.8 1.700 2C16 31 17.500 35 21 37l35 1c3-.5 4.500-2 5.500-5l2.300.7c-.2 3 .2 5.300 1.500 7.300l7.200 3.500-8.500 2.500c-2 1-3.500 1.500-6 1.500H23c-2 0-3.500 0-5-.500z`};
 const w=({boat:'small',pentekonter:'small',marine:'std',trireme:'long',catapult:'std',siphon:'std',merchant:'round',flagship:'long'} as Record<string,string>)[t];
 let up='',ov='';
 if(t=='boat'){up=sail(33,18,13,15);ov=oars(30,48,9)}
 if(t=='pentekonter'){up=sail(28,12,20,20);ov=oars(26,56,6)}
 if(t=='marine'){up=sail(20,8,24,24)+`<path d="M50 37V13M55.500 37V13M61 37V13" stroke="${body}" stroke-width="1.700"/><path d="M50 9l1.800 5h-3.600zM55.500 9l1.800 5h-3.600zM61 9l1.800 5h-3.600z" fill="${pt}"/>`;ov=oars(20,60,6)}
 if(t=='trireme'){up=sail(24,7,28,25);ov=oars(16,64,4.500)}
 if(t=='catapult')up=`<g filter="url(#rl)"><path d="M24 34h30v3H24z M30 34l9-14 9 14h-3.500l-5.500-9-5.500 9z M22 31.500 58 9l1.800 2.800L24 34z" fill="${body}"/></g><path d="M56 5.500h7v7h-7z" fill="${pt}"/>`;
 if(t=='catapult')ov=oars(20,60,8);
 if(t=='siphon'){up=sail(18,10,20,22)+`<g filter="url(#rl)"><path d="M44 27h6v10h-6z M44 24.500l22-5 1 4-22 5z" fill="${body}"/></g><path d="M68 20.500c4 1 5-3 9-6-1 4 1 5 0 8-1.500 3.500-6 3.500-9 1z" fill="${o.off?pt:'url(#fl)'}"/>`;ov=oars(20,60,6)}
 if(t=='merchant')up=sail(24,5,32,26);
 if(t=='flagship'){up=sail(26,5,26,26)+sail(56,14,15,17)+`<g filter="url(#rl)"><path d="M14 27h11v10H14z" fill="${body}"/></g><path d="M12.500 24.500h14v3h-14z" fill="${pt}"/>`;ov=oars(14,65,3.700)}
 const eye=t=='merchant'?[60,41]:w=='small'?[57,42.500]:[63,42.500];
 const hull=`<g filter="url(#rl)"><path d="${h[w]}" fill="${body}"/></g><path d="M${w=='small'?22:16} ${t=='merchant'?40:41}H${eye[0]-5}" stroke="${pt}" stroke-width="1.700"/><path d="M${eye[0]-3} ${eye[1]}l3-2 3.200 2-3.200 1.800z" fill="${dk}"/>`;
 const fire=o.fire?`<path d="M20 38c-4-7 1-11 2-17 3 3 4 6 4 9 2-4 1-10 5-16 1 6 5 9 5 15 2-2 2-5 2-8 5 5 7 11 3 17z" fill="url(#fl)" stroke="#7c1e08" stroke-width=".8"/><path d="M42 38c-3-5 0-8 1-12 3 3 3 5 3 7 2-2 2-5 4-9 2 5 5 9 2 14z" fill="url(#fl)" stroke="#7c1e08" stroke-width=".8"/>`:'';
 return `<svg viewBox="0 0 84 58" style="overflow:visible">${up}${ov}${hull}${fire}</svg>`;
}


// ---------- stone through the day
const NAMES = ['stone', 'stone-lit', 'stone-low', 'side', 'recess', 'ground', 'ink', 'soft', 'red', 'violet', 'cast'];
const pal = (s: string) => s.split(' ').map((h) => new THREE.Color().setHex(parseInt(h, 16), THREE.LinearSRGBColorSpace));
const DAYLIGHT = pal('d6cdbd e8e0d1 bcb19e 85796a a89c8a 625950 241f1b 483f37 8c180f 472f82 04222a'), DUSK = pal('f1d8c0 ffeed8 dcb698 a37c69 cba58d 7a5848 33201a 62443a 941a10 4b2f83 1c0812'), NIGHT = pal('93a5c4 bccbe6 7286a8 46587a 7487a4 36455f 0a1120 1b2840 69090c 32196c 02040c');
const q = new THREE.Color();
/** Colours the marble for the hour: white by day, warm at dusk, moonlit at night. Dark letters stay readable throughout. */
export function light(hour: number) {
  const d = duskAt(hour), n = nightAt(hour), s = document.documentElement.style;
  NAMES.forEach((k, i) => { q.copy(DAYLIGHT[i]).lerp(DUSK[i], d).lerp(NIGHT[i], n); s.setProperty(`--${k}`, `#${q.getHexString(THREE.LinearSRGBColorSpace)}${k === 'cast' ? '80' : ''}`); });
}

/** Pictures of every building, taken once from the same models that stand in the town. */
export function portraits(): Record<Building, string> {
  const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true }); r.setSize(232, 176); r.shadowMap.enabled = true; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.15;
  const out = {} as Record<Building, string>, cam = new THREE.PerspectiveCamera(24, 232 / 176, 1, 300);
  for (const b of BUILDING_LIST) {
    const S = new THREE.Scene(), k = new Kit(), sun = new THREE.DirectionalLight(0xffecd0, 3.4); if (b === 'moorage') moorage(k, 2, 0xb32a1c); else civic(k, b, { x: 0, y: 0, z: 0, r: 0 }, 0xb32a1c);
    const g = k.build(), m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })); m.castShadow = m.receiveShadow = true; g.computeBoundingSphere(); const c = g.boundingSphere!; sun.position.set(-14, 26, 20).add(c.center); sun.target.position.copy(c.center); sun.castShadow = true; Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14 }); sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -0.002;
    S.add(m, sun, sun.target, new THREE.HemisphereLight(0xcfe2ff, 0x8a7a66, 1.7)); cam.position.copy(c.center).add(new THREE.Vector3(0.55, 0.62, 1).normalize().multiplyScalar(c.radius * 4.3)); cam.lookAt(c.center); r.render(S, cam); out[b] = r.domElement.toDataURL(); g.dispose(); m.material.dispose();
  }
  r.dispose(); r.forceContextLoss(); return out;
}
