// Turns the written-out reading of a page (note values per bar) into a song.
// The reader copies note values as printed; the timing is worked out here, so a
// bar whose note values do not add up can be flagged for checking.

import { suggestStickings } from './sticking';
import type { DrumId, Hit, Song } from './song';

export const DRUM_CODES: Record<string, DrumId> = {
  bd: 'kick', sn: 'snare', xs: 'crossStick', hh: 'hihat', ho: 'hihatOpen', hp: 'hihatPedal',
  t1: 'tom1', t2: 'tom2', ft: 'floorTom', cr: 'crash', rd: 'ride', rb: 'rideBell',
};

const VALUES: Record<string, number> = { w: 4, h: 2, q: 1, e: 0.5, s: 0.25, t: 0.125 };

export interface ReadBar {
  /** Which picture row (1-based) the bar was read from. */
  row: number;
  /** Notes with stems up / down, e.g. "e:hh+bd e:hh e:hh+sn e:hh". */
  up?: string;
  down?: string;
  /** Repeats the previous 1 or 2 bars (the % sign). */
  same?: number;
  /** Whole-bar rests: number of bars. */
  rest?: number;
  repeatStart?: boolean;
  /** Total times the section is played, on the bar with the closing repeat sign. */
  repeatEnd?: number;
  /** Passes this first/second ending bar is played on. */
  ending?: number[];
  pickup?: boolean;
  unsure?: boolean;
}

export interface VoiceResult {
  hits: { at: number; drum: DrumId; velocity: number }[];
  length: number;
  /** False when some part could not be understood. */
  ok: boolean;
}

export function parseVoice(text: string): VoiceResult {
  const hits: VoiceResult['hits'] = [];
  let at = 0;
  let ok = true;
  for (const token of text.trim().split(/\s+/).filter(Boolean)) {
    const m = /^([whqest])(\.{0,2})(3?):(.+)$/.exec(token);
    if (!m) { ok = false; continue; }
    if (m[4] !== '-') {
      for (const part of m[4].split('+')) {
        const n = /^(>?)(\(?)([a-z][a-z0-9])\)?$/.exec(part);
        const drum = n && DRUM_CODES[n[3]];
        if (!n || !drum) { ok = false; continue; }
        hits.push({ at: round(at), drum, velocity: n[2] ? 0.4 : n[1] ? 1 : 0.8 });
      }
    }
    at += VALUES[m[1]] * [1, 1.5, 1.75][m[2].length] * (m[3] ? 2 / 3 : 1);
  }
  return { hits, length: round(at), ok };
}

/** Order in which printed bars are played once repeats and endings are followed. */
export function playOrder(bars: Pick<ReadBar, 'repeatStart' | 'repeatEnd' | 'ending'>[]): number[] {
  const out: number[] = [];
  let start = 0, pass = 1, afterEnding = false;
  for (let i = 0; i < bars.length && out.length < 1000; ) {
    const b = bars[i];
    const inEnding = !!b.ending?.length;
    if ((b.repeatStart && i !== start) || (afterEnding && !inEnding)) {
      start = i;
      pass = 1;
    }
    if (inEnding && !b.ending!.includes(pass)) { i++; continue; }
    out.push(i);
    afterEnding = inEnding;
    if (b.repeatEnd) {
      if (pass < Math.min(8, Math.max(2, b.repeatEnd))) {
        pass++;
        i = start;
        afterEnding = false;
        continue;
      }
      if (!inEnding) {
        start = i + 1;
        pass = 1;
      }
    }
    i++;
  }
  return out;
}

export interface BuiltSong {
  song: Song;
  /** For each bar of the song, the picture row it came from. */
  rows: number[];
}

export function songFromBars(read: ReadBar[], info: { title: string; bpm: number; beatsPerBar: number }): BuiltSong {
  const { beatsPerBar } = info;
  interface Bar extends ReadBar { hits: VoiceResult['hits']; check: boolean }
  const bars: Bar[] = [];
  for (const b of read) {
    if (b.rest) {
      const n = Math.min(64, Math.max(1, Math.round(b.rest)));
      // Repeat marks belong to the first and last bar of a long rest
      for (let k = 0; k < n; k++) {
        bars.push({
          ...b, hits: [], check: !!b.unsure,
          repeatStart: k === 0 && b.repeatStart, repeatEnd: k === n - 1 ? b.repeatEnd : undefined,
        });
      }
      continue;
    }
    if (b.same) {
      const src = bars[bars.length - Math.round(b.same)];
      bars.push({ ...b, hits: src ? src.hits : [], check: !!b.unsure || !src || src.check });
      continue;
    }
    const voices = [b.up, b.down].filter((v): v is string => !!v?.trim()).map(parseVoice);
    let check = !!b.unsure || voices.length === 0;
    const hits: VoiceResult['hits'] = [];
    // A pickup bar is shorter: its notes sit at the end of the bar.
    const longest = Math.max(0, ...voices.map((v) => v.length));
    const shift = b.pickup && longest < beatsPerBar ? beatsPerBar - longest : 0;
    for (const v of voices) {
      if (!v.ok || Math.abs(v.length + shift - beatsPerBar) > 0.01) check = true;
      for (const h of v.hits) {
        const at = round(h.at + shift);
        if (at >= beatsPerBar - 0.001) continue;
        if (!hits.some((x) => x.drum === h.drum && Math.abs(x.at - at) < 0.001)) hits.push({ ...h, at });
      }
    }
    bars.push({ ...b, hits, check });
  }

  const order = playOrder(bars);
  const hits: Hit[] = [];
  const check: number[] = [];
  order.forEach((src, i) => {
    for (const h of bars[src].hits) hits.push({ beat: round(i * beatsPerBar + h.at), drum: h.drum, limb: 'R', velocity: h.velocity });
    if (bars[src].check) check.push(i);
  });
  hits.sort((a, b) => a.beat - b.beat);
  const song: Song = { ...info, bars: Math.max(1, order.length), hits, check };
  suggestStickings(song);
  return { song, rows: order.map((i) => bars[i].row) };
}

function round(x: number) {
  return Math.round(x * 1e6) / 1e6;
}
