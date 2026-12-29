// The parts of the kit that a foot moves, for hits played live. There are no
// sticks then: nobody knows which hand plays a live hit.

import type { Kit } from './kit';
import { beaterPose } from './motion';
import type { SoundId } from './sounds';

/** The next hit is not known, so it is put far away. */
const LATER = 60;

export class LiveFeet {
  private kicked = -Infinity;
  private hatOpen = false;
  private hat = 0;

  constructor(private kit: Kit) {}

  /** `now` is in seconds. */
  strike(sound: SoundId, now: number) {
    if (sound === 'kick') this.kicked = now;
    else if (sound === 'hihatOpen') this.hatOpen = true;
    else if (sound === 'hihat' || sound === 'hihatPedal') this.hatOpen = false;
  }

  animate(now: number, dt: number) {
    const since = now - this.kicked;
    this.kit.setKick(since < LATER / 2 ? beaterPose(since, LATER) : 1);
    this.hat += ((this.hatOpen ? 1 : 0) - this.hat) * (1 - Math.exp(-dt * 45));
    this.kit.setHat(this.hat);
  }
}
