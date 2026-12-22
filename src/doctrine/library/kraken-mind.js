export default {
  name: 'Kraken',
  description: 'Lurks in its lair, drags down whoever sails over it, then sinks out of sight.',
  priority: 50,
  params: { wakes: { label: 'Wakes at', value: 0, min: 0, max: 900, step: 30 } },
  tick(beast, { world, mem, params }) {
    if (world.time < params.wakes && beast.hull > 0.99) return beast.hold();
    mem.lair ??= { x: beast.x, z: beast.z };
    const prey = world.enemies.within(mem.lair, 105).nearest(beast);
    if (prey && beast.distanceTo(prey) > 12) beast.moveTo(prey, { arrive: 9 });
    else if (!prey && beast.distanceTo(mem.lair) > 12) beast.moveTo(mem.lair);
  },
};
