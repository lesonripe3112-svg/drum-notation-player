import { describe, expect, it } from 'vitest';
import { arrange, KINDS, kindOf, normalGroove, openingGroove, writtenBeat } from './arrange';
import { GROOVES } from './grooves';
import type { Song } from './song';

const lick = (over: Partial<Song> = {}): Song => ({
  title: 'Lick', bpm: 100, beatsPerBar: 4, bars: 1, kind: 'fill',
  hits: [{ beat: 0, drum: 'tom1', limb: 'R', velocity: 0.9 }, { beat: 3.5, drum: 'floorTom', limb: 'L', velocity: 0.9 }], ...over,
});
const inBar = (s: Song, bar: number) =>
  s.hits.filter((h) => Math.floor(h.beat / s.beatsPerBar) === bar).map((h) => ({ ...h, beat: h.beat - bar * s.beatsPerBar }));

describe('arrange', () => {
  it.each(['groove', 'chop', undefined] as const)('plays a %s as written', (kind) => {
    const s = lick({ kind });
    expect(arrange(s)).toBe(s);
  });
  it('plays 3 bars of groove, then the fill in the last bar', () => {
    const s = lick();
    const out = arrange(s);
    expect(out.bars).toBe(4);
    expect(inBar(out, 0)).toEqual(openingGroove(4));
    for (const bar of [1, 2]) expect(inBar(out, bar)).toEqual(normalGroove(4));
    expect(inBar(out, 3)).toEqual(s.hits);
  });
  it('puts 3 groove bars before every bar of a longer fill', () => {
    const out = arrange(lick({ bars: 2, hits: [...lick().hits, { beat: 4, drum: 'crash', limb: 'R', velocity: 1 }] }));
    expect(out.bars).toBe(8);
    expect(inBar(out, 3)).toEqual(lick().hits);
    expect(inBar(out, 4)).toEqual(openingGroove(4));
    expect(inBar(out, 7)).toEqual([{ beat: 0, drum: 'crash', limb: 'R', velocity: 1 }]);
  });
  it.each([3, 4, 5])('starts the phrase on a crash and bass drum in bars of %s beats', (beatsPerBar) => {
    const first = openingGroove(beatsPerBar).filter((h) => h.beat === 0).map((h) => h.drum).sort();
    expect(first).toEqual(['crash', 'kick']);
  });
  it.each([1.5, 2, 3, 3.5, 5, 6])('keeps the groove inside bars of %s beats', (beatsPerBar) => {
    const hits = normalGroove(beatsPerBar);
    expect(hits.every((h) => h.beat < beatsPerBar)).toBe(true);
    for (const drum of ['kick', 'snare', 'hihat']) expect(hits.some((h) => h.drum === drum)).toBe(true);
  });
  it('finds the written beat only while the fill is playing', () => {
    const s = lick({ bars: 2 });
    expect(writtenBeat(s, 0)).toBeNull();
    expect(writtenBeat(s, 11.9)).toBeNull();
    expect(writtenBeat(s, 13.5)).toBe(1.5);
    expect(writtenBeat(s, 16)).toBeNull();
    expect(writtenBeat(s, 29)).toBe(5);
    expect(writtenBeat(s, 32 + 13)).toBe(1);
    expect(writtenBeat(lick({ kind: 'chop' }), 9)).toBe(9);
  });
});

describe('built-in beats', () => {
  it('plays the syncopation groove with the hands as given', () => {
    const key = { L: 'L', R: 'R', RF: 'K', LF: 'H' };
    const g = GROOVES.find((s) => s.title === 'Syncopation groove')!;
    expect(g.hits.map((h) => key[h.limb]).join('')).toBe('KLRKLRKLRKLRLKRL');
    expect(g.hits.map((h) => h.beat * 4)).toEqual([...Array(16).keys()]);
  });
  it('has some of each kind', () => {
    for (const kind of KINDS) expect(GROOVES.filter((g) => kindOf(g) === kind).length).toBeGreaterThan(1);
  });
  it.each(GROOVES.map((g) => [g.title, g] as const))('"%s" can be played with two hands and two feet', (_, g) => {
    const seen = new Set(g.hits.map((h) => `${h.limb} ${h.beat.toFixed(4)}`));
    expect(seen.size).toBe(g.hits.length);
    if (kindOf(g) !== 'groove') expect(g.bars).toBe(1);
  });
});
