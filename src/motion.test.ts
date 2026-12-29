import { describe, expect, it } from 'vitest';
import { beaterPose, Spring, strokePose, type Stroke } from './motion';

const base: Stroke = { gap: 0.5, since: 0, from: 0.9, to: 0.9, bounce: 0.8, distance: 0 };
const at = (since: number, o: Partial<Stroke> = {}) => strokePose({ ...base, ...o, since });
const gaps = [0.05, 0.1, 0.16, 0.25, 0.4, 0.8, 3];

describe('strokePose', () => {
  it('lands exactly on both hits at any speed', () => {
    for (const gap of gaps) for (const distance of [0, 0.7]) {
      const a = at(0, { gap, distance }), b = at(gap, { gap, distance });
      for (const p of [a, b]) {
        expect(p.angle).toBeCloseTo(0, 6);
        expect(p.lift).toBeCloseTo(0, 6);
      }
      expect([a.hand, a.tip]).toEqual([0, 0]);
      expect(b.hand).toBeCloseTo(1, 6);
      expect(b.tip).toBeCloseTo(1, 6);
    }
  });
  it('never dips into the drum or jumps', () => {
    for (const gap of gaps) for (const to of [0.3, 1]) for (const distance of [0, 0.7]) {
      let prev = at(0, { gap, to, distance }).angle;
      for (let i = 1; i <= 1000; i++) {
        const { angle } = at((gap * i) / 1000, { gap, to, distance });
        expect(angle).toBeGreaterThan(-1e-9);
        expect(Math.abs(angle - prev) / (gap / 1000)).toBeLessThan(40); // radians per second
        prev = angle;
      }
    }
  });
  it('swings loud notes higher than soft ones, and fast notes lower', () => {
    const peak = (o: Partial<Stroke>) => Math.max(...Array.from({ length: 200 }, (_, i) => at(((o.gap ?? 0.5) * i) / 200, o).angle));
    expect(peak({ to: 1 })).toBeGreaterThan(2 * peak({ to: 0.4 }));
    expect(peak({ gap: 0.5 })).toBeGreaterThan(2 * peak({ gap: 0.12 }));
  });
  it('keeps moving between slow notes', () => {
    for (const gap of [0.6, 1, 2]) for (let t = 0.05; t < gap - 0.15; t += 0.05) {
      const pose = (x: number) => at(x, { gap });
      const a = pose(t), b = pose(t + 0.05), c = pose(t + 0.1);
      const moved = (p: typeof a, q: typeof a) => Math.hypot((p.angle - q.angle) * 0.29, p.lift - q.lift, p.out - q.out, p.back - q.back);
      expect(moved(a, b) + moved(b, c)).toBeGreaterThan(0.001);
    }
  });
  it('makes no two strokes the same', () => {
    expect(at(0.3, { seed: 1 }).angle).not.toBeCloseTo(at(0.3, { seed: 2 }).angle, 3);
  });
  it('is fastest at the moment it lands', () => {
    const speed = (t: number) => at(t).angle - at(t + 0.001).angle;
    expect(speed(0.498)).toBeGreaterThan(speed(0.45));
    expect(speed(0.45)).toBeGreaterThan(speed(0.4));
  });
});

it('the beater touches the head on each hit and swings past its rest', () => {
  expect(beaterPose(0, 0.5)).toBeCloseTo(0, 6);
  expect(beaterPose(0.5, 0.5)).toBeCloseTo(0, 6);
  expect(Math.max(...Array.from({ length: 100 }, (_, i) => beaterPose(i / 100, 2)))).toBeGreaterThan(1.05);
});

it('a struck spring swings both ways and comes to rest, whatever the frame rate', () => {
  for (const fps of [20, 60, 120]) {
    const s = new Spring(1.5, 0.1);
    s.kick(1);
    let min = 0, max = 0;
    for (let i = 0; i < fps * 15; i++) {
      s.step(1 / fps);
      min = Math.min(min, s.x);
      max = Math.max(max, s.x);
    }
    expect(max).toBeGreaterThan(0.05);
    expect(max).toBeLessThan(0.12);
    expect(min).toBeLessThan(-0.04);
    expect(s.x).toBe(0);
  }
});
