// "Boarder ships should board while bombers attack the rest of the ships."
export default {
  name: 'Board & Bombard',
  description: 'Boarders seize the best prizes. Bombers and escorts hit everything else.',
  params: {
    perPrize: { label: 'Boarders per prize', value: 2, min: 1, max: 4, step: 1 },
    hunt: { label: 'Search radius', value: 220, min: 80, max: 600, step: 20 },
    burn: { label: 'Bombers use fire pots', type: 'boolean', value: true },
  },

  squad(group, { world, params, draw }) {
    if (!group.center) return;
    const foes = world.enemies.within(group.center, params.hunt).filter((e) => e.role !== 'monster');
    if (!foes.length) return;

    // Prizes: expensive ships with thin crews, close to our boarders.
    const boarders = group.boarders;
    const prizes = foes.by((e) => e.marines * 2 + (boarders.center ? e.distanceTo(boarders.center) : 0) - e.strength * 12)
      .slice(0, Math.ceil(boarders.length / params.perPrize));
    boarders.forEach((ship, i) => {
      const prize = prizes[Math.floor(i / params.perPrize)];
      if (!prize) return;
      draw.line(ship, prize, '#7fe0a2');
      ship.board(prize);
      if (ship.distanceTo(prize) < 60) ship.sprint();
    });

    const rest = foes.without(prizes);
    const targets = rest.length ? rest : foes;
    for (const ship of group.without(boarders)) {
      const foe = targets.min((e) => ship.distanceTo(e) + e.hullPoints * 0.15);
      if (ship.role === 'bomber' && params.burn && rest.length) ship.ammo(foe.burning ? 'stone' : 'fire');
      if (!rest.length && ship.distanceTo(foe) < 60) ship.holdFire(); // do not sink the prize
      if (ship.ramReady && rest.length && ship.stamina > 0.5) ship.ram(foe);
      else ship.engage(foe);
    }
  },
};
