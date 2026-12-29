// The pieces of the 3D kit, and which one each written note is played on.

import type { DrumId, Hit } from './song';
import type { SoundId } from './sounds';

export type PieceId = 'kick' | 'snare' | 'hihat' | 'tom1' | 'tom2' | 'floorTom' | 'crash' | 'crash2' | 'ride';

const PIECE_FOR_DRUM: Record<DrumId, PieceId> = {
  kick: 'kick',
  snare: 'snare',
  crossStick: 'snare',
  hihat: 'hihat',
  hihatOpen: 'hihat',
  hihatPedal: 'hihat',
  tom1: 'tom1',
  tom2: 'tom2',
  floorTom: 'floorTom',
  crash: 'crash',
  ride: 'ride',
  rideBell: 'ride',
};

/** The piece of a sound that already says which crash it is. */
export const pieceFor = (sound: SoundId): PieceId => (sound === 'crash2' ? 'crash2' : PIECE_FOR_DRUM[sound]);

/**
 * Which piece each hit lands on. There are two crash cymbals: a hand that is
 * already on the right side of the kit takes the right one, unless it has to
 * be on the hi-hat right after.
 */
export function assignPieces(hits: Hit[]): Map<Hit, PieceId> {
  const out = new Map<Hit, PieceId>();
  const last: Partial<Record<Hit['limb'], PieceId>> = {};
  hits.forEach((h, i) => {
    let piece = PIECE_FOR_DRUM[h.drum];
    const before = last[h.limb];
    if (piece === 'crash' && (before === 'floorTom' || before === 'tom2' || before === 'ride' || before === 'crash2')) {
      const next = hits.slice(i + 1).find((n) => n.limb === h.limb);
      const hatNext = next && PIECE_FOR_DRUM[next.drum] === 'hihat' && next.beat - h.beat <= 0.5;
      if (!hatNext) piece = 'crash2';
    }
    out.set(h, piece);
    last[h.limb] = piece;
  });
  return out;
}
