// What every warship does when nobody tells it otherwise.
// It sits at the bottom of the stack, so anything you add overrides it.
export default {
  name: 'Standard Orders',
  description: 'Fight what comes close, then return to station.',
  roles: ['scout', 'boarder', 'ram', 'bomber', 'fire', 'flagship', 'siege'],
  priority: 0,

  tick(ship, { world }) {
    const alert = Math.max(75, ship.range * 1.15);
    const foe = world.enemies.within(ship.post, alert + 40).nearest(ship);

    if (foe && ship.distanceTo(foe) < alert) {
      if (ship.role === 'scout' && foe.role !== 'trader') return ship.engage(foe, 42);
      if (ship.role === 'boarder' && foe.crew * 100 < 60 && ship.marines > foe.marines * 1.5) return ship.board(foe);
      if (ship.role === 'ram' && ship.ramReady && ship.stamina > 0.4) return ship.ram(foe);
      return ship.engage(foe);
    }
    if (ship.distanceTo(ship.post) > 14) ship.moveTo(ship.post);
  },
};
