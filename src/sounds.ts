// The recorded sounds of the kit, and which recording to use for a hit.
// Every sound was recorded at five strengths, from a very soft hit to a hard
// one. A soft hit has another tone, not just less volume, so ghost notes use
// their own recordings.

import type { PieceId } from './pieces';
import levels from './samples/levels.json';
import { GHOST, type DrumId } from './song';

export type SoundId = DrumId | 'crash2';

interface Mix {
  /** Loudness of a normal hit (velocity 0.9) in dB, over its first 50 ms. */
  level: number;
  /** How quickly softer hits get quieter: dB per tenfold drop in velocity. */
  range: number;
  /** Place from left (-1) to right (1), as the drummer hears it. */
  pan: number;
}

export const MIX: Record<SoundId, Mix> = {
  kick: { level: -15, range: 34, pan: 0 },
  snare: { level: -17, range: 45, pan: -0.08 },
  crossStick: { level: -22, range: 36, pan: -0.1 },
  tom1: { level: -17, range: 38, pan: -0.2 },
  tom2: { level: -16.5, range: 38, pan: 0.15 },
  floorTom: { level: -16, range: 38, pan: 0.32 },
  hihat: { level: -27, range: 34, pan: -0.35 },
  hihatOpen: { level: -24.5, range: 34, pan: -0.35 },
  hihatPedal: { level: -30, range: 34, pan: -0.35 },
  crash: { level: -21, range: 36, pan: -0.38 },
  crash2: { level: -21, range: 36, pan: 0.32 },
  ride: { level: -32, range: 32, pan: 0.42 },
  rideBell: { level: -27, range: 32, pan: 0.42 },
};

/** A set of recordings, named by its file in samples/, without the number of the layer. */
export type RecordingId = keyof typeof levels;
/** What to play for a sound. A rate above 1 plays it higher, like a smaller drum. */
interface Source {
  file: RecordingId;
  rate: number;
}
/** Sounds that do not simply play their own recording. Both rack toms come from one drum. */
const TUNED: Partial<Record<SoundId, Source>> = {
  tom1: { file: 'tom', rate: 1.22 },
  tom2: { file: 'tom', rate: 1 },
  floorTom: { file: 'floorTom', rate: 0.88 },
};
export const sourceOf = (sound: SoundId): Source => TUNED[sound] ?? { file: sound as RecordingId, rate: 1 };

export const LAYERS = 5;
/** Velocities where the next stronger recording takes over. */
const STEPS = [GHOST, 0.65, 0.8, 0.95];

/** There are two crash cymbals, and each has its own sound. */
export const soundFor = (drum: DrumId, piece: PieceId): SoundId => (drum === 'crash' && piece === 'crash2' ? 'crash2' : drum);

/**
 * The recording (0 = softest) and volume for a hit. The same recording twice in
 * a row sounds like a machine, so a repeated note takes turns with the
 * recording next to it, at the same loudness.
 */
export function pickLayer(sound: SoundId, velocity: number, last?: number): { layer: number; gain: number } {
  const v = Math.max(0.05, Math.min(1, velocity));
  const at = STEPS.filter((s) => v > s).length;
  let layer = at;
  if (last === at) {
    const below = at > 0 ? v - STEPS[at - 1] : Infinity;
    const above = at < STEPS.length ? STEPS[at] - v : Infinity;
    layer = below < above ? at - 1 : at + 1;
  }
  const { level, range } = MIX[sound];
  const db = level + range * Math.log10(v / 0.9) - levels[sourceOf(sound).file][layer];
  return { layer, gain: 10 ** (db / 20) };
}
