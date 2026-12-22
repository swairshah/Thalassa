// Controls only the guns: movement is left to the doctrines below it.
export default {
  name: 'Focus Fire',
  description: 'Everyone shoots the same ship until it sinks. Leaves steering alone.',
  priority: 60,
  params: { pick: { label: 'Target', type: 'select', value: 'weakest', options: ['weakest', 'strongest', 'nearest'] } },

  squad(group, { world, params, mem, draw }) {
    if (!group.center) return;
    const near = world.enemies.within(group.center, 140);
    let target = near.find((e) => e.id === mem.id);
    if (!target) {
      target = params.pick === 'nearest' ? near.nearest(group.center) : params.pick === 'strongest' ? near.strongest() : near.weakest();
      mem.id = target?.id;
    }
    if (!target) return;
    draw.circle(target, 14, '#ff4a3a');
    for (const ship of group) if (ship.distanceTo(target) <= ship.range) ship.fireAt(target);
  },
};
