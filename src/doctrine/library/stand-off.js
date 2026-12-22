// Keep long-range ships at the edge of their range, and share the verb with other doctrines.
export default {
  name: 'Stand Off & Shoot',
  description: 'Fight at maximum range. Back away from anything that closes in.',
  params: { reach: { label: 'Preferred range', type: 'percent', value: 0.9, min: 0.5, max: 1, step: 0.05 } },

  // Any other doctrine can now call ship.kite(target).
  verbs: {
    kite(ship, foe, reach = 0.9) {
      const gap = ship.distanceTo(foe), ideal = ship.range * reach;
      ship.fireAt(foe);
      if (gap < ideal * 0.7) { ship.sprint(gap < ideal * 0.4); return ship.flee(foe); }
      return ship.engage(foe, ideal);
    },
  },

  tick(ship, { world, params }) {
    const foe = world.enemies.nearest(ship);
    if (foe && ship.distanceTo(foe) < ship.range * 1.4) ship.kite(foe, params.reach);
  },
};
