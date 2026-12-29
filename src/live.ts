// Moves the sticks and feet for hits played live. Nobody knows a live hit
// before it happens, so the stick darts to the drum, bounces and waits there.

import type { Crossing } from './apart';
import type { Kit } from './kit';
import { handPose, landingSpot, type LimbHit, type Stick } from './limbs';
import { beaterPose } from './motion';
import { pieceFor } from './pieces';
import type { DrumId, Limb } from './song';
import type { SoundId } from './sounds';
import { LiveHands } from './sticking';

/** Seconds a stick takes to reach the drum. */
const DART = 0.04;
/** The next hit is not known, so it is put far away. */
const LATER = 60;
/** After this many seconds without a hit, the stick hovers. */
const WAIT = 1.2;

export const drumOf = (sound: SoundId): DrumId => (sound === 'crash2' ? 'crash' : sound);

export class LivePlay {
  /** True from the first live hit until the song plays again. Then the sticks follow the hits. */
  active = false;
  private hands = new LiveHands();
  private last: Partial<Record<Limb, { hit: LimbHit; time: number; waiting: boolean }>> = {};
  private count = 0;
  private hatOpen = false;
  private hat = 0;

  constructor(private kit: Kit, private sticks: Record<'L' | 'R', Stick>) {}

  stop() {
    this.active = false;
    this.last = {};
    this.hatOpen = false;
    this.hat = 0;
  }

  /** Which hand or foot plays a hit now. MIDI does not say, so it is a guess. */
  limbFor(sound: SoundId, now: number): Limb {
    return this.hands.next(drumOf(sound), now);
  }

  strike(sound: SoundId, limb: Limb, velocity: number, now: number) {
    this.active = true;
    const drum = drumOf(sound), piece = pieceFor(sound);
    if (piece === 'hihat') this.hatOpen = drum === 'hihatOpen';
    const pos = landingSpot(this.kit, drum, piece, limb, this.count++);
    this.last[limb] = { hit: { beat: 0, drum, piece, pos, flat: drum === 'crossStick', velocity }, time: now, waiting: false };
    if (limb === 'L' || limb === 'R') this.sticks[limb].ease(DART);
  }

  animate(now: number, dt: number, crossing: Crossing) {
    for (const hand of ['L', 'R'] as const) {
      const stick = this.sticks[hand], last = this.last[hand];
      const sway = Math.sin(now * 1.6 + (hand === 'L' ? 0 : 0.7));
      const since = last ? now - last.time - DART : 0;
      if (!last) stick.hover({ pos: stick.restPoint }, sway);
      else if (since > WAIT) {
        if (!last.waiting) stick.ease(0.4);
        last.waiting = true;
        stick.hover(last.hit, sway);
      } else {
        const t = Math.max(0, since);
        const pose = handPose({ prev: { hit: last.hit, beat: 0 }, next: { hit: last.hit, beat: LATER } }, t, 60);
        stick.play(last.hit, last.hit, pose, now, this.kit.pieces[last.hit.piece].tilt.rise);
      }
    }
    crossing.separate(this.sticks.L.settle(dt), this.sticks.R.settle(dt), () => null);
    this.sticks.L.show();
    this.sticks.R.show();
    const foot = this.last.RF;
    this.kit.setKick(foot ? beaterPose(Math.min(now - foot.time, LATER / 2), LATER) : 1);
    this.hat += ((this.hatOpen ? 1 : 0) - this.hat) * (1 - Math.exp(-dt * 45));
    this.kit.setHat(this.hat);
  }
}
