export default {
  name: 'Escort Convoy',
  description: 'Shadow the traders (or flagship) and pounce on whatever threatens them.',
  params: { guard: { label: 'Guard', type: 'select', value: 'traders', options: ['traders', 'flagship'] } },

  squad(group, { world, params }) {
    const wards = params.guard === 'flagship' ? world.fleet.role('flagship') : world.fleet.traders;
    if (!wards.length) return;
    group.forEach((ship, i) => {
      const ward = wards[i % wards.length];
      const threat = world.enemies.within(ward, 110).nearest(ward);
      if (threat) ship.ramReady && ship.stamina > 0.4 ? ship.ram(threat) : ship.engage(threat);
      else ship.follow(ward, 26);
      ship.post = ward;
    });
  },
};
