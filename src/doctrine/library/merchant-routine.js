// Traders fish when provisions run low, otherwise carry cargo between ports.
export default {
  name: 'Merchant Routine',
  description: 'Fish the shoals, run cargo between ports, avoid warships.',
  roles: ['trader'],
  priority: 5,
  params: {
    larder: { label: 'Fish until provisions reach', value: 250, min: 0, max: 1000, step: 50 },
    danger: { label: 'Run from warships within', value: 65, min: 20, max: 140, step: 5 },
  },

  tick(ship, { world, realm, params }) {
    const threat = world.enemies.warships.nearest(ship);
    if (threat && ship.distanceTo(threat) < params.danger && !ship.docked) {
      ship.say('Running!');
      const home = ship.nearestDock();
      return home && ship.distanceTo(home) < threat.distanceTo(home) ? ship.dock(home) : ship.flee(threat);
    }

    const { mem } = ship;
    if (!ship.cargo) mem.job = realm.fish < params.larder ? 'fish' : 'trade';

    if (ship.cargo?.kind === 'fish') {
      if (ship.cargo.amount >= 59) mem.full = true;
      if (mem.full) return ship.dock();
    } else mem.full = false;

    if (mem.job === 'fish' && ship.cargo?.kind !== 'gold') {
      const shoal = world.nearest(ship, world.shoals.filter((s) => s.fish > 80));
      if (shoal) return ship.fish(shoal);
    }

    // Pick the port with the best profit for the time spent sailing.
    const ports = world.harbours.filter((h) => !h.hostile && !h.underAttack);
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
  },
};
