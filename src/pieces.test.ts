import { expect, it } from 'vitest';
import { assignPieces } from './pieces';
import type { DrumId, Hit, Limb } from './song';

const hit = (drum: DrumId, limb: Limb, beat: number): Hit => ({ beat, drum, limb, velocity: 0.8 });

it('uses the right crash after playing on the right side, and the left one otherwise', () => {
  const hits = [hit('hihat', 'R', 0), hit('crash', 'R', 1), hit('floorTom', 'R', 2), hit('snare', 'L', 2), hit('crash', 'R', 3), hit('crash', 'L', 3), hit('hihat', 'R', 4), hit('crash', 'R', 5)];
  const pieces = assignPieces(hits);
  expect(hits.map((h) => pieces.get(h))).toEqual(['hihat', 'crash', 'floorTom', 'snare', 'crash2', 'crash', 'hihat', 'crash']);
});

it('stays on the left crash when the hi-hat comes right after', () => {
  const hits = [hit('floorTom', 'R', 0), hit('crash', 'R', 0.5), hit('hihat', 'R', 0.75)];
  expect(assignPieces(hits).get(hits[1])).toBe('crash');
});
