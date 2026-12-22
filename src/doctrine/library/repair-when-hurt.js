// "When life falls under 30%, go to dock and repair."
// Its priority is above your direct orders, so a dying ship will always break off.
export default {
  name: 'Repair When Hurt',
  description: 'Damaged ships break off, repair at the nearest dock, then return.',
  priority: 150,
  params: {
    leaveAt: { label: 'Break off below', type: 'percent', value: 0.3, min: 0.1, max: 0.9, step: 0.05 },
    returnAt: { label: 'Return above', type: 'percent', value: 0.9, min: 0.2, max: 1, step: 0.05 },
    crewToo: { label: 'Also when crew is low', type: 'boolean', value: true },
  },

  tick(ship, { params, log }) {
    const { mem } = ship;
    const worst = params.crewToo ? Math.min(ship.hull, ship.crew) : ship.hull;

    if (!mem.repairing && worst < params.leaveAt && ship.nearestDock()) {
      mem.repairing = true;
      log(ship.name, 'is breaking off for repairs');
    }
    if (mem.repairing && worst >= Math.min(params.returnAt, 0.99)) mem.repairing = false;

    if (mem.repairing) {
      ship.repair();
      if (ship.underAttack) ship.sprint();
    }
  },
};
