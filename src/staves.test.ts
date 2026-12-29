import { expect, it } from 'vitest';
import { findStaves, findTilt, rowBoxes, thinInk } from './staves';

/** A grey page with staves, a shadow across it and a slight tilt. */
function page(tops: number[], tiltDeg: number) {
  const w = 1000, h = 900, space = 9;
  const data = new Uint8Array(w * h);
  const t = Math.tan((tiltDeg * Math.PI) / 180);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = 230 - Math.round((x / w) * 110);
  for (const top of tops) for (let k = 0; k < 5; k++) for (let x = 60; x < 940; x++) {
    data[Math.round(top + k * space + t * (x - w / 2)) * w + x] = 50;
  }
  return { data, w, h };
}

it('finds every row on an unevenly lit page', () => {
  const g = page([100, 300, 500, 700], 0);
  const staves = findStaves(thinInk(g), g.w, g.h);
  expect(staves).toHaveLength(4);
  staves.forEach((s, i) => expect(Math.abs(s.top - (100 + i * 200))).toBeLessThan(3));
  const boxes = rowBoxes(staves, g.w, g.h);
  expect(boxes[0].y).toBeLessThan(60);
  expect(boxes[0].y + boxes[0].h).toBeGreaterThan(170);
});

it('measures the tilt', () => {
  const g = page([200, 400, 600], 3);
  expect(findTilt(thinInk(g), g.w, g.h)).toBeCloseTo(3, 0);
});

it('finds nothing on a blank page', () => {
  const g = page([], 0);
  expect(findStaves(thinInk(g), g.w, g.h)).toEqual([]);
});
