import { expect, it } from 'vitest';
import { Crossing, type Rod } from './apart';

/** Sticks crossed like an X seen from above, with the hands at the given heights. */
const crossed = (leftY: number, rightY: number, o: { left?: Partial<Rod>; right?: Partial<Rod> } = {}): [Rod, Rod] => {
  const k = Math.SQRT1_2;
  const rod = (x: number, y: number, dx: number): Rod => ({ grip: { x, y, z: 0 }, dir: { x: dx, y: 0, z: -k }, free: 1, room: 0.2 });
  return [{ ...rod(-0.08, leftY, k), ...o.left }, { ...rod(0.08, rightY, -k), ...o.right }];
};
const stay = (pair: [Rod, Rod]) => (step: number) => (step < 5 ? pair : null);

it('makes room between crossing sticks', () => {
  const [l, r] = crossed(1, 1.005);
  new Crossing().separate(l, r, stay(crossed(1, 1.005)));
  expect(Math.abs(r.grip.y - l.grip.y)).toBeGreaterThan(0.03);
});

it('leaves sticks alone when they are far apart', () => {
  const [l, r] = crossed(1, 1);
  l.grip.x = -1;
  new Crossing().separate(l, r, () => null);
  expect([l.grip.y, r.grip.y]).toEqual([1, 1]);
});

it('does not move a stick that is landing', () => {
  const landing = { free: 0, room: 0 };
  const [l, r] = crossed(1, 1, { left: landing });
  new Crossing().separate(l, r, stay(crossed(1, 1, { left: landing })));
  expect(l.grip.y).toBe(1);
  expect(r.grip.y).toBeGreaterThan(1.03);
});
