// Suggests which hand (or foot) plays each hit. It is a starting point: the
// player lets you tap any hand hit to flip it between L and R.

import type { DrumId, Hit, Song } from './song';

const CYMBALS = new Set<DrumId>(['hihat', 'hihatOpen', 'ride', 'rideBell', 'crash']);

/** Rough left-to-right order of the pieces as seen from the drum stool. */
const SIDE: Record<DrumId, number> = {
  hihat: 0, hihatOpen: 0, hihatPedal: 0, crash: 1, snare: 2, crossStick: 2, kick: 3, tom1: 3, tom2: 4, ride: 5, rideBell: 5, floorTom: 6,
};

/** Hits closer than this (in beats) count as played together. */
const TOGETHER = 1 / 48;
/** Single strokes closer than this alternate hands (16th notes at most tempos). */
const ALTERNATE_GAP = 0.5;

export function suggestStickings(song: Song): void {
  // Feet first: they are fixed.
  const hand: Hit[] = [];
  for (const h of song.hits) {
    if (h.drum === 'kick') h.limb = 'RF';
    else if (h.drum === 'hihatPedal') h.limb = 'LF';
    else hand.push(h);
  }
  hand.sort((a, b) => a.beat - b.beat);

  // Right hand keeps time on cymbals; fast single strokes alternate hands.
  let prevHand: 'L' | 'R' | null = null;
  let prevBeat = -Infinity;
  let prevWasCymbal = false;
  for (let i = 0; i < hand.length; ) {
    let j = i + 1;
    while (j < hand.length && hand[j].beat - hand[i].beat <= TOGETHER) j++;
    const group = hand.slice(i, j);
    const beat = group[0].beat;

    if (group.length >= 2) {
      // Two hands at once: cymbal goes to the right hand, otherwise the
      // piece further to the right does.
      group.sort((a, b) => score(b) - score(a));
      group.forEach((h, k) => (h.limb = k === 0 ? 'R' : 'L'));
      prevHand = 'L';
      prevWasCymbal = false;
    } else {
      const h = group[0];
      const gap = beat - prevBeat;
      const isCymbal = CYMBALS.has(h.drum);
      let limb: 'L' | 'R';
      if (h.drum === 'crossStick') limb = 'L'; // the left hand rests on the snare
      else if (isCymbal && (gap >= ALTERNATE_GAP - 1e-6 || prevWasCymbal)) limb = 'R';
      else if (prevHand && gap < ALTERNATE_GAP - 1e-6) limb = prevHand === 'R' ? 'L' : 'R';
      else limb = 'R';
      h.limb = limb;
      prevHand = limb;
      prevWasCymbal = isCymbal && limb === 'R';
    }
    prevBeat = beat;
    i = j;
  }
}

function score(h: Hit) {
  return (CYMBALS.has(h.drum) && h.drum !== 'crash' ? 100 : 0) + SIDE[h.drum];
}

/** Live hits this close (in seconds) are one movement of both hands. */
const LIVE_TOGETHER = 0.03;
/** Single strokes closer than this alternate hands. */
const LIVE_ALTERNATE = 0.32;
/** One hand keeps time on a cymbal, unless the notes are faster than this. */
const LIVE_ONE_HAND = 0.13;

/** Guesses the hand or foot of each hit while it is played, from the hits before it only. */
export class LiveHands {
  private last: { limb: 'L' | 'R'; time: number; cymbal: boolean } | null = null;

  next(drum: DrumId, time: number): Hit['limb'] {
    if (drum === 'kick') return 'RF';
    if (drum === 'hihatPedal') return 'LF';
    const cymbal = CYMBALS.has(drum);
    const gap = this.last ? time - this.last.time : Infinity;
    const other = this.last?.limb === 'R' ? 'L' : 'R';
    let limb: 'L' | 'R' = 'R';
    if (gap <= LIVE_TOGETHER) limb = other;
    else if (drum === 'crossStick') limb = 'L';
    else if (cymbal && this.last?.cymbal && gap >= LIVE_ONE_HAND) limb = 'R';
    else if (gap < LIVE_ALTERNATE) limb = other;
    this.last = { limb, time, cymbal };
    return limb;
  }
}
