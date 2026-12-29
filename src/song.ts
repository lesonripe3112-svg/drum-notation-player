// Core data model shared by the player, the 3D view and (later) the importers.

export type DrumId =
  | 'kick'
  | 'snare'
  | 'crossStick'
  | 'hihat'
  | 'hihatOpen'
  | 'hihatPedal'
  | 'tom1'
  | 'tom2'
  | 'floorTom'
  | 'crash'
  | 'ride'
  | 'rideBell';

/** Which limb plays a hit. L/R are sticks, LF/RF are feet. */
export type Limb = 'L' | 'R' | 'LF' | 'RF';

export interface Hit {
  /** Position in beats from the start of the song (quarter note = 1 beat). */
  beat: number;
  drum: DrumId;
  limb: Limb;
  /** 0..1; below GHOST is a ghost note. */
  velocity: number;
}

/** Hits softer than this are ghost notes. */
export const GHOST = 0.55;

/** Grooves and chops play as written; a fill comes after three bars of a normal groove (see arrange.ts). */
export type SongKind = 'groove' | 'fill' | 'chop';

export interface Song {
  /** Set for songs saved on this device (imported ones). */
  id?: string;
  title: string;
  /** Songs without one are grooves. */
  kind?: SongKind;
  bpm: number;
  beatsPerBar: number;
  bars: number;
  hits: Hit[];
  /** Bars (from 0) that were hard to read in a photo and should be checked. */
  check?: number[];
}

export const DRUM_LABELS: Record<DrumId, string> = {
  kick: 'Bass drum',
  snare: 'Snare',
  crossStick: 'Cross stick',
  hihat: 'Hi-hat',
  hihatOpen: 'Open hi-hat',
  hihatPedal: 'Hi-hat pedal',
  tom1: 'High tom',
  tom2: 'Mid tom',
  floorTom: 'Floor tom',
  crash: 'Crash',
  ride: 'Ride',
  rideBell: 'Ride bell',
};

export function songLengthBeats(song: Song): number {
  return song.bars * song.beatsPerBar;
}

/**
 * Compact step-grid notation used for the built-in grooves.
 * Each line is one drum for one bar. Characters:
 *   R / L  = right / left stick (accent)
 *   r / l  = right / left stick (soft / ghost)
 *   K      = right foot (bass drum)
 *   H      = left foot (hi-hat pedal)
 *   . or - = rest
 * Spaces and | are ignored, so "R.R. R.R." is fine.
 */
export type BarGrid = Partial<Record<DrumId, string>>;

export function buildSong(
  title: string,
  bpm: number,
  bars: BarGrid[],
  beatsPerBar = 4,
): Song {
  const hits: Hit[] = [];
  bars.forEach((bar, barIndex) => {
    for (const [drum, raw] of Object.entries(bar) as [DrumId, string][]) {
      const steps = raw.replace(/[\s|]/g, '');
      const stepLen = beatsPerBar / steps.length;
      [...steps].forEach((ch, i) => {
        const limb = charToLimb(ch);
        if (!limb) return;
        const soft = ch === 'r' || ch === 'l';
        hits.push({
          beat: barIndex * beatsPerBar + i * stepLen,
          drum,
          limb,
          velocity: soft ? 0.45 : 0.9,
        });
      });
    }
  });
  hits.sort((a, b) => a.beat - b.beat);
  return { title, bpm, beatsPerBar, bars: bars.length, hits };
}

function charToLimb(ch: string): Limb | null {
  switch (ch) {
    case 'R':
    case 'r':
      return 'R';
    case 'L':
    case 'l':
      return 'L';
    case 'K':
      return 'RF';
    case 'H':
      return 'LF';
    default:
      return null;
  }
}
