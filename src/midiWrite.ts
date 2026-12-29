// Writes a song as a Standard MIDI File, using the General MIDI drum map, so it
// opens in other music software and can be imported here again. MIDI has no
// place for sticking, so which hand plays each note is not in the file.

import { songLengthBeats, type DrumId, type Song } from './song';

/** The General MIDI percussion key for each drum. `midi.ts` maps them back. */
const KEYS: Record<DrumId, number> = {
  kick: 36, snare: 38, crossStick: 37, floorTom: 43, tom2: 47, tom1: 48,
  hihat: 42, hihatPedal: 44, hihatOpen: 46, crash: 49, ride: 51, rideBell: 53,
};
/** Ticks per quarter note: 32nds and triplets both land on whole ticks. */
const PPQ = 480;
const NOTE_TICKS = PPQ / 8;
const NOTE_ON = 0x99; // channel 10, the drum channel
const NOTE_OFF = 0x89;

export function writeMidi(song: Song): Uint8Array<ArrayBuffer> {
  const end = Math.round(songLengthBeats(song) * PPQ);

  // For each drum: tick -> velocity. A doubled note is written once.
  const drums = new Map<number, Map<number, number>>();
  for (const h of song.hits) {
    const key = KEYS[h.drum];
    if (!drums.has(key)) drums.set(key, new Map());
    const velocity = Math.max(1, Math.min(127, Math.round(h.velocity * 127)));
    drums.get(key)!.set(Math.round(h.beat * PPQ), velocity);
  }

  const events: { tick: number; bytes: number[] }[] = [];
  for (const [key, notes] of drums) {
    const ticks = [...notes.keys()].sort((a, b) => a - b);
    ticks.forEach((tick, i) => {
      const off = Math.min(tick + NOTE_TICKS, ticks[i + 1] ?? Infinity);
      events.push({ tick, bytes: [NOTE_ON, key, notes.get(tick)!] }, { tick: off, bytes: [NOTE_OFF, key, 0] });
    });
  }
  // At the same moment, notes end before new ones start
  events.sort((a, b) => a.tick - b.tick || a.bytes[0] - b.bytes[0]);

  const mpq = Math.round(60_000_000 / song.bpm);
  const track = [
    ...meta(0x03, [...new TextEncoder().encode(song.title)]),
    ...meta(0x51, [mpq >> 16, (mpq >> 8) & 0xff, mpq & 0xff]),
    ...meta(0x58, timeSignature(song.beatsPerBar)),
  ];
  let now = 0;
  for (const e of events) {
    track.push(...vlq(e.tick - now), ...e.bytes);
    now = e.tick;
  }
  track.push(...vlq(Math.max(0, end - now)), 0xff, 0x2f, 0);

  return new Uint8Array([
    ...ascii('MThd'), ...u32(6), 0, 0, 0, 1, PPQ >> 8, PPQ & 0xff,
    ...ascii('MTrk'), ...u32(track.length), ...track,
  ]);
}

/** A file name made from the title, without characters that Windows or phones refuse. */
export function midiFileName(title: string): string {
  const name = title.replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').replace(/\s+/g, ' ').replace(/^[\s.]+/, '');
  return `${[...name].slice(0, 60).join('').replace(/[\s.]+$/, '') || 'Drum song'}.mid`;
}

/** Beats are quarter notes, so 3.5 of them is 7/8. */
function timeSignature(beatsPerBar: number): number[] {
  let power = 2; // 2 ** 2 = quarter notes
  while (power < 5 && !Number.isInteger((beatsPerBar * 2 ** power) / 4)) power++;
  return [Math.round((beatsPerBar * 2 ** power) / 4), power, 24, 8];
}

function meta(type: number, data: number[]) {
  // The time 0 in front: these all sit at the start of the track
  return [0, 0xff, type, ...vlq(data.length), ...data];
}
function vlq(n: number) {
  const out = [n & 0x7f];
  while ((n >>= 7)) out.unshift((n & 0x7f) | 0x80);
  return out;
}
const u32 = (n: number) => [n >>> 24, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
