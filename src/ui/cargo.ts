import { aboard, ashore, BATCH, dockedAt, magazine, supplies, transferable } from '../sim/supplies';
import type { Harbour, Ship } from '../sim/types';
import type { World } from '../sim/world';
import { machines } from '../sim/artillery';

export function armoury(w: World, h: Harbour) {
  const price = w.passage ? '60 amber' : '24 gold';
  return `<button class="deal" data-act="makeShot" data-id="${h.id}" data-tip="Make ammunition for a coastal fort. Dock a ship to load it.">
    ${(h.shot ?? 0) + BATCH > magazine(h) ? `Magazine · ${h.shot}/${magazine(h)}` : `Make ${BATCH} shots · ${price}`}</button>`;
}

export function cargoPanel(w: World, s: Ship, size: number, pickingPort: boolean) {
  if (s.grain || !w.hold(s)) return '';
  const h = dockedAt(w, s);
  const count = (n: number) => n > 0 && n < 1 ? '<1' : Math.floor(n);
  const cargo = supplies.filter(k => aboard(s, k)).map(k => `${count(aboard(s,k))} ${k}`);
  for (const m of s.machines ?? []) cargo.push(machines[m][0]);
  const carrying = cargo.join(' · ');
  const ports = w.harbours.filter(p => p.faction === s.faction && p !== h);
  const destination = ports.length ? `<button class="more" data-act="destinations">${pickingPort ? 'Cancel' : 'Dock for cargo…'}</button>` : '';
  const list = pickingPort ? ports.map(p => `<button class="deal" data-act="dockAt" data-id="${p.id}">${p.name} · ${p.outpost ? 'fort' : p.yard ? 'shipyard' : 'quay'}</button>`).join('') : '';
  if (!h) return `${carrying && (s.machines?.length || s.freight || s.role !== 'boat' && s.role !== 'trader') ? `<p>${carrying}</p>` : ''}${destination}${list}`;
  if (pickingPort && list) return destination + list;
  const quantity = [1, 10, 100, 0].filter(n => n <= w.hold(s)).map(n =>
    `<button data-act="quantity" data-v="${n}" class="${size === n ? 'on' : ''}">${n || 'Max'}</button>`).join('');
  const rows = supplies.filter(k => h.outpost ? k === 'shot' : k === 'gold' ? !w.passage : k !== 'shot' || h.yard || h.workshop || h.tower || aboard(s,k) || h.shot)
    .map(k => {
      const button = (load: boolean) => {
        const n = Math.min(size || Infinity, transferable(w,s,h,k,load));
        const label = load ? 'Load' : 'Unload';
        return `<button data-act="transfer" data-id="${h.id}" data-v="${k}" data-load="${+load}" ${n ? '' : 'disabled'}
          data-tip="${label} ${count(n)} ${k} · replaces any gathering job">${label}</button>`;
      };
      return `<b>${k === 'shot' ? 'Ammo' : k}</b><span>${count(ashore(w,h,k))}</span>${button(true)}${button(false)}<span>${count(aboard(s,k))}</span>`;
    }).join('');
  return `<p>${h.outpost ? 'Fort supplies' : `Hold ${count(supplies.reduce((n,k) => n + aboard(s,k),0))}/${w.hold(s)}`}</p>
    <div class="policy">${quantity}</div>
    <div class="freight"><small>Goods</small><small>Pier</small><small></small><small></small><small>Ship</small>${rows}</div>
    ${h.yard || h.workshop ? armoury(w,h) : ''}${destination}`;
}
