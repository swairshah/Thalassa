// Rams wait for the enemy to be busy, then strike the flank.
export default {
  name: 'Hammer & Anvil',
  description: 'Rams line up on enemy flanks, strike, pull away and strike again.',
  roles: ['ram', 'flagship'],
  params: { hunt: { label: 'Search radius', value: 180, min: 60, max: 500, step: 20 } },

  tick(ship, { world, params, draw }) {
    const foe = world.enemies.within(ship, params.hunt).min((e) => ship.distanceTo(e) - e.strength * 8);
    if (!foe) return;
    if (!ship.ramReady) return ship.flee(foe);
    const side = Math.sign(Math.sin(foe.angleTo(ship) - foe.heading)) || 1;
    const flank = { x: foe.x + Math.cos(foe.heading) * side * 48, z: foe.z - Math.sin(foe.heading) * side * 48 };
    const angle = Math.abs(Math.sin(foe.angleTo(ship) - foe.heading));
    if (angle > 0.7 || ship.distanceTo(foe) < 30 || !world.isWater(flank)) { draw.line(ship, foe, '#ffb347'); ship.ram(foe); }
    else { ship.say('Turning the flank'); ship.moveTo(flank); }
  },
};
