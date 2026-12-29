import * as THREE from 'three';
import { Spring } from './motion';
import { black, boomStand, bronze, chrome, column, darkMetal, felt, headMaterial, Parts, pearl, red, tripod, v, wood } from './parts';
import type { PieceId } from './pieces';
import type { DrumId } from './song';

export interface Piece {
  id: PieceId;
  group: THREE.Group;
  /** Where a stick tip lands, in world space. */
  hitPoint: THREE.Vector3;
  /** Materials that light up when the piece is struck. */
  glow: THREE.MeshStandardMaterial[];
  flash: number;
  flashColor: THREE.Color;
  baseRotation: THREE.Euler;
  /** Swing of the whole piece on its stand after a hit. */
  tilt: Tilt;
  /** Drums only: the skin that is struck. */
  skin?: Skin;
}

export interface Kit {
  root: THREE.Group;
  pieces: Record<PieceId, Piece>;
  /** Notes that are not played on the usual spot of their piece, in world space. */
  spots: Partial<Record<DrumId, THREE.Vector3>>;
  /** Bass drum pedal: 0 = beater on the head, 1 = at rest, a little more when it swings back. */
  setKick(back: number): void;
  /** Hi-hat: 0 = closed, 1 = open. The foot plate moves with it. */
  setHat(open: number): void;
}

/**
 * Swing after a hit. Pieces are free to rock on their stand, and are pushed
 * down on the side where the stick lands.
 */
export class Tilt {
  readonly x: Spring;
  readonly z: Spring;
  private local: THREE.Vector3;
  private base: THREE.Quaternion;
  private turn = new THREE.Quaternion();
  private euler = new THREE.Euler();

  constructor(private group: THREE.Group, hit: THREE.Vector3, hz: number, damping: number, private strength: number) {
    this.x = new Spring(hz, damping, 0.3);
    this.z = new Spring(hz * 1.07, damping, 0.3); // slightly uneven, so it rolls instead of nodding
    this.local = hit.clone();
    this.base = group.quaternion.clone();
  }

  set(hz: number, damping: number, strength: number) {
    this.x.set(hz, damping);
    this.z.set(hz * 1.07, damping);
    this.strength = strength;
  }
  /** `side` is how far to the left or right of the usual spot the stick landed. */
  strike(velocity: number, side = 0) {
    const r = Math.hypot(this.local.x, this.local.z) || 1;
    this.x.kick((this.local.z / r) * velocity * this.strength);
    this.z.kick((-(this.local.x + side) / r) * velocity * this.strength);
  }
  update(dt: number) {
    this.x.step(dt);
    this.z.step(dt);
    this.group.quaternion.copy(this.base).multiply(this.turn.setFromEuler(this.euler.set(this.x.x, 0, this.z.x)));
  }
  /** How far the usual landing spot has moved up or down. */
  get rise() {
    return -this.local.z * this.x.x + this.local.x * this.z.x;
  }
}

/** A drum head that dips where it is struck and rings out. */
export class Skin {
  readonly mesh: THREE.Mesh;
  private spring = new Spring(14, 0.16, 0.012);
  private shape: Float32Array;
  /** How steep the dip is, sideways (x) and to the front (z), at each point. */
  private slope: Float32Array;
  private still = true;

  constructor(radius: number, mat: THREE.Material, hit: THREE.Vector3) {
    const geo = new THREE.RingGeometry(0, radius, 96, 8);
    geo.rotateX(-Math.PI / 2);
    const p = geo.attributes.position;
    // Deepest near the stick, held still at the rim
    const depth = (x: number, z: number) => {
      const edge = 1 - (x * x + z * z) / (radius * radius);
      const near = Math.hypot(x - hit.x, z - hit.z) / radius;
      return Math.max(0, edge) * Math.exp(-near * near * 2.5);
    };
    this.shape = Float32Array.from({ length: p.count }, (_, i) => depth(p.getX(i), p.getZ(i)));
    const e = radius * 0.01;
    this.slope = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      this.slope[i * 2] = (depth(x + e, z) - depth(x - e, z)) / (2 * e);
      this.slope[i * 2 + 1] = (depth(x, z + e) - depth(x, z - e)) / (2 * e);
    }
    this.mesh = new THREE.Mesh(geo, mat);
  }

  strike(velocity: number) {
    this.spring.kick(-velocity * 0.9);
  }
  update(dt: number) {
    this.spring.step(dt);
    const { x } = this.spring;
    if (x === 0 && this.still) return;
    this.still = x === 0;
    const { position, normal } = this.mesh.geometry.attributes;
    const p = position.array, n = normal.array;
    for (let i = 0; i < this.shape.length; i++) {
      p[i * 3 + 1] = x * this.shape[i];
      const nx = -x * this.slope[i * 2], nz = -x * this.slope[i * 2 + 1];
      const size = 1 / Math.sqrt(nx * nx + 1 + nz * nz);
      n[i * 3] = nx * size;
      n[i * 3 + 1] = size;
      n[i * 3 + 2] = nz * size;
    }
    position.needsUpdate = normal.needsUpdate = true;
  }
}

/** Swing of each piece: speed (Hz), damping and strength. Bigger cymbals swing slower and longer. */
const SWING: Record<PieceId, [number, number, number]> = {
  crash: [1.5, 0.09, 2.4],
  crash2: [1.4, 0.09, 2.2],
  ride: [1.25, 0.12, 0.9],
  hihat: [4, 0.35, 0.5],
  tom1: [5.5, 0.14, 0.45],
  tom2: [5, 0.14, 0.4],
  snare: [7, 0.25, 0.25],
  floorTom: [6, 0.25, 0.2],
  kick: [6, 0.3, 0.12],
};


interface DrumOptions {
  lugs: number;
  hoop?: 'chrome' | 'wood';
  /** One lug in the middle holding both rods (snare), instead of one at each end. */
  shallow?: boolean;
  badge?: number;
}

function makeDrum(radius: number, depth: number, hit: THREE.Vector3, o: DrumOptions) {
  const g = new THREE.Group();
  const p = new Parts();
  const head = headMaterial();
  const end = depth / 2;

  // Shell; the pearl pattern keeps the same size on every drum
  const shell = new THREE.CylinderGeometry(radius, radius, depth, 96, 1, true);
  const uv = shell.attributes.uv;
  const round = Math.max(1, Math.round((radius * 2 * Math.PI) / 0.3));
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * round, (uv.getY(i) * depth) / 0.3);
  p.add(shell, pearl);

  const skin = new Skin(radius * 0.985, head, hit);
  skin.mesh.position.y = end + 0.003;
  g.add(skin.mesh);
  p.add(new THREE.CylinderGeometry(radius * 0.985, radius * 0.985, 0.004, 96), head, v(0, -end, 0));

  for (const s of [1, -1]) {
    const y = (h: number) => s * (end + h);
    if (o.hoop === 'wood') {
      const w: [number, number][] = [[radius - 0.004, y(-0.022)], [radius + 0.013, y(-0.022)], [radius + 0.013, y(0.018)], [radius - 0.002, y(0.018)], [radius - 0.004, y(-0.022)]];
      p.spun(w, wood, undefined, 96);
    } else {
      // Pressed steel hoop: collar around the head, flared lip, and a flange for the rods
      const f: [number, number][] = [[radius + 0.004, y(-0.016)], [radius + 0.014, y(-0.014)], [radius + 0.014, y(-0.011)], [radius + 0.005, y(-0.009)], [radius + 0.004, y(0.007)], [radius + 0.011, y(0.011)], [radius + 0.009, y(0.013)], [radius + 0.001, y(0.009)], [radius, y(-0.006)]];
      p.spun(f, hoopMetal, undefined, 96);
    }
  }

  for (const s of [1, -1]) {
    // Dark gap where the hoop sits over the shell
    p.add(new THREE.CylinderGeometry(radius + 0.0015, radius + 0.0015, 0.006, 96, 1, true), black, v(0, s * (end - (o.hoop === 'wood' ? 0.025 : 0.0185)), 0));
  }

  for (let i = 0; i < o.lugs; i++) {
    const a = ((i + 0.5) / o.lugs) * Math.PI * 2;
    const at = (r: number, y: number) => v(Math.sin(a) * r, y, Math.cos(a) * r);
    const rodR = radius + (o.hoop === 'wood' ? 0.02 : 0.0115);
    const lug = (y: number) => {
      // Round lug on a black gasket
      p.rod(at(radius, y), at(radius + 0.004, y), 0.017, black).rod(at(radius + 0.003, y), at(radius + 0.012, y), 0.014, chrome, 0.013);
      p.rod(at(radius + 0.012, y), at(radius + 0.018, y), 0.0095, chrome, 0.008);
      p.rod(at(radius + 0.018, y), at(radius + 0.0186, y), 0.004, black, 0.004, 6);
      p.rod(at(rodR, y - 0.014), at(rodR, y + 0.014), 0.0055);
    };
    const inset = Math.min(0.055, depth * 0.3);
    if (o.shallow) lug(0);
    for (const s of [1, -1]) {
      if (!o.shallow) lug(s * (end - inset));
      p.rod(at(rodR, o.shallow ? 0 : s * (end - inset)), at(rodR, s * (end + 0.006)), 0.0028, chrome, 0.0028, 6);
      if (o.hoop === 'wood') p.add(new THREE.BoxGeometry(0.02, 0.03, 0.016), chrome, at(radius + 0.018, s * (end + 0.004)), new THREE.Euler(0, a, 0));
      else {
        // Ear of the hoop, washer and square-headed key rod
        p.add(new THREE.BoxGeometry(0.02, 0.0035, 0.013), chrome, at(radius + 0.0125, s * (end - 0.011)), new THREE.Euler(0, a, 0));
        p.rod(at(rodR, s * (end - 0.009)), at(rodR, s * (end - 0.006)), 0.0062, chrome, 0.0062, 14);
        p.add(new THREE.BoxGeometry(0.0062, 0.013, 0.0062), chrome, at(rodR, s * (end + 0.0005)), new THREE.Euler(0, a, 0));
      }
    }
  }
  if (o.badge !== undefined) {
    const n = v(Math.sin(o.badge), 0, Math.cos(o.badge));
    p.rod(n.clone().multiplyScalar(radius), n.clone().multiplyScalar(radius + 0.002), 0.016, black, 0.016, 24);
    p.rod(n.clone().multiplyScalar(radius + 0.001), n.clone().multiplyScalar(radius + 0.003), 0.0125, chrome, 0.0125, 24);
  }
  p.build(g);
  return { group: g, glow: [head], skin };
}

const hoopMetal = chrome.clone();
hoopMetal.side = THREE.DoubleSide;

function makeCymbal(radius: number) {
  const bell = radius * 0.21;
  const top: [number, number][] = [
    [0.006, 0.036], [bell * 0.45, 0.0345], [bell * 0.8, 0.026], [bell, 0.013], [bell * 1.12, 0.009],
    [radius * 0.5, 0.002], [radius * 0.75, -0.005], [radius * 0.92, -0.012], [radius, -0.017],
  ];
  const mat = bronze();
  const g = new THREE.Group();
  const p = new Parts();
  p.spun(top, mat, undefined, 96);
  // Dark rolled edge
  p.add(new THREE.TorusGeometry(radius, 0.0014, 6, 72), darkMetal, v(0, -0.017, 0), new THREE.Euler(Math.PI / 2, 0, 0));
  p.build(g);
  return { group: g, glow: [mat] };
}

/** Foot plate hinged at the heel, pointing away from the player. */
function makePlate(length: number) {
  const g = new THREE.Group();
  const p = new Parts();
  const wide = 0.085, slope = 0.012;
  p.add(new THREE.BoxGeometry(wide * 0.92, 0.008, length * 0.74), black, v(0, slope, -length * 0.63));
  p.add(new THREE.BoxGeometry(wide, 0.006, length * 0.76), chrome, v(0, slope - 0.003, -length * 0.63));
  p.add(new THREE.CylinderGeometry(wide * 0.46, wide * 0.46, 0.0085, 24), black, v(0, slope, -length));
  for (let i = 0; i < 3; i++) p.add(new THREE.BoxGeometry(wide * 0.7, 0.002, 0.004), chrome, v(0, slope + 0.005, -length * 0.36 - i * 0.012));
  for (let i = 0; i < 4; i++) p.ball(v((i - 1.5) * 0.017, slope + 0.004, -length * 0.88), 0.003);
  p.build(g);
  return g;
}

export function buildKit(): Kit {
  const root = new THREE.Group();
  const pieces = {} as Record<PieceId, Piece>;
  /** Everything that never moves: stands, legs, pedal frames. */
  const still = new Parts();

  const add = (
    id: PieceId,
    built: { group: THREE.Group; glow: THREE.MeshStandardMaterial[]; skin?: Skin },
    pos: THREE.Vector3,
    rot: THREE.Euler,
    localHit: THREE.Vector3,
  ) => {
    built.group.position.copy(pos);
    built.group.rotation.copy(rot);
    root.add(built.group);
    built.group.updateMatrixWorld(true);
    pieces[id] = {
      id,
      group: built.group,
      hitPoint: built.group.localToWorld(localHit.clone()),
      glow: built.glow,
      flash: 0,
      flashColor: new THREE.Color(),
      baseRotation: rot.clone(),
      tilt: new Tilt(built.group, localHit, ...SWING[id]),
      skin: built.skin,
    };
  };

  // Sizes are those of a real five-piece kit (width x depth in inches): bass
  // drum 22x18, snare 14x6.5, toms 10x8 and 12x9, floor tom 16x14, hi-hat 14,
  // crashes 17, ride 22. The player sits at about x -0.1, z 0.75, and every
  // drum and cymbal leans towards that spot.

  // Bass drum: lies on its side, the struck head towards the player (+z)
  const kickHit = v(0, 0.2285, 0);
  add('kick', makeDrum(0.28, 0.457, kickHit, { lugs: 10, hoop: 'wood' }), v(0, 0.295, -0.3485), new THREE.Euler(Math.PI / 2, 0, 0), kickHit);
  for (const s of [-1, 1]) {
    still.rod(v(s * 0.262, 0.2, -0.45), v(s * 0.38, 0.02, -0.52), 0.0065).ball(v(s * 0.262, 0.2, -0.45), 0.02);
    still.rod(v(s * 0.375, 0.03, -0.517), v(s * 0.39, 0.004, -0.525), 0.012, black);
  }

  // Snare in its basket stand
  const snarePos = v(-0.24, 0.62, 0.1), snareTilt = new THREE.Euler(0.1, 0, 0), snareHit = v(0.02, 0.0825, 0.04);
  add('snare', makeDrum(0.18, 0.165, snareHit, { lugs: 10, shallow: true, badge: 0.35 }), snarePos, snareTilt, snareHit);
  // Legs turned so that both pedals have room between them
  tripod(still, snarePos.x, snarePos.z, 0.35, 0.2, 0.26);
  column(still, snarePos.x, snarePos.z, 0.48, 2.4);
  const cradle = v(snarePos.x, 0.48, snarePos.z);
  still.ball(cradle, 0.02);
  for (let i = 0; i < 3; i++) {
    const a = 0.9 + (i * Math.PI * 2) / 3;
    const on = (r: number, y: number) => v(Math.sin(a) * r, y, Math.cos(a) * r).applyEuler(snareTilt).add(snarePos);
    still.strip(cradle, on(0.19, -0.104)).strip(on(0.19, -0.104), on(0.2, -0.045));
    still.rod(on(0.196, -0.11), on(0.205, -0.04), 0.013, black, 0.01);
  }

  // Cymbal stands on both sides also carry the toms
  const crashPos = v(-0.42, 1.09, -0.32), crashTilt = new THREE.Euler(0.26, 0, -0.14);
  const crash2Pos = v(0.33, 1.1, -0.38), crash2Tilt = new THREE.Euler(0.28, 0, 0.12);
  const left = v(-0.5, 0.92, -0.62), right = v(0.5, 0.94, -0.64);
  add('crash', makeCymbal(0.215), crashPos, crashTilt, v(0, -0.007, 0.175));
  add('crash2', makeCymbal(0.215), crash2Pos, crash2Tilt, v(0, -0.007, 0.175));
  boomStand(still, left, crashPos, crashTilt, 0);
  boomStand(still, right, crash2Pos, crash2Tilt, 0);

  // Toms
  const tomTilt = 0.34;
  const tom1Pos = v(-0.155, 0.82, -0.27), tom1Hit = v(0, 0.1015, 0.03);
  const tom2Pos = v(0.165, 0.81, -0.27), tom2Hit = v(0, 0.1145, 0.03);
  add('tom1', makeDrum(0.127, 0.203, tom1Hit, { lugs: 6, badge: -0.5 }), tom1Pos, new THREE.Euler(tomTilt, 0, -0.08), tom1Hit);
  add('tom2', makeDrum(0.152, 0.229, tom2Hit, { lugs: 6, badge: 0.4 }), tom2Pos, new THREE.Euler(tomTilt, 0, 0.08), tom2Hit);
  for (const [tom, r, stand, s] of [[tom1Pos, 0.127, left, -1], [tom2Pos, 0.152, right, 1]] as const) {
    const side = v(tom.x + s * (r + 0.022), tom.y + 0.02, tom.z - 0.01);
    const clamp = v(stand.x, 0.74, stand.z);
    still.collar(clamp, 0.0125, 0.4 * s);
    still.bent([clamp, v(stand.x - s * 0.01, 0.74, stand.z + 0.12), v(side.x + s * 0.035, 0.74, side.z - 0.03), v(side.x + s * 0.035, side.y, side.z), side], 0.0065);
    still.rod(v(side.x - s * 0.02, side.y, side.z), v(side.x + s * 0.012, side.y, side.z), 0.02).ball(v(side.x + s * 0.035, side.y, side.z), 0.015);
    still.rod(v(side.x + s * 0.035, side.y - 0.03, side.z), v(side.x + s * 0.035, side.y + 0.035, side.z), 0.006);
  }

  // Floor tom on three legs
  const floorPos = v(0.47, 0.49, 0.1), floorHit = v(-0.03, 0.178, 0.03);
  add('floorTom', makeDrum(0.203, 0.356, floorHit, { lugs: 8, badge: -0.7 }), floorPos, new THREE.Euler(0.05, 0, 0.05), floorHit);
  for (let i = 0; i < 3; i++) {
    const a = 0.25 + (i * Math.PI * 2) / 3;
    const at = (r: number, y: number) => v(floorPos.x + Math.sin(a) * r, y, floorPos.z + Math.cos(a) * r);
    still.rod(at(0.2, 0.42), at(0.212, 0.42), 0.026, black).rod(at(0.206, 0.42), at(0.236, 0.42), 0.014);
    still.bent([at(0.23, 0.56), at(0.23, 0.12), at(0.25, 0.07), at(0.265, 0.03)], 0.006);
    still.rod(at(0.262, 0.036), at(0.27, 0.003), 0.009, black, 0.013);
  }

  // Ride, low on the right
  const ridePos = v(0.67, 0.96, -0.2), rideTilt = new THREE.Euler(0.24, 0, 0.16);
  add('ride', makeCymbal(0.28), ridePos, rideTilt, v(-0.06, -0.001, 0.16));
  boomStand(still, v(0.9, 0.8, -0.4), ridePos, rideTilt, 1.2);

  // Hi-hat: fixed bottom cymbal, and a top one that the foot opens and closes
  const hatPos = v(-0.6, 0.955, 0);
  /** The left foot points out to the side, so the pedal is turned 45 degrees towards the player. */
  const hatTurn = Math.PI / 4;
  const hat = new THREE.Group();
  const bottom = makeCymbal(0.18), topCymbal = makeCymbal(0.18);
  bottom.group.rotation.x = Math.PI;
  bottom.group.position.y = -0.023; // so the edges just meet when closed
  const hatTop = new THREE.Group();
  const clutch = new Parts();
  clutch.rod(v(0, 0.036, 0), v(0, 0.044, 0), 0.014, felt).rod(v(0, 0.044, 0), v(0, 0.075, 0), 0.008).rod(v(0, 0.052, 0), v(0, 0.06, 0), 0.013);
  clutch.strip(v(0.008, 0.066, 0), v(0.034, 0.066, 0), 0.012, 0.006);
  clutch.build(hatTop);
  hatTop.add(topCymbal.group);
  hat.add(bottom.group, hatTop);
  add('hihat', { group: hat, glow: [...topCymbal.glow, ...bottom.glow] }, hatPos, new THREE.Euler(0.05, 0, 0), v(0.07, 0.009, 0.11));
  tripod(still, hatPos.x, hatPos.z, hatTurn + Math.PI, 0.25, 0.32);
  column(still, hatPos.x, hatPos.z, hatPos.y - 0.03, 1.2, 0.1);
  still.rod(v(hatPos.x, 0.86, hatPos.z), v(hatPos.x, 1.1, hatPos.z), 0.0035);
  still.rod(v(hatPos.x, hatPos.y - 0.045, hatPos.z), v(hatPos.x, hatPos.y - 0.025, hatPos.z), 0.02, felt);

  // Pedals. Both have a base plate, two posts and a hinged foot plate
  const frame = (x: number, z: number, postTop: number, turn = 0) => {
    const turned = new THREE.Euler(0, turn, 0);
    const at = (dx: number, y: number, dz: number) => v(dx, y, dz).applyEuler(turned).add(v(x, 0, z));
    still.add(new THREE.BoxGeometry(0.1, 0.008, 0.31), black, at(0, 0.006, 0.15), turned);
    for (const s of [-1, 1]) still.rod(at(s * 0.052, 0.005, 0), at(s * 0.05, postTop, 0), 0.01, black, 0.009);
    still.rod(at(-0.05, 0.02, 0.285), at(0.05, 0.02, 0.285), 0.008);
  };
  const toPlayer = v(Math.sin(hatTurn), 0, Math.cos(hatTurn));
  frame(hatPos.x + toPlayer.x * 0.02, hatPos.z + toPlayer.z * 0.02, 0.2, hatTurn);
  const hatPlate = makePlate(0.27);
  hatPlate.position.set(hatPos.x + toPlayer.x * 0.3, 0.02, hatPos.z + toPlayer.z * 0.3);
  hatPlate.rotation.set(0, hatTurn, 0, 'YXZ');
  root.add(hatPlate);

  const axle = v(0, 0.17, -0.035);
  frame(0, axle.z, axle.y);
  still.rod(v(-0.058, axle.y, axle.z), v(0.066, axle.y, axle.z), 0.0055, red);
  still.add(new THREE.BoxGeometry(0.104, 0.006, 0.06), red, v(0, 0.011, 0.24));
  // Return spring beside the frame
  for (let i = 0; i < 9; i++) still.add(new THREE.TorusGeometry(0.0065, 0.0016, 6, 12), chrome, v(0.066, 0.07 + i * 0.0065, axle.z), new THREE.Euler(Math.PI / 2, 0, 0));
  still.rod(v(0.066, 0.02, axle.z), v(0.066, axle.y, axle.z), 0.002);
  const kickPlate = makePlate(0.27);
  kickPlate.position.set(0, 0.02, 0.25);
  root.add(kickPlate);

  const beater = new THREE.Group();
  beater.position.copy(axle);
  const b = new Parts();
  b.rod(v(-0.008, 0, 0), v(0.008, 0, 0), 0.026, chrome, 0.026, 20);
  b.rod(v(0, 0, 0), v(0, 0.16, 0), 0.004);
  b.rod(v(0, 0.122, 0), v(0, 0.172, 0), 0.021, felt, 0.021, 20);
  b.build(beater);
  root.add(beater);
  const chain = new THREE.Mesh(new THREE.BoxGeometry(0.01, 1, 0.005), chrome);
  root.add(chain);

  still.build(root);

  const on = (id: PieceId, at: THREE.Vector3) => pieces[id].group.localToWorld(at);
  const spots = {
    // Just past the far hoop, so the stick lies across the drum with the hand resting on the head
    crossStick: on('snare', v(0.11, 0.098, -0.18)),
    rideBell: on('ride', v(-0.015, 0.03, 0.03)),
  };

  return {
    root,
    pieces,
    spots,
    setKick(back) {
      beater.rotation.x = -0.42 + back * 0.9;
      kickPlate.rotation.x = 0.08 + back * 0.17;
      // The chain hangs from the wheel to the toe end of the plate
      const toe = v(0, 0.014, -0.262).applyEuler(kickPlate.rotation).add(kickPlate.position);
      const hang = v(0, axle.y, axle.z + 0.025);
      chain.position.lerpVectors(hang, toe, 0.5);
      chain.scale.y = hang.distanceTo(toe);
      chain.quaternion.setFromUnitVectors(v(0, 1, 0), hang.sub(toe).normalize());
    },
    setHat(open) {
      hatTop.position.y = 0.012 + open * 0.028;
      hatPlate.rotation.x = 0.1 + open * 0.1;
    },
  };
}
