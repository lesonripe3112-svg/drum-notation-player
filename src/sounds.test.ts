import { expect, it } from 'vitest';
import levels from './samples/levels.json';
import { LAYERS, MIX, pickLayer, soundFor, sourceOf, type RecordingId, type SoundId } from './sounds';

const files = import.meta.glob('./samples/*.mp3');
const sounds = Object.keys(MIX) as SoundId[];
/** How loud the hit comes out, in dB. */
const heard = (s: SoundId, v: number, last?: number) => {
  const { layer, gain } = pickLayer(s, v, last);
  return levels[sourceOf(s).file][layer] + 20 * Math.log10(gain);
};

it.each(Object.keys(levels) as RecordingId[])('has recordings of %s at every strength', (s) => {
  expect(levels[s]).toHaveLength(LAYERS);
  for (let i = 1; i <= LAYERS; i++) expect(files).toHaveProperty([`./samples/${s}-${i}.mp3`]);
});

it('gets louder with every step in velocity', () => {
  for (const s of sounds) for (let v = 0.1; v < 1; v += 0.05) expect(heard(s, v + 0.05)).toBeGreaterThan(heard(s, v));
});

it('plays ghost notes from the softest recordings, far below a normal snare hit', () => {
  expect(pickLayer('snare', 0.45).layer).toBe(0);
  expect(heard('snare', 0.9) - heard('snare', 0.45)).toBeGreaterThan(12);
});

it('never repeats a recording, and keeps the loudness when it changes', () => {
  for (const v of [0.2, 0.45, 0.6, 0.8, 0.9, 1]) {
    let last: number | undefined;
    for (let i = 0; i < 6; i++) {
      const { layer } = pickLayer('snare', v, last);
      expect(layer).not.toBe(last);
      expect(Math.abs(layer - pickLayer('snare', v).layer)).toBeLessThanOrEqual(1);
      expect(heard('snare', v, last)).toBeCloseTo(heard('snare', v), 6);
      last = layer;
    }
  }
});

it('gives the two crashes their own sound', () => {
  expect(soundFor('crash', 'crash')).toBe('crash');
  expect(soundFor('crash', 'crash2')).toBe('crash2');
  expect(soundFor('rideBell', 'ride')).toBe('rideBell');
});

it('has a recording for every sound', () => {
  for (const s of sounds) expect(levels[sourceOf(s).file]).toBeDefined();
});
