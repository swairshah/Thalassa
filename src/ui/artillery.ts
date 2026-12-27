import * as A from '../sim/artillery';
import { dockedAt, lowStock, magazine } from '../sim/supplies';
import type { Harbour, Plot, Ship } from '../sim/types';
import { TOWER_DOWN, type World } from '../sim/world';

const shades = ['#ffe2a3','#8fe2f1','#e4bcff','#b5e6ac','#ffab95','#c5cafa'];
export const shade = (m: A.Machine) => shades[A.models.indexOf(m)];
const names = {light:'Light', heavy:'Heavy', marines:'Marines'};
const labels = {range:'Range +10%', damage:'Damage +15%', reload:'Fire rate +20%'};

export function laboratory(w: World, group: A.Group) {
  const tech = w.realms[1].research?.[group];
  const tabs = A.groups.map(g => `<button class="${g === group ? 'on' : ''}" data-act="researchGroup" data-v="${g}">${names[g]}</button>`).join('');
  const effects = A.improvements.map(k => {
    const n = tech?.[k] ?? 0;
    return `<button class="deal" data-act="research" data-v="${k}" ${n >= 3 ? 'disabled' : ''}>
      <span>${labels[k]} · ${n}/3</span><small>${n === 3 ? 'Max' : A.researchPrice(n)+' amber'}</small></button>`;
  }).join('');
  const applies = {light:'Scorpions, deck bows and light catapults', heavy:'Ballistae, onagers and heavy catapults', marines:'Shipboard bowmen'};
  return `<div class="policy">${tabs}</div><p class="scope">${applies[group]} · all existing and future units</p>${effects}`;
}

function catalogue(w: World, action: 'produce'|'pack'|'fortFit', spaces = 2) {
  return `<p>Cost in amber · light 1 space, heavy 2</p>` +
    A.models.map(m => {
      const [name,slots] = A.machines[m], gun = A.weapon(w,m);
      const lock = A.blueprint(w,m);
      return `<button class="deal ${lock || spaces < slots ? 'no' : ''}" data-act="${action}" data-v="${m}" data-tip="${lock ? lock + '. ' : ''}${Math.round(gun.hull)} hull · ${gun.crew.toFixed(1)} crew · ${gun.reload.toFixed(1)}s reload">
        <span>${name}<small>${slots === 1 ? 'Light' : 'Heavy'} · ${gun.min}–${Math.round(gun.range)}</small></span>${A.price(m)}</button>`;
    }).join('');
}

const available = (h: Harbour) => A.models.filter(m => h.arsenal?.[m]);
export function stockpile(h: Harbour) {
  const list = available(h).map(m => `${h.arsenal![m]}× ${A.machines[m][0]}`);
  return list.length ? `<p>Arms in store · ${list.join(' · ')}</p>` : '';
}
export function foundry(w: World, h: Harbour, open: boolean) {
  return `<button class="deal" data-act="foundry">${open ? 'Hide weapons' : 'Build fort weapons'}</button>
    ${stockpile(h)}${open ? catalogue(w,'produce') : ''}`;
}
export function equipment(w: World, h: Harbour, s: Ship, show: boolean) {
  const cargo = s.machines ?? [], stock = available(h);
  if (!h.workshop && !stock.length && !cargo.length) return '';
  const loads = stock.map(m => `<button class="deal" data-act="loadArms" data-v="${m}">Load ${A.machines[m][0]} · ${h.arsenal![m]}</button>`).join('');
  const unloads = [...new Set(cargo)].map(m => `<button class="deal" data-act="unloadArms" data-v="${m}">Unload ${A.machines[m][0]} × ${cargo.filter(q => q === m).length}</button>`).join('');
  return `<p>${cargo.length && h.tower ? 'Select the fortress to install' : `Arms at ${h.name}`}</p>
    ${unloads}${cargo.length < A.racks(s) ? loads : ''}
    ${w.harbours.some(p => p !== h && p.faction === s.faction) ? '<button class="more" data-act="destinations">Dock for cargo…</button>' : ''}
    ${h.workshop && cargo.length < A.racks(s) ? `<button class="more" data-act="equipment">${show ? 'Hide machines' : 'Build & load a fort weapon'}</button>${show ? catalogue(w,'pack') : ''}` : ''}`;
}

export function batteryPanel(w: World, h: Harbour, p: Plot, open: boolean) {
  const b = A.battery(p), size = A.sizes[b.size], target = A.priority(w,h,b);
  const down = h.hp <= h.maxHp*TOWER_DOWN || p.fortHp === 0;
  const state = down ? 'Disabled · repair walls' : !h.shot ? 'Out of ammunition' :
    !b.mounts.length ? 'Disarmed' : target ? `Focus: ${target.name} · ${Math.ceil(b.focus!.until-w.time)}s` : 'Auto · nearest enemy in range';
  const stock = h.shot ?? 0, capacity = magazine(h), quote = A.serviceQuote(w,h);
  const volley = b.mounts.map(m => {
    const gun = A.weapon(w,m.model);
    return gun.hull * w.impactMultiplier(h.faction,gun.kind);
  });
  const power = down ? 0 : Math.round(volley.slice(0,stock).reduce((sum,n) => sum+n,0));
  const service = (action: 'repair'|'replenish', label: string) => quote[action] ?
    `<button class="deal" data-act="${action}Fort"><span>${label}</span><small>${quote[action]} amber</small></button>` : '';
  const refill = h.outpost && !h.supplied ? '<p>Unload the first shots by ship to unlock paid resupply.</p>' :
    service('replenish',`Replenish +${quote.rounds}`);
  const installed = b.mounts.map(({model, ready},i) => {
    const gun = A.weapon(w,model);
    return `<div class="mount" data-tip="${Math.round(gun.hull)} hull damage · ${gun.reload.toFixed(1)}s reload">
      <span style="border-left:4px solid ${shade(model)}">${A.machines[model][0]}<small>${gun.min}–${Math.round(gun.range)} range</small></span>
      ${open ? `<button data-act="scrap" data-v="${i}" data-tip="Discard this weapon without refund">Scrap</button>` :
        `<small>${!stock || down ? 'Idle' : ready > w.time ? Math.ceil(ready-w.time)+'s' : 'Ready'}</small>`}</div>`;
  }).join('');
  const deliveries = w.fleet(1).filter(s => s.machines?.length && dockedAt(w,s) === h).flatMap(s =>
    [...new Set(s.machines)].map(m => `<button class="deal" data-act="install" data-id="${s.id}" data-v="${m}">Install ${A.machines[m][0]} · ${s.name}</button>`)).join('');
  const stored = available(h).map(m => `<button class="deal" data-act="fortFit" data-v="${m}" data-source="stock">Install ${A.machines[m][0]} · ${h.arsenal![m]} in store</button>`).join('');
  const expand = b.size < 2 ? `<button class="deal" data-act="expand" data-tip="${A.allowance(w,h)}/15 fort points used. Expansion costs one more.">Grow to ${A.sizes[b.size+1].name} · ${A.sizes[b.size+1].spaces} spaces <small>${A.expansionPrice(b)} amber</small></button>` : '';
  return `<p class="kind">${size.name} · ${A.free(b)}/${size.spaces} spaces free<br>Walls ${Math.ceil(h.hp)}/${h.maxHp} · ${Math.floor(h.garrison)} guards</p>
    <p data-tip="Maximum hull damage in one volley with available shots. All forts here share the magazine.">Firepower ${power} / volley<br><span class="${lowStock(h) ? 'short' : ''}">${stock}/${capacity} shots${lowStock(h) ? ' · Low' : ''}</span></p>
    <span class="groove"><i style="width:${100*stock/capacity}%;${lowStock(h) ? 'background:#db633f' : ''}"></i></span>
    ${service('repair','Repair walls')}${refill}
    <div class="pair"><button data-act="mode" data-v="focus" data-tip="Click an enemy ship. Each weapon falls back to nearby enemies outside its firing band.">Focus fire · ${A.focusTime}s</button>
    <button data-act="refit">${open ? 'Done' : 'Customize'}</button></div>
    <p class="scope">${state}</p>${deliveries}${stored}${installed}${target ? '<button class="more" data-act="unfocus">Clear focus</button>' : ''}
    ${open ? expand + (h.workshop ? catalogue(w,'fortFit',A.free(b)) : '<p>Dock a ship at a Workshop town, build and load a weapon, then deliver it here.</p>') : ''}`;
}
