// What the player plays for each kind of beat. Grooves and chops play as written.
// Every bar of a fill comes after three bars of a normal groove, so it ends a
// phrase of four bars the way it does in a song. The phrase starts on a crash.

import { buildSong, type Hit, type Song, type SongKind } from './song';

export const KINDS: SongKind[] = ['groove', 'fill', 'chop'];
export const KIND_LABELS: Record<SongKind, string> = { groove: 'Groove', fill: 'Fill', chop: 'Chop' };

/** Bars of normal groove before each bar of a fill. */
export const GROOVE_BARS = 3;

export const kindOf = (song: Song): SongKind => song.kind ?? 'groove';

/** The groove for the fills, one bar of 4/4. */
const FILL_GROOVE = buildSong('', 0, [
  {
    hihat: 'RRRR ..R. R.R. R.R.',
    snare: '.... L... .... L...',
    kick: 'K..K ..K. ..K. ....',
    hihatPedal: '.... H... .... H...',
  },
]).hits;

/** One bar of the groove before a fill. Other bar lengths get a plain beat: 8ths on the hi-hat, bass drum and snare taking turns. */
export function normalGroove(beatsPerBar: number): Hit[] {
  if (beatsPerBar === 4) return FILL_GROOVE.map((h) => ({ ...h }));
  const hits: Hit[] = [];
  for (let beat = 0; beat < beatsPerBar - 0.01; beat += 0.5) {
    hits.push({ beat, drum: 'hihat', limb: 'R', velocity: 0.9 });
    const waltz = beatsPerBar === 3;
    if (waltz ? beat === 2 : beat % 2 === 1) hits.push({ beat, drum: 'snare', limb: 'L', velocity: 0.9 });
    if (waltz ? beat === 0 : beat % 2 === 0) hits.push({ beat, drum: 'kick', limb: 'RF', velocity: 0.9 });
  }
  return hits;
}

/** The same bar at the start of a phrase: the right hand plays a crash with the bass drum instead of the first hi-hat. */
export function openingGroove(beatsPerBar: number): Hit[] {
  return normalGroove(beatsPerBar).map((h) => (h.beat === 0 && h.drum === 'hihat' ? { ...h, drum: 'crash', velocity: 1 } : h));
}

/** The song as it is played. Only fills are changed; other songs are returned as they are. */
export function arrange(song: Song): Song {
  if (kindOf(song) !== 'fill') return song;
  const { title, bpm, beatsPerBar, kind } = song;
  const block = 1 + GROOVE_BARS;
  const hits: Hit[] = [];
  for (const h of song.hits) {
    const bar = Math.floor(h.beat / beatsPerBar + 1e-6);
    hits.push({ ...h, beat: h.beat + (bar + 1) * GROOVE_BARS * beatsPerBar });
  }
  const opening = openingGroove(beatsPerBar), groove = normalGroove(beatsPerBar);
  for (let bar = 0; bar < song.bars * block; bar++) {
    const played = bar % block === 0 ? opening : groove;
    if (bar % block < GROOVE_BARS) hits.push(...played.map((h) => ({ ...h, beat: h.beat + bar * beatsPerBar })));
  }
  hits.sort((a, b) => a.beat - b.beat);
  return { title, bpm, beatsPerBar, kind, bars: song.bars * block, hits };
}

/** Where the played beat is in the written song, or null during the groove bars before a fill. */
export function writtenBeat(song: Song, beat: number): number | null {
  if (kindOf(song) !== 'fill') return beat;
  const block = 1 + GROOVE_BARS;
  const len = song.beatsPerBar;
  const total = song.bars * block * len;
  const local = ((beat % total) + total) % total;
  const bar = Math.floor(local / len);
  return bar % block < GROOVE_BARS ? null : local - Math.ceil(bar / block) * GROOVE_BARS * len;
}
