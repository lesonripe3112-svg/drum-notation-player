import { describe, expect, it } from 'vitest';
import { readHit, soundForNote } from './midiInput';
import { LiveHands } from './sticking';

describe('live MIDI', () => {
  it('reads hits on any channel and ignores everything else', () => {
    expect(readHit([0x99, 38, 127])).toEqual({ note: 38, velocity: 1 });
    expect(readHit([0x90, 36, 64])?.note).toBe(36);
    expect(readHit([0x99, 38, 0])).toBeNull(); // letting go
    expect(readHit([0x89, 38, 64])).toBeNull();
    expect(readHit([0xb9, 4, 90])).toBeNull(); // hi-hat pedal position
    expect(readHit([0xfe])).toBeNull();
  });

  it('knows the pads of an electronic kit, and own choices win', () => {
    expect([36, 38, 22, 26, 58, 57].map((n) => soundForNote(n, {}))).toEqual(['kick', 'snare', 'hihat', 'hihatOpen', 'floorTom', 'crash2']);
    expect(soundForNote(60, {})).toBeUndefined();
    expect(soundForNote(60, { 60: 'ride' })).toBe('ride');
    expect(soundForNote(38, { 38: 'crossStick' })).toBe('crossStick');
  });
});

describe('hands for live hits', () => {
  it('keeps the right hand on the hi-hat and plays the backbeat with the left', () => {
    const h = new LiveHands();
    expect(h.next('hihat', 0)).toBe('R');
    expect(h.next('kick', 0.001)).toBe('RF');
    expect(h.next('hihat', 0.25)).toBe('R');
    expect(h.next('hihat', 0.5)).toBe('R');
    expect(h.next('snare', 0.505)).toBe('L');
    expect(h.next('hihat', 0.75)).toBe('R');
  });
  it('alternates hands in a roll', () => {
    const h = new LiveHands();
    expect([0, 0.1, 0.2, 0.3].map((t) => h.next('snare', t))).toEqual(['R', 'L', 'R', 'L']);
  });
});
