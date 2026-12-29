import * as THREE from 'three';
import { TIP, type Rod } from './apart';
import type { Kit } from './kit';
import { scatter, strokePose, type StrokePose } from './motion';
import { assignPieces, type PieceId } from './pieces';
import type { DrumId, Hit, Limb, Song } from './song';

export const HAND_COLORS = { L: 0x3b82f6, R: 0xf97316 } as const;

/** A place to strike. */
export interface Spot {
  pos: THREE.Vector3;
  /** The stick lands lying down, across the drum (cross stick). */
  flat?: boolean;
}

export interface LimbHit extends Spot {
  beat: number;
  drum: DrumId;
  piece: PieceId;
  /** Where the stick lands: each hand has its own spot, never exactly the same twice. */
  pos: THREE.Vector3;
  velocity: number;
}

/** Per-limb hit lists for one loop of the song, used to animate strokes. */
export class LimbTimeline {
  private lists: Record<Limb, LimbHit[]> = { L: [], R: [], LF: [], RF: [] };
  private hats: LimbHit[] = [];
  readonly length: number;
  /** Which piece of the kit each hit lands on. */
  readonly pieces: Map<Hit, PieceId>;

  constructor(song: Song, kit: Kit) {
    this.length = song.bars * song.beatsPerBar;
    this.pieces = assignPieces(song.hits);
    song.hits.forEach((h) => {
      const i = this.lists[h.limb].length; // counted per limb, so the feet never change where a stick lands
      const piece = this.pieces.get(h)!;
      const flat = h.drum === 'crossStick';
      const pos = landingSpot(kit, h.drum, piece, h.limb, i);
      const hit = { beat: h.beat, drum: h.drum, piece, pos, flat, velocity: h.velocity };
      this.lists[h.limb].push(hit);
      if (piece === 'hihat') this.hats.push(hit);
    });
  }

  has(limb: Limb) {
    return this.lists[limb].length > 0;
  }

  /**
   * Stroke state for a limb at an absolute beat position.
   * Returns the previous and next hit (with absolute beats) around `beat`.
   */
  around(limb: Limb, beat: number) {
    return this.between(this.lists[limb], beat);
  }

  /**
   * How far the hi-hat is open, 0..1. The foot opens it just before an open
   * note and has it shut again exactly on the next closed or pedal note.
   */
  hatOpen(beat: number, bpm: number): number {
    const a = this.between(this.hats, beat);
    if (!a) return 0;
    const sec = 60 / bpm;
    const wasOpen = a.prev.hit.drum === 'hihatOpen', opens = a.next.hit.drum === 'hihatOpen';
    if (wasOpen === opens) return wasOpen ? 1 : 0;
    const move = Math.min(0.09, (a.next.beat - a.prev.beat) * sec * 0.5);
    const x = Math.min(1, Math.max(0, 1 - ((a.next.beat - beat) * sec) / move));
    return opens ? x * x * (3 - 2 * x) : 1 - x * x;
  }

  private between(list: LimbHit[], beat: number) {
    const n = list.length;
    if (n === 0) return null;
    const L = this.length;
    const k = Math.floor(beat / L);
    const local = beat - k * L;
    let i = 0;
    while (i < n && list[i].beat <= local) i++;
    const prev = i > 0 ? { hit: list[i - 1], beat: k * L + list[i - 1].beat } : { hit: list[n - 1], beat: (k - 1) * L + list[n - 1].beat };
    const next = i < n ? { hit: list[i], beat: k * L + list[i].beat } : { hit: list[0], beat: (k + 1) * L + list[0].beat };
    return { prev, next };
  }
}

/** Where a hit lands. `i` is any counter; it moves the spot a little, like a person's hits. */
export function landingSpot(kit: Kit, drum: DrumId, piece: PieceId, limb: Limb, i: number): THREE.Vector3 {
  const pos = (kit.spots[drum] ?? kit.pieces[piece].hitPoint).clone();
  if (limb === 'L' || limb === 'R') {
    // Offsets follow the tilted surface, so the tip still touches it
    const side = (limb === 'L' ? -1 : 1) * (drum === 'crossStick' ? 0 : CYMBALS.has(piece) ? 0.02 : 0.035);
    pos.add(new THREE.Vector3(side + scatter(i) * 0.01, 0, scatter(i + 0.5) * 0.01).applyEuler(kit.pieces[piece].baseRotation));
  }
  return pos;
}

const CYMBALS = new Set<PieceId>(['hihat', 'crash', 'crash2', 'ride']);
/** How well a stick bounces off each surface. */
const BOUNCE: Record<PieceId, number> = { snare: 1, tom1: 0.85, tom2: 0.8, floorTom: 0.65, hihat: 0.55, ride: 0.75, crash: 0.5, crash2: 0.5, kick: 0.5 };

/** Time-keeping on the hi-hat and ride is lighter than playing the drums. */
const EFFORT: Partial<Record<PieceId, number>> = { hihat: 0.86, ride: 0.86 };

function makeLabel(text: string, color: number): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#' + color.toString(16).padStart(6, '0');
  g.beginPath();
  g.arc(64, 64, 58, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#fff';
  g.font = 'bold 80px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 64, 70);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.renderOrder = 10;
  return s;
}

/** Where the hand is, and where the stick points, when the tip touches a spot. */
interface Landing {
  grip: THREE.Vector3;
  /** Direction seen from above, and slope up from the hand to the tip, in radians. */
  yaw: number;
  slope: number;
}

const UP = new THREE.Vector3(0, 1, 0);

/** A drumstick that turns around the point where the hand holds it. */
export class Stick {
  readonly object = new THREE.Group();
  readonly label: THREE.Sprite;
  private grip = new THREE.Vector3();
  private dir = new THREE.Vector3(0, 0, -1);
  private rod: Rod = { grip: this.grip, dir: this.dir, free: 1, room: 0 };
  private fromGrip = new THREE.Vector3();
  private fromDir = new THREE.Vector3();
  private blend = 0;
  private blendTime = 0.12;
  static readonly LENGTH = 0.41;
  /** From the hand to the tip: sticks are held about a third of the way up. */
  static readonly REACH = TIP;
  static readonly TIP_RADIUS = 0.007;

  constructor(readonly hand: 'L' | 'R', readonly restPoint: THREE.Vector3) {
    const color = HAND_COLORS[hand];
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.5, emissive: color, emissiveIntensity: 0.15 });
    // Outline of a real stick: rounded butt, straight shaft, long taper to the neck. Local +y points to the tip.
    const L = Stick.LENGTH;
    const outline = [[0, 0], [0.003, 0.0003], [0.0055, 0.0015], [0.0075, 0.004], [0.0086, 0.008], [0.009, 0.014], [0.009, L * 0.72], [0.0075, L * 0.86], [0.004, L - 0.018], [0.0035, L - 0.012]];
    const body = new THREE.Mesh(new THREE.LatheGeometry(outline.map(([r, y]) => new THREE.Vector2(r, y)), 28), mat);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(Stick.TIP_RADIUS, 24, 16), new THREE.MeshStandardMaterial({ color: 0xfff7e6, roughness: 0.6 }));
    tip.scale.y = 1.5;
    tip.position.y = L - 0.006;
    this.object.add(body, tip);
    this.label = makeLabel(hand, color);
    this.label.scale.setScalar(0.035);
  }

  /** `raise` and `swing` move the hand around the same landing spot, in radians. */
  private landing({ pos: target, flat }: Spot, raise: number, swing: number): Landing {
    if (flat) {
      raise *= 0.2;
      swing *= 0.3;
    }
    // The forearm points from the elbow to the drum, and the stick follows it
    const elbow = this.hand === 'L' ? -0.44 : 0.32;
    const yaw = Math.atan2(target.x - elbow, 0.62 - target.z) + swing;
    // Down onto low drums, slightly up to high cymbals
    const slope = (flat ? 0 : -Math.min(0.18, Math.max(-0.1, (1.05 - target.y) * 0.5))) - raise;
    const grip = target.clone().addScaledVector(direction(yaw, slope), -Stick.REACH);
    grip.y += Stick.TIP_RADIUS;
    return { grip, yaw, slope };
  }

  /**
   * Move between two landing spots. `sink` moves the landing with a swinging
   * cymbal. The arm also drifts slowly with the music, through the hits, so a
   * run of notes is one flowing movement instead of a row of equal ones.
   */
  play(from: Spot, to: Spot, pose: StrokePose, beat: number, sink = 0, rod = this.rod) {
    const { grip, dir } = rod;
    const side = this.hand === 'L' ? -1 : 1;
    const phase = this.hand === 'L' ? 1.9 : 0;
    const raise = 0.07 + 0.05 * Math.sin(beat * 1.37 + phase) + 0.03 * Math.sin(beat * 1.13 + phase);
    const swing = 0.08 * Math.sin(beat * 1.37 + phase + 1) + 0.05 * Math.sin(beat * 0.71 + phase);
    const a = this.landing(from, raise, swing), b = this.landing(to, raise, swing);
    const { x, y, z } = a.grip.lerp(b.grip, pose.hand);
    grip.x = x + side * pose.out;
    grip.y = y + pose.lift + sink * pose.contact;
    grip.z = z + pose.back;
    const yaw = a.yaw + (b.yaw - a.yaw) * pose.tip + side * pose.turn;
    const slope = a.slope + (b.slope - a.slope) * pose.tip;
    const d = direction(yaw, slope + pose.angle);
    dir.x = d.x;
    dir.y = d.y;
    dir.z = d.z;
    rod.free = pose.free;
    rod.room = (pose.lift + TIP * Math.sin(Math.min(1.5, pose.angle))) * 0.9;
  }

  /** Relaxed, just above a drum. `sway` is a slow breathing motion, -1..1. */
  hover(over: Spot, sway: number, beat = 0) {
    this.play(over, over, { angle: 0.35 + sway * 0.07, lift: 0.05 + sway * 0.012, out: 0.015 * sway, back: 0, turn: 0.04 * sway, hand: 1, tip: 1, contact: 0, free: 1 }, beat);
  }

  /** Where the stick is heading, without moving it. */
  ahead(a: NonNullable<ReturnType<LimbTimeline['around']>>, beat: number, bpm: number): Rod {
    const rod: Rod = { grip: { x: 0, y: 0, z: 0 }, dir: { x: 0, y: 0, z: 0 }, free: 1, room: 0 };
    this.play(a.prev.hit, a.next.hit, handPose(a, beat, bpm), beat, 0, rod);
    return rod;
  }

  /** Glide from where the stick is now, instead of jumping, after play or stop. */
  ease(seconds = 0.12) {
    this.blendTime = seconds;
    this.fromGrip.copy(this.grip);
    this.fromDir.copy(this.dir);
    this.blend = 1;
  }

  /** Take the pose set by play() or hover(), easing into it if asked. The result may be moved to avoid the other stick. */
  settle(dt: number): Rod {
    if (this.blend > 0) {
      this.blend = Math.max(0, this.blend - dt / this.blendTime);
      const k = this.blend * this.blend;
      this.grip.lerp(this.fromGrip, k);
      this.dir.lerp(this.fromDir, k).normalize();
    }
    return this.rod;
  }

  /** Move the 3D stick to its final pose. */
  show() {
    const { grip, dir } = this;
    this.object.position.copy(grip).addScaledVector(dir, Stick.REACH - Stick.LENGTH);
    this.object.quaternion.setFromUnitVectors(UP, dir);
    this.label.position.copy(grip).addScaledVector(UP, 0.035);
  }

  tipPosition() {
    return this.grip.clone().addScaledVector(this.dir, Stick.REACH);
  }
}

function direction(yaw: number, slope: number) {
  return new THREE.Vector3(Math.sin(yaw) * Math.cos(slope), Math.sin(slope), -Math.cos(yaw) * Math.cos(slope));
}

/** Pose of a hand `beat` beats into the song, between two of its hits. */
export function handPose(a: { prev: { hit: LimbHit; beat: number }; next: { hit: LimbHit; beat: number } }, beat: number, bpm: number) {
  const sec = 60 / bpm;
  return strokePose({
    gap: (a.next.beat - a.prev.beat) * sec,
    since: (beat - a.prev.beat) * sec,
    from: a.prev.hit.velocity,
    to: a.next.hit.velocity * accent(a.next.beat) * (EFFORT[a.next.hit.piece] ?? 1),
    seed: a.next.beat, // counts on through repeats, so no two times round look the same
    bounce: BOUNCE[a.prev.hit.piece],
    distance: a.prev.hit.pos.distanceTo(a.next.hit.pos),
  });
}

/** Players lean into the beat: notes on it get a bigger swing than those between. */
function accent(beat: number) {
  const on = (n: number) => Math.abs(beat * n - Math.round(beat * n)) < 0.02;
  return on(1) ? 1 : on(2) ? 0.84 : 0.74;
}
