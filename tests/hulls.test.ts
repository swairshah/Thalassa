import { expect, test } from 'vitest';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { fitDeck, hullForm, plankHull } from '../src/render/hulls';
import { Kit } from '../src/render/kit';
import { CLASSES } from '../src/sim/defs';

const roles = Object.values(CLASSES).map(cls => cls.role).filter(role => role !== 'monster');

test.each(roles)('%s has closed waterline sections and a finite deck mesh', role => {
  const form = hullForm(role,CLASSES[role].length), planks = new Kit(), deck = new Kit();
  plankHull(planks,role,1,form);
  const mesh = new Mesh(planks.build(),new MeshBasicMaterial({side: DoubleSide}));
  const ray = new Raycaster();
  for (const t of [.16,.45,.81]) {
    ray.set(new Vector3(-20,.06,form.Z(t)),new Vector3(1,0,0));
    expect(ray.intersectObject(mesh)).toHaveLength(role === 'bomber' ? 4 : 2);
  }
  for (const x of form.keels) {
    ray.set(new Vector3(x+.03,.06,-20),new Vector3(0,0,1));
    expect(ray.intersectObject(mesh)).toHaveLength(2);
  }
  fitDeck(deck,role,1,form);
  expect(deck.build().attributes.position.array.every(Number.isFinite)).toBe(true);
});

test('bomber, boarder and royal ship have distinct proportions without their rigs', () => {
  const bomber = hullForm('bomber',CLASSES.bomber.length);
  const royal = hullForm('flagship',CLASSES.flagship.length);
  const boarder = hullForm('boarder',CLASSES.boarder.length);
  expect(bomber.beam).toBeGreaterThan(boarder.beam);
  expect(bomber.keels).toHaveLength(2);
  expect(royal.beam/CLASSES.flagship.length).toBeLessThan(boarder.beam/CLASSES.boarder.length*.7);
  expect(boarder.half(.15)).toBeGreaterThan(boarder.beam*.8);
  expect(boarder.half(.85)).toBeCloseTo(boarder.half(.15));
});
