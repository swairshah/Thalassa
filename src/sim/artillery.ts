import { dist, type Harbour, type Plot, type Realm, type Ship, type WeaponDef } from './types';
import { BATCH, dockedAt, magazine } from './supplies';
import type { World } from './world';

export const machines = {
  scorpion: ['Scorpion', 1, 'bolt', 105, 40, 3, 5],
  bow: ['Deck bow', 1, 'bolt', 105, 60, 2, 7],
  stone: ['Stone catapult', 1, 'stone', 105, 80, 2, 8],
  ballista: ['Ballista', 2, 'bolt', 175, 200, 3, 9],
  onager: ['Onager', 2, 'stone', 140, 220, 3, 10],
  heavy: ['Heavy catapult', 2, 'stone', 105, 250, 3, 10],
} as const;
export type Machine = keyof typeof machines;
export const models = Object.keys(machines) as Machine[];
export const groups = ['light', 'heavy', 'marines'] as const;
export const improvements = ['range', 'damage', 'reload'] as const;
export type Group = typeof groups[number];
export type Improvement = typeof improvements[number];
export type Research = Partial<Record<Group, Partial<Record<Improvement, number>>>>;
export interface Battery {
  size: number;
  mounts: {model: Machine; ready: number}[];
  focus?: {id: number; until: number};
}
export const sizes = [
  {name:'Small', spaces:4, hp:900}, {name:'Medium', spaces:5, hp:1500}, {name:'Large', spaces:9, hp:2300},
];
export const focusTime = 30;
export function battery(p: Plot): Battery {
  return p.battery ??= {size:0, mounts:[{model:'stone', ready:0}]};
}
export function forts(h: Harbour) {
  return h.plots.filter(p => p.what === 'tower' && h.works?.plot !== p);
}
export function allowance(w: World, h: Harbour) {
  const id = h.sponsor ?? h.id;
  return w.harbours.filter(o => o.faction === h.faction && (o.sponsor ?? o.id) === id)
    .reduce((n,o) => n + o.plots.reduce((sum,p) => sum + (p.what === 'tower' ? 1 + (p.battery?.size ?? 0) : 0),0),0);
}
export function free(b: Battery) {
  return sizes[b.size].spaces - b.mounts.reduce((n,m) => n + machines[m.model][1],0);
}
export function improved(r: Realm, g: Group, gun: WeaponDef): WeaponDef {
  const tech = r.research?.[g];
  if (!tech) return gun;
  const hit = 1 + (tech.damage ?? 0) * .15;
  return {...gun, hull:gun.hull*hit, crew:gun.crew*hit, range:gun.range*(1 + (tech.range ?? 0)*.1),
    reload:gun.reload/(1 + (tech.reload ?? 0)*.2)};
}
export function weapon(w: World, model: Machine, faction: Harbour['faction'] = 1): WeaponDef {
  const [,slots,kind,range,hull,crew,reload] = machines[model];
  const scale = w.passage ? 1 : .25;
  return improved(w.realms[faction], slots === 1 ? 'light' : 'heavy', {
    kind, range, min:slots * 35, hull:hull*scale, crew:crew*Math.sqrt(scale), reload,
    speed:kind === 'stone' ? 42 : 68, splash:kind === 'stone' ? 7 : 3, spread:.03, volley:1,
  });
}
export const price = (m: Machine) => machines[m][1] === 1 ? 50 : 70;
export const researchPrice = (level: number) => 200 * (level + 1);
export const expansionPrice = (b: Battery) => b.size === 0 ? 400 : 500;
function spend(w: World, h: Harbour, cost: number) {
  const k = 'amber';
  if (w.buildingFunds(h)[k] < cost) return `Needs ${cost} ${k}`;
  const local = Math.min(cost, h.stores?.[k] ?? 0);
  if (h.stores) h.stores[k] -= local;
  w.realms[h.faction][k] -= cost - local;
}
export function research(w: World, h: Harbour, group: Group, stat: Improvement) {
  if (h.faction !== 1 || !h.workshop || !groups.includes(group) || !improvements.includes(stat)) return 'Needs a Workshop';
  const tree = w.realms[1].research ??= {};
  const tech = tree[group] ??= {};
  const level = tech[stat] ?? 0;
  if (level >= 3) return 'Already fully upgraded';
  const no = spend(w,h,researchPrice(level));
  if (no) return no;
  tech[stat] = level + 1;
  w.clearArmoury();
}
export function expand(w: World, h: Harbour, p: Plot) {
  if (h.faction !== 1 || !forts(h).includes(p)) return 'Select a finished fort';
  const b = battery(p);
  if (b.size >= 2 || allowance(w,h) >= 15) return 'Fort limit reached';
  const no = spend(w,h,expansionPrice(b));
  if (no) return no;
  grow(h,b);
}
function grow(h: Harbour, b: Battery) {
  const gain = sizes[b.size+1].hp - sizes[b.size].hp;
  b.size++;
  h.hp += gain; h.maxHp += gain;
  h.maxGarrison += 10;
}
export function townForts(w: World, h: Harbour) {
  if (!h.hall || h.outpost) return;
  for (const p of forts(h)) {
    if (allowance(w,h) >= 15) break;
    const b = battery(p);
    if (!b.size) grow(h,b);
  }
}
export function serviceQuote(w: World, h: Harbour) {
  const rounds = Math.min(BATCH, magazine(h) - (h.shot ?? 0));
  const repair = Math.ceil((h.maxHp - h.hp) * (w.passage ? .4 : .14));
  const replenish = rounds * (w.passage ? 5 : 2) * (h.outpost ? 3 : 1);
  return { repair, replenish, rounds };
}
export function service(w: World, h: Harbour, action: 'repair'|'replenish') {
  if (h.faction !== 1 || !forts(h).length) return 'Select a finished fortress';
  if (action === 'replenish' && h.outpost && !h.supplied) return 'Deliver the first ammunition by ship';
  const quote = serviceQuote(w,h), cost = quote[action];
  if (!(cost > 0)) return 'Already full';
  const no = spend(w,h,cost);
  if (no) return no;
  if (action === 'repair') {
    h.hp = h.maxHp;
    for (const p of forts(h)) delete p.fortHp;
  }
  else h.shot = (h.shot ?? 0) + quote.rounds;
}
export function blueprint(w: World, m: Machine) {
  if (!w.passage && m === 'heavy' && !w.realms[1].craft.siegecraft) return 'Research Siegecraft at the Workshop';
}
function manufacture(w: World, h: Harbour, m: Machine) {
  if (h.faction !== 1 || !h.workshop || !models.includes(m)) return 'Needs a Workshop';
  return blueprint(w,m) ?? spend(w,h,price(m));
}
export function produce(w: World, h: Harbour, m: Machine) {
  const no = manufacture(w,h,m);
  if (no) return no;
  const stock = h.arsenal ??= {};
  stock[m] = (stock[m] ?? 0) + 1;
}
export const racks = (s: Ship) => s.grain || s.role === 'monster' ? 0 : s.role === 'trader' ? 4 : 1;
export function pack(w: World, s: Ship, m: Machine, fromStock = false) {
  const h = dockedAt(w,s);
  if (!h || s.faction !== 1 || !models.includes(m) || s.grain) return 'Dock at a friendly port';
  if ((s.machines?.length ?? 0) >= racks(s)) return 'No empty weapon racks';
  if (fromStock) {
    if (!h.arsenal?.[m]) return 'Not in stock here';
    h.arsenal[m]!--;
  } else {
    const no = manufacture(w,h,m);
    if (no) return no;
  }
  (s.machines ??= []).push(m);
}
export function unload(w: World, s: Ship, m: Machine) {
  const h = dockedAt(w,s), i = s.machines?.indexOf(m) ?? -1;
  if (!h || s.faction !== 1 || i < 0) return 'Dock the delivery ship here';
  s.machines!.splice(i,1);
  const stock = h.arsenal ??= {};
  stock[m] = (stock[m] ?? 0) + 1;
}
export function fit(w: World, h: Harbour, p: Plot, m: Machine, source?: Ship|'stock') {
  if (h.faction !== 1 || !forts(h).includes(p) || !models.includes(m)) return 'Select a finished fort';
  const b = battery(p);
  if (free(b) < machines[m][1]) return 'Remove a weapon to free space';
  if (source === 'stock') {
    if (!h.arsenal?.[m]) return 'Not in stock here';
    h.arsenal[m]!--;
  } else if (source) {
    const i = source.machines?.indexOf(m) ?? -1;
    if (i < 0 || dockedAt(w,source) !== h) return 'Dock the delivery ship here';
    source.machines!.splice(i,1);
  } else {
    if (h.outpost || !h.workshop) return 'Deliver a machine from a Workshop town';
    const no = manufacture(w,h,m);
    if (no) return no;
  }
  b.mounts.push({model:m,ready:w.time + weapon(w,m).reload});
}
export function focus(w: World, h: Harbour, p: Plot, target: Ship) {
  if (h.faction !== 1 || !forts(h).includes(p) || !target.alive || !w.hostile(1,target.faction) || !w.sees(1,target)) return 'Choose a visible enemy';
  const b = battery(p);
  if (!b.mounts.some(m => {
    const gun = weapon(w,m.model), d = dist(p,target);
    return d >= gun.min && d <= gun.range;
  })) return 'Outside the firing bands';
  b.focus = {id:target.id,until:w.time + focusTime};
}
export function priority(w: World, h: Harbour, b: Battery) {
  const target = b.focus && w.get(b.focus.id);
  if (target?.alive && b.focus!.until > w.time && w.hostile(h.faction,target.faction)) return target;
}
