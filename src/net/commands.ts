import * as artillery from '../sim/artillery';
import { makeShot, transfer } from '../sim/supplies';
import type { FactionId, Order, Ship } from '../sim/types';
import type { World } from '../sim/world';
import type { NetCommand } from './protocol';

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const vec = (v: unknown): v is { x: number; z: number } =>
  !!v && typeof v === 'object' && num((v as { x?: unknown }).x) && num((v as { z?: unknown }).z);

function validOrder(o: Order): boolean {
  if (!o || typeof o !== 'object' || typeof o.k !== 'string') return false;
  switch (o.k) {
    case 'move':
      return num(o.x) && num(o.z) && (o.face === undefined || num(o.face)) && (o.cap === undefined || num(o.cap));
    case 'attack':
    case 'board':
    case 'ram':
    case 'escort':
      return num(o.target);
    case 'repair':
    case 'assault':
    case 'bombard':
    case 'dock':
    case 'trade':
      return num(o.harbour) && (o.k === 'dock' || o.k === 'trade' || o.fort === undefined || num(o.fort));
    case 'patrol':
      return num(o.ax) && num(o.az) && num(o.bx) && num(o.bz) && num(o.leg);
    case 'fish':
      return num(o.shoal);
    case 'settle':
      return num(o.x) && num(o.z);
    case 'scout':
      return Array.isArray(o.area) && o.area.length >= 1 && o.area.length <= 16 && o.area.every(vec) && num(o.since) && (o.home === undefined || vec(o.home));
    case 'hold':
      return true;
    default:
      return false;
  }
}

/** Execute a player command on the authoritative Host World, strictly enforcing faction ownership. */
export function applyCommand(w: World, faction: FactionId, cmd: NetCommand): boolean {
  if (!cmd || typeof cmd !== 'object') return false;
  const ownShips = (ids: number[]): Ship[] => {
    if (!Array.isArray(ids)) return [];
    const out: Ship[] = [];
    for (const id of ids) {
      const s = w.get(id);
      if (s && s.faction === faction) out.push(s);
    }
    return out;
  };
  const ownHarbour = (id: number) => {
    const h = w.harbours[id];
    return h && h.faction === faction ? h : undefined;
  };

  switch (cmd.k) {
    case 'order': {
      if (!validOrder(cmd.order)) return false;
      const ships = ownShips(cmd.ships);
      if (!ships.length) return false;
      w.order(ships.map((s) => s.id), () => ({ ...cmd.order }), Boolean(cmd.queue));
      return true;
    }
    case 'formation': {
      if (!vec(cmd.at) || !num(cmd.face)) return false;
      const ships = ownShips(cmd.ships);
      if (!ships.length) return false;
      const slots = w.formation(ships, cmd.at, cmd.face, cmd.shape, cmd.width);
      const cap = ships.length > 1 ? Math.min(...ships.map((x) => x.cls.speed)) : undefined;
      w.order(
        ships.map((s) => s.id),
        (s) => {
          const p = slots.get(s.id);
          return p ? { k: 'move', x: p.x, z: p.z, face: cmd.face, cap, attack: cmd.attack } : null;
        },
        Boolean(cmd.queue),
      );
      return true;
    }
    case 'stop': {
      const ships = ownShips(cmd.ships);
      if (!ships.length) return false;
      for (const s of ships) {
        s.orders = [{ k: 'hold' }];
        s.post = { x: s.x, z: s.z };
      }
      return true;
    }
    case 'clearOrders': {
      const ships = ownShips(cmd.ships);
      if (!ships.length) return false;
      for (const s of ships) {
        w.passage?.escorts.delete(s.id);
        s.orders = [];
        s.ramRun = 0;
      }
      return true;
    }
    case 'ammo': {
      if (cmd.ammo !== 'stone' && cmd.ammo !== 'fire' && cmd.ammo !== 'lime') return false;
      const ships = ownShips(cmd.ships);
      if (!ships.length) return false;
      for (const s of ships) {
        s.ammoPref = cmd.ammo;
        s.ammo = cmd.ammo;
      }
      return true;
    }
    case 'firePolicy': {
      const ships = ownShips(cmd.ships);
      if (!ships.length) return false;
      for (const s of ships) s.firePolicy = cmd.policy;
      return true;
    }
    case 'aimCrew': {
      const ships = ownShips(cmd.ships);
      if (!ships.length) return false;
      for (const s of ships) s.aimCrew = cmd.aimCrew;
      return true;
    }
    case 'buildShip': {
      const h = ownHarbour(cmd.harbour);
      return h ? w.build(faction, h, cmd.role) : false;
    }
    case 'cancelBuild': {
      const h = ownHarbour(cmd.harbour);
      if (!h) return false;
      w.cancelBuild(h, cmd.index);
      return true;
    }
    case 'upgrade': {
      const h = ownHarbour(cmd.harbour);
      if (!h || (cmd.at !== undefined && !vec(cmd.at))) return false;
      return w.upgrade(faction, h, cmd.building, cmd.at);
    }
    case 'cancelWorks': {
      const h = ownHarbour(cmd.harbour);
      if (!h) return false;
      w.cancelWorks(h);
      return true;
    }
    case 'craft':
      return w.craft(faction, cmd.craft);
    case 'power':
      if (cmd.at !== undefined && !vec(cmd.at)) return false;
      return w.call(faction, cmd.power, cmd.at ?? { x: 0, z: 0 });
    case 'buyFood': {
      const h = cmd.harbour !== undefined ? ownHarbour(cmd.harbour) : undefined;
      if (cmd.harbour !== undefined && !h) return false;
      return w.buyFood(faction, h);
    }
    case 'hire': {
      const h = ownHarbour(cmd.harbour);
      return h ? w.hire(faction, h) : false;
    }
    case 'chart':
      return w.chart(faction) !== null;
    case 'fit': {
      const s = w.get(cmd.ship);
      if (!s || s.faction !== faction) return false;
      return w.fit(faction, s, cmd.gear);
    }
    case 'rally': {
      const h = ownHarbour(cmd.harbour);
      if (!h || (cmd.at !== null && !vec(cmd.at))) return false;
      h.rally = cmd.at ? { x: cmd.at.x, z: cmd.at.z } : null;
      return true;
    }
    case 'transfer': {
      const s = w.get(cmd.ship);
      const h = ownHarbour(cmd.harbour);
      if (!s || s.faction !== faction || !h) return false;
      return transfer(w, s, h, cmd.kind, cmd.load, cmd.amount) > 0;
    }
    case 'focusFort': {
      const h = ownHarbour(cmd.harbour);
      const target = w.get(cmd.target);
      if (!h || !target || !w.hostile(faction, target.faction)) return false;
      const plot = h.plots.find((p) => p.id === cmd.plotId);
      if (!plot) return false;
      return !artillery.focus(w, h, plot, target);
    }
    case 'fortAction': {
      const h = ownHarbour(cmd.harbour);
      if (!h) return false;
      const plot = cmd.plotId !== undefined ? h.plots.find((p) => p.id === cmd.plotId) : undefined;
      switch (cmd.action) {
        case 'research':
          return !!cmd.group && !!cmd.stat && !artillery.research(w, h, cmd.group, cmd.stat);
        case 'produce':
          return !!cmd.machine && !artillery.produce(w, h, cmd.machine);
        case 'repair':
        case 'replenish':
          return !artillery.service(w, h, cmd.action);
        case 'expand':
          return !!plot && !artillery.expand(w, h, plot);
        case 'fit':
          return !!plot && !!cmd.machine && !artillery.fit(w, h, plot, cmd.machine, cmd.source === 'stock' ? 'stock' : undefined);
        case 'install': {
          const s = cmd.ship !== undefined ? w.get(cmd.ship) : undefined;
          return !!plot && !!cmd.machine && !!s && s.faction === faction && !artillery.fit(w, h, plot, cmd.machine, s);
        }
        case 'unfocus':
          if (!plot) return false;
          delete artillery.battery(plot).focus;
          return true;
        case 'scrap': {
          if (!plot || !num(cmd.index)) return false;
          const b = artillery.battery(plot);
          if (cmd.index < 0 || cmd.index >= b.mounts.length) return false;
          b.mounts.splice(cmd.index, 1);
          return true;
        }
        case 'pack':
        case 'load':
        case 'unload': {
          const s = cmd.ship !== undefined ? w.get(cmd.ship) : undefined;
          if (!s || s.faction !== faction || !cmd.machine) return false;
          return cmd.action === 'unload'
            ? !artillery.unload(w, s, cmd.machine)
            : !artillery.pack(w, s, cmd.machine, cmd.action === 'load');
        }
        default:
          return false;
      }
    }
    case 'makeShot': {
      const h = ownHarbour(cmd.harbour);
      return h ? makeShot(w, h) : false;
    }
    case 'claims': {
      if (!Array.isArray(cmd.claims)) return false;
      for (const [id, rc] of w.remoteClaims) if (rc.faction === faction) w.remoteClaims.delete(id);
      let applied = false;
      for (const c of cmd.claims) {
        if (!c || typeof c !== 'object' || !num(c.id)) continue;
        const s = w.get(c.id);
        if (!s || s.faction !== faction) continue;
        const entry = {
          faction,
          helm: c.helm ? { v: c.helm, by: 'doctrine' } : undefined,
          guns: c.guns ? { v: c.guns, by: 'doctrine' } : undefined,
          sprint: c.sprint !== undefined && c.sprint !== null ? { v: Boolean(c.sprint), by: 'doctrine' } : undefined,
          ammo: c.ammo === 'stone' || c.ammo === 'fire' || c.ammo === 'lime' ? { v: c.ammo, by: 'doctrine' } : undefined,
          until: w.time + 1.5,
        };
        if (entry.helm || entry.guns || entry.sprint || entry.ammo) {
          w.remoteClaims.set(s.id, entry);
          if (entry.helm) s.helm = entry.helm;
          if (entry.guns) s.guns = entry.guns;
          if (entry.sprint) s.sprint = entry.sprint;
          if (entry.ammo) s.ammoClaim = entry.ammo;
          applied = true;
        }
      }
      return applied || cmd.claims.length === 0;
    }
  }
}
