// Keeps the two sticks from passing through each other. When they cross, seen
// from above, one goes over and the other under, like a drummer's crossed hands.

export interface Vec {
  x: number;
  y: number;
  z: number;
}

export interface Rod {
  /** Where the hand holds the stick, and the direction to the tip (length 1). */
  grip: Vec;
  dir: Vec;
  /** 0 while touching a drum, when it must not be moved, up to 1 between hits. */
  free: number;
  /** How far the tip may still be lowered before it reaches a drum, in metres. */
  room: number;
}

/** Ends of the stick, measured from the hand. */
export const BUTT = -0.12;
export const TIP = 0.29;
/** Height to keep between the middles of crossing sticks (they are 18 mm thick). */
const GAP = 0.036;
/** Sticks this far apart seen from above start to make room; closer than NEAR they must have it. */
const FAR = 0.13;
const NEAR = 0.022;
const SAMPLES = 20;

/** How much higher `top` has to go to clear `bottom`, and how close they are seen from above. */
function shortfall(top: Rod, bottom: Rod) {
  let most = 0, plan = Infinity;
  for (let i = 0; i <= SAMPLES; i++) {
    const s = BUTT + ((TIP - BUTT) * i) / SAMPLES;
    const x = top.grip.x + top.dir.x * s, y = top.grip.y + top.dir.y * s, z = top.grip.z + top.dir.z * s;
    // Nearest place on the other stick, seen from above
    const { grip: g, dir: d } = bottom;
    const flat = d.x * d.x + d.z * d.z || 1e-9;
    const t = Math.min(TIP, Math.max(BUTT, ((x - g.x) * d.x + (z - g.z) * d.z) / flat));
    const apart = Math.hypot(x - g.x - d.x * t, z - g.z - d.z * t);
    plan = Math.min(plan, apart);
    if (apart >= FAR) continue;
    const near = Math.min(1, (FAR - apart) / (FAR - NEAR));
    const need = near * near * (3 - 2 * near) * (GAP - (y - g.y - d.y * t));
    most = Math.max(most, need);
  }
  return { most, plan };
}

/**
 * Heights change, positions seen from above do not, so one move settles it. It
 * is shared, and a stick that is about to land keeps its place.
 */
function plan(top: Rod, bottom: Rod) {
  const { most, plan } = shortfall(top, bottom);
  const share = bottom.free / (top.free + bottom.free || 1);
  const down = Math.min(Math.max(0, bottom.room), most * share);
  const up = (most - down) * Math.min(1, top.free * 6);
  return { down, up, most, apart: plan };
}

export class Crossing {
  /** Which stick is on top while they cross: 1 right, -1 left, 0 when they are clear of each other. */
  private over = 0;

  /** Forget which stick is on top, after a jump to another place or song. */
  reset() {
    this.over = 0;
  }

  /**
   * Moves the sticks just enough to clear each other. `ahead(i)` gives where
   * they are heading, in small steps from now; it is used when they start to
   * cross, to choose the way round that works until they are clear again.
   */
  separate(left: Rod, right: Rod, ahead: (step: number) => [Rod, Rod] | null) {
    if (plan(right, left).apart >= FAR) {
      this.over = 0;
      return;
    }
    if (!this.over) {
      let rightTop = 0, leftTop = 0;
      const cost = (top: Rod, bottom: Rod) => {
        const p = plan(top, bottom);
        return p.most + 20 * (p.most - p.down - p.up);
      };
      for (let i = 0; i < 200; i++) {
        const next = i ? ahead(i) : ([left, right] as [Rod, Rod]);
        if (!next || plan(next[1], next[0]).apart >= FAR) break;
        rightTop = Math.max(rightTop, cost(next[1], next[0]));
        leftTop = Math.max(leftTop, cost(next[0], next[1]));
      }
      this.over = rightTop <= leftTop ? 1 : -1;
    }
    const [top, bottom] = this.over > 0 ? [right, left] : [left, right];
    const { down, up } = plan(top, bottom);
    bottom.grip.y -= down;
    top.grip.y += up;
  }
}
