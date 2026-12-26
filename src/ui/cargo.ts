import { aboard, ashore, BATCH, dockedAt, magazine, supplies, transferable } from '../sim/supplies';
import type { Harbour, Ship } from '../sim/types';
import type { World } from '../sim/world';
import { machines } from '../sim/artillery';
import { GRAIN_FISH } from '../sim/cyclades';
import { civil } from '../sim/defs';

export const canChooseDock = (s: Ship) => !s.grain && (civil(s.role) || !!s.cargo || !!s.freight);

export function unloadPicker(w: World, ships: Ship[]) {
  const eligible = ships.filter(canChooseDock);
  const loaded = eligible.some(s => s.cargo || s.freight);
  const rows = w.harbours.filter(h => h.faction === 1).map(h => {
    const accepts = eligible.filter(s => w.canUnloadAt(s,h));
    if (!accepts.length) return '';
    const saved = accepts.every(s => s.unloadAt === h.id);
    const detail = accepts.length < eligible.length ? `${accepts.length} of ${eligible.length} ships` :
      h.outpost ? 'Ammo only' : saved ? 'Preferred' : '';
    return `<button class="deal${saved ? ' on' : ''}" data-act="deliver" data-id="${h.id}">${h.name}${detail ? `<small>${detail}</small>` : ''}</button>`;
  }).join('');
  const nearest = eligible.length === 1 && w.returnPort(eligible[0],eligible[0],true);
  return `<header><button data-act="cancelDelivery" aria-label="Cancel">‹</button><h3>Unload where?</h3></header>
    <p>${loaded ? 'Deliver now and wait. ' : ''}Pick a dock here or on the map. Future harvests return there.</p>
    ${rows ? `<button class="deal" data-act="deliver" data-id="auto">Nearest dock${nearest ? ` · ${nearest.name}` : ''}<small>Choose automatically each trip</small></button>${rows}` :
      `<p>${eligible.some(s => s.cargo?.kind === 'trade') ? 'Trade goods need a different port from their origin.' : 'No friendly dock can receive this cargo.'}</p>`}
    <button class="more" data-act="cancelDelivery">Cancel · Esc</button>`;
}

export function grainOrders(w: World, s: Ship) {
  const route = w.cyclades, home = route?.home;
  if (!route || !home || s.role !== 'trader' || s.faction !== 1 || route.won) return '';
  if (home.faction !== 1) return `<p>Retake ${home.name} to reopen the grain route.</p>`;
  if (!home.hall) return '';
  const map = `<button class="more" data-act="showGate" data-tip="Show the delivery area on the chart">${route.destination} · ${route.report}</button>`;
  if (route.convoy === s) return `${map}<button class="deal" data-act="resumeGrain" data-id="${s.id}">Sail to the passage</button><p>Press G with warships selected, then click this merchant to escort it.</p>`;
  if (route.convoy) return '';
  if (dockedAt(w,s) !== home) return s.cargo || s.freight || s.machines?.length ? '' :
    `<button class="more" data-act="dockAt" data-id="${home.id}" data-tip="Dock at your home Town to dispatch grain">Dock at ${home.name} for grain</button>`;
  const no = route.canLoad(s);
  return `${map}<button class="deal" data-act="dispatchGrain" data-id="${s.id}" ${no ? 'disabled' : ''}
    data-tip="${no ?? 'Sail now. Persia will patrol the destination. The merchant returns after delivery.'}">Send grain · ${GRAIN_FISH} fish${no ? `<small>${no}</small>` : ''}</button>`;
}

export function armoury(w: World, h: Harbour) {
  const price = w.passage ? '60 amber' : '24 amber';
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
  const rows = supplies.filter(k => h.outpost ? k === 'shot' : k !== 'shot' || h.yard || h.workshop || h.tower || aboard(s,k) || h.shot)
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
