export default {
  name: 'Salvage Crew',
  description: 'Collect floating treasure when no enemy is near.',
  params: { reach: { label: 'Search radius', value: 260, min: 60, max: 800, step: 20 } },

  squad(group, { world, params, draw }) {
    const taken = new Set();
    for (const ship of group) {
      const foe = world.enemies.warships.nearest(ship);
      if (foe && ship.distanceTo(foe) < 90) continue;
      const loot = world.nearest(ship, world.treasures.filter((t) => !taken.has(t.x) && ship.distanceTo(t) < params.reach));
      if (!loot) continue;
      taken.add(loot.x);
      draw.line(ship, loot, '#ffd75e');
      ship.moveTo(loot, { arrive: 2 });
    }
  },
};
