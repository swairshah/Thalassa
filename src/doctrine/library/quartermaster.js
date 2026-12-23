// An admiral hook runs once per tick for the whole realm: use it to automate the economy.
export default {
  name: 'Quartermaster',
  description: 'Keeps a target fleet mix in production and upgrades harbours with spare gold.',
  params: {
    boats: { label: 'Fishing boats', value: 5, min: 0, max: 10, step: 1 },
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
    const wanted = [['boat', params.boats], ['trader', params.traders], ['boarder', params.boarders], ['ram', params.rams], ['bomber', params.bombers]]
      .filter(([, n]) => n > 0)
      .map(([role, n]) => ({ role, fill: have(role) / n }))
      .filter((w) => w.fill < 1)
      .sort((a, b) => a.fill - b.fill);

    if (realm.amber > 160 && realm.gold < 500) realm.sell();

    // The town comes first: each step opens up the next.
    const town = ['yard', 'hall', 'moorage', 'workshop', 'smithy', 'tower', 'sea', 'market', 'war', 'school', 'yard', 'moorage', 'tower'];
    const home = realm.harbours.find((h) => h.capital) ?? realm.harbours[0];
    const seen = {};
    if (home && !home.building && have('boat') >= Math.min(3, params.boats)) for (const what of town) {
      seen[what] = (seen[what] ?? 0) + 1;
      if (home.has(what) >= seen[what]) continue;
      if (realm.upgrade(home, what)) return log('Building', what, 'at', home.name);
      if (have('ram') + have('boarder') < 4 && home.has('yard')) break;
      return;
    }
    for (const what of ['armour', 'power', 'ram', 'range', 'speed']) if (realm.gold > params.reserve + 300 && realm.craft(what)) return log('Smithy finished', what);
    for (const { role } of wanted) {
      if (realm.gold < realm.cost(role).gold + params.reserve) break;
      if (realm.build(role)) return log('Laid down a', role);
    }
  },
};
