export default {
  name: 'Sea Raiders',
  description: 'Enemy mind. Hunts traders and lone ships in packs, runs from anything stronger.',
  priority: 50,
  params: { nerve: { label: 'Nerve', value: 1.1, min: 0.3, max: 3, step: 0.1 } },

  admiral(realm, { world, mem }) {
    if (world.time < (mem.next ?? 20)) return;
    mem.next = world.time + 6;
    realm.build(['ram', 'boarder', 'boarder', 'scout'][Math.floor(Math.random() * 4)]);
  },

  squad(pack, { world, mem, params }) {
    if (!pack.center) return;
    const prey = world.enemies.min((e) => e.distanceTo(pack.center) * (e.role === 'trader' ? 0.4 : 1));
    if (prey) {
      const guard = world.enemies.warships.within(prey, 90).strength;
      const lair = world.harbours.find((h) => h.mine);
      if (guard > pack.within(prey, 170).strength * params.nerve && guard > 3 && lair) {
        for (const ship of pack) world.distance(ship, lair) > 90 ? ship.dock(lair) : ship.engage(prey);
        return;
      }
      for (const ship of pack) {
        if (ship.role === 'boarder' && prey.role !== 'monster') ship.board(prey);
        else if (ship.ramReady && ship.role === 'ram') ship.ram(prey);
        else ship.engage(prey);
      }
      return;
    }
    // Prowl from shoal to shoal, where the fishing boats are.
    const haunts = [...world.shoals, ...world.harbours.filter((h) => !h.mine).map((h) => h.dock)];
    if (!mem.at || pack.center && world.distance(pack.center, mem.at) < 60 || world.time > mem.until) {
      mem.at = haunts[Math.floor(Math.random() * haunts.length)] ?? pack.center;
      mem.until = world.time + 80;
    }
    for (const ship of pack) ship.distanceTo(mem.at) > 30 ? ship.moveTo(mem.at) : ship.hold();
  },
};
