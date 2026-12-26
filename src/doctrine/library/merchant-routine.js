// Boats gather fish and amber, or look for them. Merchants fish when food is short, otherwise trade.
export default {
  name: 'Merchant Routine',
  description: 'Boats gather fish and amber and search for more. Merchants carry cargo between ports.',
  roles: ['trader', 'boat'],
  priority: 5,
  params: {
    larder: { label: 'Fish until provisions reach', value: 200, min: 0, max: 1000, step: 50 },
    amber: { label: 'Share of boats on amber', type: 'percent', value: 0.6, min: 0, max: 1, step: 0.1 },
    danger: { label: 'Run from warships within', value: 65, min: 20, max: 140, step: 5 },
  },

  tick(ship, { world, realm, params }) {
    if (ship.grain) return;
    if (ship.supplyPort) return ship.dock(ship.supplyPort);
    const threat = world.enemies.warships.nearest(ship);
    if (threat && ship.distanceTo(threat) < params.danger && !ship.docked) {
      ship.say('Running!');
      const home = ship.nearestDock();
      return home && ship.distanceTo(home) < threat.distanceTo(home) ? ship.dock(home) : ship.flee(threat);
    }
    const { mem } = ship;
    if (ship.cargo && ship.cargo.kind !== 'trade') {
      if (ship.full) mem.full = true;
      if (mem.full) {
        const port = ship.unloadPort;
        return port ? ship.dock(port) : ship.hold();
      }
    } else mem.full = false;

    if (ship.role === 'boat') return this.gather(ship, world, realm, params);

    if (!ship.cargo) mem.job = realm.fish < params.larder && world.fleet.boats.length < 3 ? 'fish' : 'trade';
    if (mem.job === 'fish' && ship.cargo?.kind !== 'trade') {
      const shoal = world.nearest(ship, world.shoals.filter((s) => s.left > 80));
      if (shoal) return ship.gather(shoal);
    }
    // Pick the port with the best profit for the time spent sailing.
    const ports = world.harbours.filter((h) => !h.hostile && !h.underAttack && world.explored(h));
    if (!ship.cargo) return ship.dock(world.nearest(ship, ports));
    const from = world.harbours.find((h) => h.id === ship.lastPort);
    let best = null, score = 0;
    for (const port of ports) {
      if (!from || port.id === from.id) continue;
      const leg = world.distance(from, port);
      const value = (leg * (port.neutral ? 1.3 : 1) + 40) / (leg + 90);
      if (value > score) { score = value; best = port; }
    }
    if (best) ship.dock(best);
    else this.explore(ship, world);
  },

  gather(ship, world, realm, params) {
    const rich = (list) => list.filter((b) => b.left > 25);
    const amber = world.nearest(ship, rich(world.amber)), fish = world.nearest(ship, rich(world.shoals));
    const boats = world.fleet.boats, i = boats.findIndex((b) => b.id === ship.id);
    const wantsAmber = i < Math.round(boats.length * params.amber) && realm.fish > 30;
    // One boat keeps looking until both kinds are known.
    if (!ship.cargo && (!amber || !fish) && (i === boats.length - 1 || (!amber && !fish))) return this.explore(ship, world);
    const kind = ship.cargo?.kind;
    const bed = kind === 'amber' ? amber : kind === 'fish' ? fish : (wantsAmber ? amber ?? fish : fish ?? amber);
    if (bed) ship.gather(bed);
    else this.explore(ship, world);
  },

  explore(ship, world) {
    const m = ship.mem;
    if (!m.look || ship.distanceTo(m.look) < 25 || world.explored(m.look) || world.time > m.until) {
      m.look = null;
      for (let n = 0; n < 12 && !m.look; n++) {
        const a = Math.random() * Math.PI * 2, r = 70 + n * 22, p = { x: ship.x + Math.sin(a) * r, z: ship.z + Math.cos(a) * r };
        if (Math.abs(p.x) < 460 && Math.abs(p.z) < 460 && world.isWater(p) && !world.explored(p) && (n > 8 || !ship.nearestDock() || world.distance(p, ship.nearestDock()) < 230)) m.look = p;
      }
      m.until = world.time + 40;
    }
    if (m.look) { ship.say('Exploring'); ship.moveTo(m.look); }
  },
};
