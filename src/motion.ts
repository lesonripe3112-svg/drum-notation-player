// How a drumstick moves between two hits, as a function of time only, so the
// animation always lands exactly on the beat and can be paused or slowed down.
//
// The stick turns around the point where the hand holds it. After a hit it
// bounces off the drum, the arm lifts it in a loose loop while carrying it to
// the next drum, then the arm drops first and the tip whips down after it,
// fastest at the moment it lands. It never stands still between two hits.

export interface Stroke {
  /** Seconds between the two hits, and since the first one. */
  gap: number;
  since: number;
  /** Loudness 0..1 of the hit before and the hit to come. */
  from: number;
  to: number;
  /** Bounciness 0..1 of the surface that was hit. */
  bounce: number;
  /** Distance the hand has to travel, in metres. */
  distance: number;
  /** Any number; strokes with different seeds differ a little, like a person's. */
  seed?: number;
}

export interface StrokePose {
  /** Angle of the stick above its landing position, in radians. */
  angle: number;
  /** Height of the hand above its landing position, in metres. */
  lift: number;
  /** Loop of the hand away from the body's middle, and back towards the player, in metres. */
  out: number;
  back: number;
  /** Extra sideways turn of the stick, outwards, in radians. */
  turn: number;
  /** Progress 0..1 of the hand, and of the stick tip trailing it, towards the next drum. */
  hand: number;
  tip: number;
  /** 1 at the moment of a hit, falling quickly to 0 away from it. */
  contact: number;
  /** 0 at a hit, rising to 1 when there is time to move out of the way. */
  free: number;
}

/** Repeatable pseudo-random number in -1..1. */
export function scatter(i: number) {
  const x = Math.sin(i * 127.1 + 11.7) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
/** Smoothest way to go from rest to rest (what people's arms do). */
const glide = (x: number) => {
  const t = clamp(x);
  return t * t * t * (10 - 15 * t + 6 * t * t);
};

export function strokePose(s: Stroke): StrokePose {
  const gap = Math.max(0.02, s.gap);
  const t = clamp(s.since, 0, gap);
  const seed = s.seed ?? 0;
  const vary = (k: number, amount: number) => 1 + amount * scatter(seed * 7.3 + k);
  const down = Math.min(0.19 * vary(1, 0.12), gap * 0.5);
  const top = gap - down;
  const u = clamp((t - top) / down);
  const p = t / gap;

  // Loud notes come from high up; there is no time to go high between fast ones.
  const room = clamp(gap / 0.36) ** 0.8;
  const power = 0.3 + 0.7 * s.to * s.to;
  const reach = clamp(gap / 0.25);
  const peak = Math.min(1.3, Math.max(1.35 * power * room * vary(2, 0.14), Math.min(0.75, 0.2 + s.distance) * reach * (s.distance > 0.1 ? 1 : 0)));
  const arm = 0.17 * power * room * vary(3, 0.22) + s.distance * 0.14 * reach;

  // Fast notes: one continuous bounce, up and down under gravity and finger pressure.
  const arc = 4 * p * (1 - p);
  const fastAngle = peak * arc;
  const fastLift = arm * (arc + 0.7 * Math.sin(2 * Math.PI * p));

  // Slow notes: bounce, float up without stopping, then whip down.
  const rebound = Math.min(peak * 0.7, s.bounce * (0.15 + 0.5 * s.from) * vary(4, 0.2));
  const begin = Math.min(0.05, top * 0.3) + Math.max(0, top - 0.9);
  const ready = glide((t - begin) / (top - begin));
  const held = rebound * (1 - Math.exp(-t / 0.045)) * (1 + 0.35 * Math.exp(-t / 0.14) * Math.sin(t * 17));
  const slowAngle = (held + (peak - rebound) * ready) * (1 - u ** 3);
  const slowLift =
    (arm * 0.35 * (1 - Math.exp(-t / 0.1)) + arm * 0.65 * ready) * (1 - glide(u / 0.85)) - 0.1 * arm * Math.sin(Math.PI * clamp((u - 0.55) / 0.45)) ** 2;
  const slow = glide((gap - 0.16) / 0.24);

  // The hand draws a loop: out and back on the way up, in on the way down.
  const middle = Math.sin(Math.PI * p) ** 2;
  const loop = middle * (1 + 0.7 * Math.cos(Math.PI * p)) * room;
  // With time to spare, the hand floats slowly. This must not follow the beat:
  // the kick is usually on it, and would seem to move the sticks.
  const float = Math.sin(t * 2.3 + seed) * middle * clamp((gap - 0.45) / 0.5);

  // Travel: use the time there is, settled just before landing. The tip trails the hand.
  const first = Math.min(0.03, gap * 0.1);
  const last = gap - down * 0.3;
  const need = Math.min(last - first, Math.max(0.26 + 0.4 * s.distance, Math.min(0.75, gap * 0.65)));
  const start = first + (last - first - need) * 0.5;
  const lag = need * 0.2;
  return {
    angle: Math.max(0, fastAngle + (slowAngle - fastAngle) * slow - 0.09 * float),
    lift: fastLift + (slowLift - fastLift) * slow - 0.018 * float,
    out: (0.05 * power * vary(5, 0.5) + s.distance * 0.05) * loop,
    back: (0.055 * power * vary(6, 0.4) + s.distance * 0.12) * loop,
    turn: 0.3 * power * vary(7, 0.5) * room * middle * Math.sin(2 * Math.PI * p),
    hand: glide((t - start) / (need - lag)),
    tip: glide((t - start - lag) / (need - lag)),
    contact: Math.max(Math.exp(-t / 0.03), u ** 8),
    free: glide(Math.min(t, gap - t) / 0.1),
  };
}

/**
 * Bass drum beater on its spring: 0 = touching the head, 1 = at rest. It is
 * thrown forward by the foot, bounces off and swings past its resting place.
 */
export function beaterPose(since: number, gap: number): number {
  const t = clamp(since, 0, gap);
  const down = Math.min(0.1, gap * 0.45);
  const u = clamp((t - (gap - down)) / down);
  return (1 - Math.exp(-t / 0.075) * Math.cos(t * 20)) * (1 - u ** 2.3);
}

/** A damped spring, used for cymbals and drums that swing after a hit. */
export class Spring {
  x = 0;
  v = 0;
  constructor(private hz: number, private damping: number, private limit = Infinity) {}

  set(hz: number, damping: number) {
    this.hz = hz;
    this.damping = damping;
  }
  kick(v: number) {
    this.v += v;
  }
  step(dt: number) {
    if (this.x === 0 && this.v === 0) return;
    const w = 2 * Math.PI * this.hz;
    const n = Math.max(1, Math.ceil(dt * w * 4));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += (-w * w * this.x - 2 * this.damping * w * this.v) * h;
      this.x += this.v * h;
    }
    if (Math.abs(this.x) > this.limit) {
      this.x = Math.sign(this.x) * this.limit;
      this.v *= -0.3;
    }
    if (Math.abs(this.x) < 1e-5 && Math.abs(this.v) < 1e-4) this.x = this.v = 0;
  }
}
