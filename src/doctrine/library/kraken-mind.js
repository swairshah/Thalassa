export default {
  name: 'Kraken',
  description: 'Lurks in its lair, drags down whoever sails over it, then sinks out of sight.',
  priority: 50,
  tick(beast, { world, mem }) {
    mem.lair ??= { x: beast.x, z: beast.z };
    const prey = world.enemies.within(mem.lair, 105).nearest(beast);
    if (prey && beast.distanceTo(prey) > 12) beast.moveTo(prey, { arrive: 9 });
    else if (!prey && beast.distanceTo(mem.lair) > 12) beast.moveTo(mem.lair);
  },
};
