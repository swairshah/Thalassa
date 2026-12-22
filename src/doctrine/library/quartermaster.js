// An admiral hook runs once per tick for the whole realm: use it to automate the economy.
export default {
  name: 'Quartermaster',
  description: 'Keeps a target fleet mix in production and upgrades harbours with spare gold.',
  params: {
    traders: { label: 'Traders', value: 4, min: 0, max: 10, step: 1 },
    boarders: { label: 'Boarders', value: 4, min: 0, max: 12, step: 1 },
    rams: { label: 'Rams', value: 5, min: 0, max: 12, step: 1 },
    bombers: { label: 'Bombers', value: 4, min: 0, max: 12, step: 1 },
    reserve: { label: 'Keep gold in reserve', value: 200, min: 0, max: 2000, step: 50 },
  },

  admiral(realm, { world, params, log }) {
    if (Math.floor(world.time * 4) % 8) return;
    const queued = realm.harbours.flatMap((h) => h.queue);
    const have = (role) => world.fleet.role(role).length + queued.filter((q) => q === role).length;
    const wanted = [['trader', params.traders], ['boarder', params.boarders], ['ram', params.rams], ['bomber', params.bombers]]
      .filter(([, n]) => n > 0)
      .map(([role, n]) => ({ role, fill: have(role) / n }))
      .filter((w) => w.fill < 1)
      .sort((a, b) => a.fill - b.fill);

    for (const { role } of wanted) {
      if (realm.gold < realm.cost(role).gold + params.reserve) break;
      if (realm.build(role)) return log('Laid down a', role);
    }
    const home = realm.harbours.find((h) => h.capital) ?? realm.harbours[0];
    if (!home || realm.gold < params.reserve + 700) return;
    for (const what of ['yard', 'market', 'tower']) if (realm.upgrade(home, what)) return log('Upgraded', what, 'at', home.name);
  },
};
