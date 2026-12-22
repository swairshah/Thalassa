export default {
  name: 'Onslaught',
  description: 'Enemy mind. No plan and no retreat: go straight for ships and ports.',
  priority: 50,

  squad(group, { world, mem }) {
    if (world.time > (mem.until ?? 0)) { mem.until = world.time + 45; mem.sweep = { x: Math.random() * 760 - 380, z: Math.random() * 760 - 380 }; }
    const ports = world.harbours.filter((h) => h.hostile);
    for (const ship of group) {
      const foe = world.enemies.within(ship, 130).min((e) => ship.distanceTo(e) + (e.role === 'trader' ? 50 : 0));
      if (foe) {
        if (ship.role === 'boarder' && foe.role !== 'monster' && ship.marines > foe.marines) ship.board(foe);
        else if (ship.ramReady && ship.role === 'ram' && ship.stamina > 0.35) ship.ram(foe);
        else ship.engage(foe);
        continue;
      }
      const port = world.nearest(ship, ports);
      if (port) ship.assault(port);
      else ship.moveTo(mem.sweep);
    }
  },
};
