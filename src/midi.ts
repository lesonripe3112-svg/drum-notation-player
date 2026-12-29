// Standard MIDI File (.mid) import for drum parts, using the General MIDI drum map.

import { suggestStickings } from './sticking';
import type { DrumId, Hit, Song } from './song';

/** General MIDI percussion key map (channel 10) to the drums on our kit. */
export const GM_DRUMS: Record<number, DrumId> = {
  35: 'kick', 36: 'kick',
  37: 'crossStick',
  38: 'snare', 39: 'snare', 40: 'snare', // snare, clap, electric snare
  41: 'floorTom', 43: 'floorTom',
  45: 'tom2', 47: 'tom2',
  48: 'tom1', 50: 'tom1',
  42: 'hihat', 44: 'hihatPedal', 46: 'hihatOpen',
  49: 'crash', 52: 'crash', 55: 'crash', 57: 'crash', // crash 1/2, china, splash
  51: 'ride', 53: 'rideBell', 59: 'ride', // ride 1, bell, ride 2
  54: 'hihat', // tambourine: played like a hat
  56: 'ride', // cowbell: usually mounted near the ride
};

/** Positions are snapped to this grid (in beats): covers 32nds and 16th-note triplets. */
const GRID = 1 / 24;

export interface MidiImportResult {
  song: Song;
  /** Notes we could not map to a drum on the kit. */
  skipped: number;
  /** True when the file changes tempo part way through (we keep the first tempo). */
  tempoChanges: boolean;
  /** True when notes came from channels other than 10 (no drum channel found). */
  usedAllChannels: boolean;
}

interface NoteOn {
  tick: number;
  channel: number;
  key: number;
  velocity: number;
}

class Reader {
  pos = 0;
  constructor(private view: DataView) {}
  get length() {
    return this.view.byteLength;
  }
  u8() {
    return this.view.getUint8(this.pos++);
  }
  u16() {
    const v = this.view.getUint16(this.pos);
    this.pos += 2;
    return v;
  }
  u32() {
    const v = this.view.getUint32(this.pos);
    this.pos += 4;
    return v;
  }
  str(n: number) {
    let s = '';
    for (let i = 0; i < n; i++) s += String.fromCharCode(this.u8());
    return s;
  }
  /** Text is usually UTF-8, but older files use Latin-1. */
  text(n: number) {
    const bytes = new Uint8Array(this.view.buffer, this.view.byteOffset + this.pos, n);
    try {
      const s = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      this.pos += n;
      return s;
    } catch {
      return this.str(n);
    }
  }
  vlq() {
    let v = 0;
    for (let i = 0; i < 4; i++) {
      const b = this.u8();
      v = (v << 7) | (b & 0x7f);
      if (!(b & 0x80)) return v;
    }
    return v;
  }
}

export function parseMidi(buffer: ArrayBuffer, fileName = 'Imported song'): MidiImportResult {
  const r = new Reader(new DataView(buffer));
  if (r.length < 14 || r.str(4) !== 'MThd') throw new Error('This is not a MIDI file (.mid).');
  const headerLen = r.u32();
  r.u16(); // format 0/1/2: all handled the same way (tracks merged)
  const trackCount = r.u16();
  const division = r.u16();
  r.pos = 8 + headerLen;
  if (division & 0x8000) throw new Error('This MIDI file uses SMPTE timing, which is not supported.');
  const ppq = division;

  const notes: NoteOn[] = [];
  const tempos: { tick: number; mpq: number }[] = [];
  let timeSig: { num: number; den: number } | null = null;
  let trackName = '';

  for (let t = 0; t < trackCount && r.pos + 8 <= r.length; t++) {
    const id = r.str(4);
    const len = r.u32();
    const end = Math.min(r.length, r.pos + len);
    if (id !== 'MTrk') {
      r.pos = end;
      continue;
    }
    let tick = 0;
    let status = 0;
    try {
      while (r.pos < end) {
        tick += r.vlq();
        let b = r.u8();
        if (b === 0xff) {
          const type = r.u8();
          const n = r.vlq();
          const start = r.pos;
          if (type === 0x51 && n >= 3) {
            tempos.push({ tick, mpq: (r.u8() << 16) | (r.u8() << 8) | r.u8() });
          } else if (type === 0x58 && n >= 2 && !timeSig) {
            timeSig = { num: r.u8(), den: 2 ** r.u8() };
          } else if (type === 0x03 && !trackName && n > 0) {
            trackName = r.text(n).trim();
          } else if (type === 0x2f) {
            r.pos = start + n;
            break;
          }
          r.pos = start + n;
          continue;
        }
        if (b === 0xf0 || b === 0xf7) {
          r.pos += r.vlq();
          continue;
        }
        if (b & 0x80) {
          status = b;
          b = r.u8();
        } else if (!status) {
          throw new Error('bad running status');
        }
        const kind = status & 0xf0;
        const channel = status & 0x0f;
        if (kind === 0xc0 || kind === 0xd0) continue; // one data byte, already read
        const d2 = r.u8();
        if (kind === 0x90 && d2 > 0) notes.push({ tick, channel, key: b, velocity: d2 });
      }
    } catch {
      // A truncated or slightly broken track: keep what we read so far.
    }
    r.pos = end;
  }

  let drumNotes = notes.filter((n) => n.channel === 9);
  const usedAllChannels = drumNotes.length === 0 && notes.length > 0;
  if (usedAllChannels) drumNotes = notes; // a drum-only file written on another channel
  if (drumNotes.length === 0) throw new Error('No drum notes were found in this file.');

  tempos.sort((a, b) => a.tick - b.tick);
  const firstTempo = tempos.find((x) => x.tick <= drumNotes[0].tick) ?? tempos[0];
  const bpm = firstTempo ? 60_000_000 / firstTempo.mpq : 120;
  const tempoChanges = new Set(tempos.map((x) => Math.round(60_000_000 / x.mpq))).size > 1;

  // beatsPerBar counted in quarter notes, as the player uses quarter-note beats
  const sig = timeSig ?? { num: 4, den: 4 };
  const beatsPerBar = Math.max(1, (sig.num * 4) / sig.den);

  const hits: Hit[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (const n of drumNotes) {
    const drum = GM_DRUMS[n.key];
    if (!drum) {
      skipped++;
      continue;
    }
    const beat = Math.round(n.tick / ppq / GRID) * GRID;
    const key = `${beat.toFixed(4)}:${drum}`;
    if (seen.has(key)) continue; // doubled notes (e.g. flams snapped together)
    seen.add(key);
    hits.push({ beat, drum, limb: 'R', velocity: Math.max(0.15, n.velocity / 127) });
  }
  if (hits.length === 0) throw new Error('None of the notes in this file match drums on the kit.');
  hits.sort((a, b) => a.beat - b.beat);

  // Start the song at the bar containing the first hit, so long count-in silences are dropped.
  const firstBar = Math.floor(hits[0].beat / beatsPerBar + 1e-9);
  const offset = firstBar * beatsPerBar;
  for (const h of hits) h.beat = round(h.beat - offset);
  const last = hits[hits.length - 1].beat;
  const bars = Math.max(1, Math.floor(last / beatsPerBar + 1e-9) + 1);

  const title = trackName && !/^(track|drums?|untitled)\s*\d*$/i.test(trackName) ? trackName : fileTitle(fileName);
  const song: Song = { title, bpm: Math.round(bpm), beatsPerBar, bars, hits };
  suggestStickings(song);
  return { song, skipped, tempoChanges, usedAllChannels };
}

function round(x: number) {
  return Math.round(x * 1e6) / 1e6;
}

function fileTitle(name: string) {
  return name.replace(/\.(mid|midi|kar)$/i, '').replace(/[_]+/g, ' ').trim() || 'Imported song';
}
