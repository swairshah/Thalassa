import { focus } from '../sim/artillery';
import { makeShot, transfer } from '../sim/supplies';
import type { FactionId, Ship } from '../sim/types';
import type { World } from '../sim/world';
import type { NetCommand } from './protocol';

/** Execute a player command on the authoritative Host World, strictly enforcing faction ownership. */
export function applyCommand(w: World, faction: FactionId, cmd: NetCommand): boolean {
  const ownShips = (ids: number[]): Ship[] => {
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
      const ships = ownShips(cmd.ships);
      if (!ships.length) return false;
      for (const s of ships) {
        if (cmd.queue) s.orders.push({ ...cmd.order });
        else s.orders = [{ ...cmd.order }];
      }
      return true;
    }
    case 'formation': {
      const ships = ownShips(cmd.ships);
      if (!ships.length) return false;
      const slots = w.formation(ships, cmd.at, cmd.face, cmd.shape, cmd.width);
      const cap = ships.length > 1 ? Math.min(...ships.map((x) => x.cls.speed)) : undefined;
      for (const s of ships) {
        const p = slots.get(s.id);
        if (!p) continue;
        const order = { k: 'move' as const, x: p.x, z: p.z, face: cmd.face, cap, attack: cmd.attack };
        if (cmd.queue) s.orders.push(order);
        else s.orders = [order];
      }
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
    case 'ammo': {
      const ships = ownShips(cmd.ships);
      if (!ships.length) return false;
      for (const s of ships) s.ammo = cmd.ammo;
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
      return h ? w.upgrade(faction, h, cmd.building, cmd.at) : false;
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
      if (!h) return false;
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
      return !focus(w, h, plot, target);
    }
    case 'makeShot': {
      const h = ownHarbour(cmd.harbour);
      return h ? makeShot(w, h) : false;
    }
    case 'claims': {
      let applied = false;
      for (const c of cmd.claims) {
        const s = w.get(c.id);
        if (!s || s.faction !== faction) continue;
        if (c.helm !== undefined) s.helm = c.helm ? { v: c.helm, by: 'doctrine' } : null;
        if (c.guns !== undefined) s.guns = c.guns ? { v: c.guns, by: 'doctrine' } : null;
        if (c.sprint !== undefined) s.sprint = c.sprint !== null ? { v: c.sprint, by: 'doctrine' } : null;
        if (c.ammo !== undefined) s.ammoClaim = c.ammo ? { v: c.ammo, by: 'doctrine' } : null;
        applied = true;
      }
      return applied;
    }
  }
}
