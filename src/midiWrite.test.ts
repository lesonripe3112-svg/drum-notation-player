import { describe, expect, it } from 'vitest';
import { GROOVES } from './grooves';
import { parseMidi } from './midi';
import { midiFileName, writeMidi } from './midiWrite';
import type { DrumId, Song } from './song';
import { crc32, zipFile } from './zip';

const again = (song: Song) => parseMidi(writeMidi(song).buffer, 'file.mid').song;
const notes = (song: Song) => song.hits.map((h) => `${h.beat.toFixed(4)} ${h.drum}`).sort();
const song = (over: Partial<Song>): Song => ({
  title: 'Test', bpm: 100, beatsPerBar: 4, bars: 1, hits: [{ beat: 0, drum: 'kick', limb: 'RF', velocity: 0.9 }], ...over,
});

describe('writeMidi', () => {
  it.each(GROOVES.map((g) => [g.title, g] as const))('keeps "%s" when it is imported again', (_, groove) => {
    const back = again(groove);
    expect(notes(back)).toEqual(notes(groove));
    expect(back).toMatchObject({ title: groove.title, bpm: groove.bpm, bars: groove.bars, beatsPerBar: groove.beatsPerBar });
  });
  it('keeps every drum, triplets, 32nds and loudness', () => {
    const drums: DrumId[] = ['kick', 'snare', 'hihat', 'hihatOpen', 'hihatPedal', 'tom1', 'tom2', 'floorTom', 'crash', 'ride', 'crossStick', 'rideBell'];
    const at = [0, 1 / 24, 1 / 8, 1 / 3, 1 / 2, 2 / 3, 1, 1.375, 2, 2.5, 3, 3 + 23 / 24];
    const s = song({ hits: drums.map((drum, i) => ({ beat: at[i], drum, limb: 'R', velocity: 0.2 + i * 0.06 })) });
    const back = again(s);
    expect(notes(back)).toEqual(notes(s));
    back.hits.forEach((h, i) => expect(h.velocity).toBeCloseTo(s.hits[i].velocity, 1));
  });
  it.each([2, 3, 3.5, 5, 6, 1.5])('keeps bars of %s beats', (beatsPerBar) => {
    expect(again(song({ beatsPerBar })).beatsPerBar).toBe(beatsPerBar);
  });
  it('keeps titles with accents', () => {
    expect(again(song({ title: 'Nhịp trống số 1' })).title).toBe('Nhịp trống số 1');
  });
});

describe('midiFileName', () => {
  it('drops characters that file systems refuse', () => {
    expect(midiFileName('AC/DC: "Back" <live>')).toBe('AC DC Back live.mid');
    expect(midiFileName('Nhịp trống')).toBe('Nhịp trống.mid');
    expect(midiFileName('../..')).toBe('Drum song.mid');
  });
});

describe('zipFile', () => {
  it('has the standard checksum', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
  it('holds the file unchanged', () => {
    const data = writeMidi(GROOVES[0]);
    const zip = zipFile('a.mid', data);
    expect([...zip.slice(35, 35 + data.length)]).toEqual([...data]);
  });
});
