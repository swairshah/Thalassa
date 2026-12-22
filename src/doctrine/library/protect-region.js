// "Protect this region." Draw a region on the map, then assign ships.
export default {
  name: 'Protect Region',
  description: 'Hold a picket inside a region and attack anything that enters.',
  params: {
    area: { label: 'Region', type: 'region' },
    chase: { label: 'Chase beyond the edge', value: 30, min: 0, max: 150, step: 10 },
  },

  squad(group, { world, params, draw }) {
    const area = params.area;
    if (!area) return;
    const intruders = world.enemies.filter((e) => world.distance(e, area) < area.radius + params.chase);
    draw.circle(area, area.radius + params.chase, '#ff9d6b');

    // Share targets out: each ship prefers foes that fewer friends are already on.
    const load = new Map();
    group.forEach((ship, i) => {
      const reach = ship.role === 'bomber' ? 40 : 0;
      const foe = intruders.min((e) => ship.distanceTo(e) + (load.get(e.id) ?? 0) * 35 - reach);
      if (foe) {
        load.set(foe.id, (load.get(foe.id) ?? 0) + 1);
        draw.line(ship, foe, '#ff6b4a');
        if (ship.ramReady && ship.stamina > 0.4) ship.ram(foe);
        else if (ship.role === 'boarder' && ship.marines > foe.marines * 1.3) ship.board(foe);
        else ship.engage(foe);
      } else {
        const spot = area.spot(i, group.length, ship.role === 'bomber' ? 0.2 : 0.65);
        if (ship.distanceTo(spot) > 12) ship.moveTo(spot, { face: Math.atan2(spot.x - area.x, spot.z - area.z) });
        else ship.hold();
        ship.post = spot;
      }
    });
  },
};
