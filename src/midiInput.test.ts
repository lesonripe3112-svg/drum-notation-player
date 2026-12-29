import { describe, expect, it } from 'vitest';
import { readHit, soundForNote } from './midiInput';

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
