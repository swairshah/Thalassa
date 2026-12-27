// The enemy uses exactly the same API as you. Fork this and send it into the Proving Grounds.
export default {
  name: 'Persian Admiral',
  description: 'Enemy mind. Builds an economy, defends its ports, masses a fleet, then attacks.',
  priority: 50,
  params: {
    mass: { label: 'Attack strength', value: 16, min: 4, max: 60, step: 2 },
    traders: { label: 'Traders', value: 3, min: 0, max: 8, step: 1 },
    peace: { label: 'Build no warships before', value: 0, min: 0, max: 900, step: 30 },
    pace: { label: 'Seconds between warships', value: 0, min: 0, max: 120, step: 5 },
  },

  admiral(realm, { world, mem, params }) {
    if (world.time < (mem.next ?? 0)) return;
    mem.next = world.time + 3;
    const queued = realm.harbours.flatMap((h) => h.queue);
    const have = (role) => world.fleet.role(role).length + queued.filter((q) => q === role).length;
    const home = realm.harbours.find((h) => h.capital) ?? realm.harbours[0];
    if (!home) return;
    if (world.grainRoute && home.yard && have('ram') + have('boarder') < 2 &&
        world.time >= (mem.nextHull ?? 0) && realm.build(have('ram') ? 'boarder' : 'ram')) {
      mem.nextHull = world.time + params.pace;
      return;
    }
    if (have('boat') < 4 && realm.build('boat')) return;
    if (have('trader') < params.traders && realm.build('trader')) return;
    const town = [['yard', 60], ['workshop', 200], ['market', 260], ['smithy', 320], ['hall', 400], ['sea', 480], ['war', 640]];
    if (!home.building) for (const [what, at] of town) if (!home.has(what) && world.time > at) { if (realm.upgrade(home, what)) return; if (realm.amber < 380) return; break; }
    if (world.time > 500) for (const what of ['ram', 'armour']) if (realm.amber > 700 && realm.craft(what)) return;
    if (home.has('war') && realm.amber > 700 && realm.learn('fire')) return;
    const plan = realm.learned('fire') ? ['ram', 'bomber', 'boarder', 'fire', 'bomber', 'boarder', 'ram'] : home.has('workshop') ? ['ram', 'bomber', 'boarder'] : ['ram', 'boarder', 'ram', 'scout'];
    mem.i ??= 0;
    if (world.time < Math.max(params.peace, mem.nextHull ?? 0)) return;
    if (world.time > 700 && !have('flagship') && realm.amber > 1000 && realm.build('flagship')) return;
    if (realm.build(plan[mem.i % plan.length])) { mem.i++; mem.nextHull = world.time + params.pace; }
  },

  squad(group, { world, mem, params }) {
    let army = group.warships.without(group.scouts);
    const ports = world.harbours;
    const home = ports.find((h) => h.mine && h.capital) ?? ports.find((h) => h.mine);

    // Defend first.
    const alarm = ports.find((h) => h.mine && (h.underAttack || world.enemies.warships.within(h, 130).length));
    const invaders = alarm ? world.enemies.warships.within(alarm, 190) : null;
    if (alarm && invaders.length) return this.fight(army, invaders, world);

    // The destination is public. The merchant itself must be sighted.
    const gate = world.grainRoute;
    if (gate) {
      const grain = world.enemies.traders.find(s => s.grain);
      const patrol = group.warships.above(0.35).by(s => s.distanceTo(gate)).slice(0, 3);
      for (const s of patrol) {
        if (grain) {
          if (s.role === 'boarder' && s.marines > grain.marines) s.board(grain);
          else if (s.role === 'ram' && s.ramReady) s.ram(grain);
          else s.engage(grain);
        } else {
          const enemy = world.enemies.warships.within(s, 85).nearest(s);
          if (enemy) s.engage(enemy);
          else s.moveTo(gate, { arrive: 20 });
        }
      }
      group = group.without(patrol);
      army = army.without(patrol);
    }

    // Commit once strong enough, and call it off when the fleet is spent.
    if (mem.goal === undefined && army.strength >= params.mass) {
      const from = army.center;
      mem.goal = ports.filter((h) => !h.mine)
        .sort((a, b) => world.distance(a, from) * (a.neutral ? 0.6 : 1) - world.distance(b, from) * (b.neutral ? 0.6 : 1))[0]?.id;
      mem.start = army.strength; mem.since = world.time;
    }
    const goal = mem.goal !== undefined && ports.find((h) => h.id === mem.goal);
    if (goal && (goal.mine || army.strength < mem.start * 0.4 || world.time - mem.since > 420)) { mem.goal = undefined; return; }

    if (goal) {
      const foes = army.center ? world.enemies.within(army.center, 150) : [];
      if (foes.length && foes.strength > 1.5) return this.fight(army, foes, world, goal);
      const spread = army.center ? army.within(army.center, 90).length / army.length : 1;
      for (const ship of army) {
        const far = ship.distanceTo(goal);
        if (far > 230 && spread < 0.7 && ship.distanceTo(army.center) > 70) ship.moveTo(army.center);
        else ship.assault(goal);
      }
      return;
    }
    // Gather at home.
    army.forEach((ship, i) => {
      if (!home) return;
      const a = i * 2.4, r = 34 + 9 * Math.sqrt(i);
      const spot = { x: home.dock.x + Math.sin(a) * r, z: home.dock.z + Math.cos(a) * r };
      if (ship.hull < 0.8 || ship.crew < 0.7) return ship.dock(home);
      ship.post = spot;
    });
    group.scouts.forEach((ship) => {
      const m = ship.mem;
      const threat = world.enemies.warships.nearest(ship);
      if (threat && ship.distanceTo(threat) < 80) return ship.flee(threat);
      if (!m.at || ship.distanceTo(m.at) < 25 || world.time > m.until) { m.at = { x: Math.random() * 800 - 400, z: Math.random() * 800 - 400 }; m.until = world.time + 60; }
      ship.moveTo(m.at);
    });
  },

  // Plain methods work too: `this` is the doctrine.
  fight(army, foes, world, goal) {
    const load = {};
    for (const ship of army) {
      const pick = foes.min((e) => ship.distanceTo(e) + (load[e.id] ?? 0) * 22 - e.strength * 3);
      if (!pick) continue;
      load[pick.id] = (load[pick.id] ?? 0) + 1;
      if (ship.role === 'boarder' && pick.role !== 'monster' && ship.marines > pick.marines * 1.2) ship.board(pick);
      else if (ship.ramReady && ship.stamina > 0.35 && ship.role === 'ram') ship.ram(pick);
      else if (goal && ship.role === 'bomber' && ship.distanceTo(goal) < 115) ship.assault(goal);
      else ship.engage(pick);
    }
  },
};
