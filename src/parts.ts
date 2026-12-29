// Building blocks for the drum kit model: materials, and a collector that
// merges the hundreds of small pieces into a few meshes so phones can keep up.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = v(0, 1, 0);

export const chrome = new THREE.MeshStandardMaterial({ color: 0xeef1f4, metalness: 1, roughness: 0.07 });
export const black = new THREE.MeshStandardMaterial({ color: 0x17181b, roughness: 0.6 });
export const felt = new THREE.MeshStandardMaterial({ color: 0x2b2b2e, roughness: 1 });
export const darkMetal = new THREE.MeshStandardMaterial({ color: 0x3a3d43, metalness: 0.9, roughness: 0.35 });
export const red = new THREE.MeshStandardMaterial({ color: 0xa3121f, metalness: 0.5, roughness: 0.35 });
export const wood = new THREE.MeshStandardMaterial({ color: 0xd2a566, roughness: 0.45 });

function texture(w: number, h: number, paint: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  paint(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 16;
  return t;
}

/** Repeatable random numbers 0..1, so the kit looks the same every time. */
function random(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

/** White pearl finish: overlapping shards in slightly different whites. */
export const pearl = new THREE.MeshPhysicalMaterial({
  roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.03, side: THREE.DoubleSide,
  map: texture(1024, 1024, (g) => {
    const r = random(41);
    g.scale(2, 2);
    g.fillStyle = '#d3d1d4';
    g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 1500; i++) {
      const x = r() * 512, y = r() * 512, a = r() * Math.PI, len = 8 + r() * 26, wide = 3 + r() * 8;
      const light = 160 + r() * 95;
      g.fillStyle = `rgba(${light},${light - 2},${light + 1},${0.25 + r() * 0.5})`;
      // Drawn again across the edges, so the pattern repeats without a seam
      for (const dx of [-512, 0, 512]) for (const dy of [-512, 0, 512]) {
        if (Math.max(Math.abs(x + dx - 256), Math.abs(y + dy - 256)) > 256 + 40) continue; // outside the picture
        g.save();
        g.translate(x + dx, y + dy);
        g.rotate(a);
        g.beginPath();
        g.moveTo(-len, 0);
        g.quadraticCurveTo(0, -wide, len, wide * 0.3);
        g.quadraticCurveTo(0, wide, -len, 0);
        g.fill();
        g.restore();
      }
    }
  }),
});

/** Rings around the cymbal: fine turning grooves, with a few wider bands. */
const lathed = texture(8, 1024, (g) => {
  const r = random(7);
  let band = 0;
  for (let y = 0; y < 1024; y++) {
    if (y % 24 === 0) band = r() * 22;
    const l = 205 + band + (y % 4 < 2 ? 22 : 0) + r() * 8;
    g.fillStyle = `rgb(${l},${l},${l})`;
    g.fillRect(0, y, 8, 1);
  }
});

/** Bronze with fine turning grooves. One per cymbal, because each lights up by itself. */
export const bronze = () =>
  new THREE.MeshStandardMaterial({ color: 0xb8924f, map: lathed, metalness: 1, roughness: 0.24, side: THREE.DoubleSide, emissive: 0x000000 });

/** Coated white drum head: slightly sprayed, with a clear ring where the coating stops and the film bends over the shell. */
const coating = texture(1024, 1024, (g) => {
  const r = random(19);
  g.fillStyle = '#c9c8c4';
  g.fillRect(0, 0, 1024, 1024);
  g.fillStyle = '#ebebe9';
  g.beginPath();
  g.arc(512, 512, 478, 0, Math.PI * 2);
  g.fill();
  for (let i = 0; i < 26000; i++) {
    const l = 215 + r() * 40;
    g.fillStyle = `rgba(${l},${l},${l - 1},0.35)`;
    g.fillRect(r() * 1024, r() * 1024, 2, 2);
  }
  for (const [radius, tone, wide] of [[479, '#a9a8a4', 3], [494, '#8f8f8c', 5], [507, '#5c5d60', 8]] as const) {
    g.strokeStyle = tone;
    g.lineWidth = wide;
    g.beginPath();
    g.arc(512, 512, radius, 0, Math.PI * 2);
    g.stroke();
  }
});
export const headMaterial = () => new THREE.MeshStandardMaterial({ color: 0xe4e5e8, map: coating, roughness: 0.62, emissive: 0x000000 });

/** Dark floor with plain soft patches under the kit, painted once, so it stands on the ground without real shadows. */
export function floorTexture(radius: number) {
  return texture(1024, 1024, (g) => {
    const px = (m: number) => ((m + radius) / (2 * radius)) * 1024;
    const base = g.createRadialGradient(512, 480, 60, 512, 512, 512);
    base.addColorStop(0, '#3d3a46');
    base.addColorStop(0.6, '#2b2932');
    base.addColorStop(1, '#14151a');
    g.fillStyle = base;
    g.fillRect(0, 0, 1024, 1024);
    for (const [x, z, r, dark] of [[0, -0.35, 0.44, 0.75], [0.47, 0.1, 0.34, 0.6], [-0.24, 0.1, 0.3, 0.45], [-0.5, 0.1, 0.24, 0.4], [0, 0.1, 0.16, 0.5], [-0.5, -0.62, 0.26, 0.35], [0.5, -0.64, 0.26, 0.35], [0.9, -0.4, 0.26, 0.35]]) {
      const s = g.createRadialGradient(px(x), px(z), 0, px(x), px(z), (r / radius) * 512);
      s.addColorStop(0, `rgba(6,6,9,${dark})`);
      s.addColorStop(0.55, `rgba(6,6,9,${dark * 0.6})`);
      s.addColorStop(1, 'rgba(6,6,9,0)');
      g.fillStyle = s;
      g.fillRect(0, 0, 1024, 1024);
    }
  });
}

/** Collects shapes by material, then turns each material into a single mesh. */
export class Parts {
  private lists = new Map<THREE.Material, THREE.BufferGeometry[]>();

  add(geo: THREE.BufferGeometry, mat: THREE.Material, pos = v(0, 0, 0), rot?: THREE.Euler | THREE.Quaternion) {
    const q = rot instanceof THREE.Euler ? new THREE.Quaternion().setFromEuler(rot) : rot ?? new THREE.Quaternion();
    geo.applyMatrix4(new THREE.Matrix4().compose(pos, q, v(1, 1, 1)));
    const list = this.lists.get(mat);
    if (list) list.push(geo);
    else this.lists.set(mat, [geo]);
    return this;
  }

  /** A straight tube between two points. */
  rod(a: THREE.Vector3, b: THREE.Vector3, r = 0.01, mat: THREE.Material = chrome, r2 = r, sides = 20) {
    const d = b.clone().sub(a);
    return this.add(new THREE.CylinderGeometry(r2, r, d.length(), sides), mat, a.clone().lerp(b, 0.5), new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()));
  }

  /** A bent tube through several points. */
  bent(points: THREE.Vector3[], r: number, mat: THREE.Material = chrome) {
    return this.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.15), points.length * 8, r, 8), mat);
  }

  /** A flat metal strip between two points, on edge. */
  strip(a: THREE.Vector3, b: THREE.Vector3, wide = 0.016, thick = 0.005, mat: THREE.Material = chrome) {
    const d = b.clone().sub(a);
    const m = new THREE.Matrix4();
    const y = d.clone().normalize();
    const x = Math.abs(y.y) > 0.99 ? v(1, 0, 0) : new THREE.Vector3().crossVectors(UP, y).normalize();
    m.makeBasis(x, y, new THREE.Vector3().crossVectors(x, y));
    return this.add(new THREE.BoxGeometry(thick, d.length(), wide), mat, a.clone().lerp(b, 0.5), new THREE.Quaternion().setFromRotationMatrix(m));
  }

  ball(p: THREE.Vector3, r: number, mat: THREE.Material = chrome) {
    return this.add(new THREE.SphereGeometry(r, 20, 14), mat, p);
  }

  /** A spun shape around the vertical axis, from [radius, height] points. */
  spun(points: [number, number][], mat: THREE.Material, pos = v(0, 0, 0), sides = 48) {
    return this.add(new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), sides), mat, pos);
  }

  /** Clamp around an upright tube, with a wing screw pointing towards `angle`. */
  collar(p: THREE.Vector3, r: number, angle: number) {
    const out = v(Math.sin(angle), 0, Math.cos(angle));
    this.rod(p.clone().setY(p.y - 0.018), p.clone().setY(p.y + 0.018), r + 0.006);
    const end = p.clone().addScaledVector(out, r + 0.028);
    this.rod(p, end, 0.004);
    const side = v(out.z, 0, -out.x);
    return this.strip(end.clone().addScaledVector(side, -0.014), end.clone().addScaledVector(side, 0.014), 0.014, 0.005);
  }

  build(into: THREE.Object3D) {
    for (const [mat, list] of this.lists) {
      const mesh = new THREE.Mesh(mergeGeometries(list), mat);
      into.add(mesh);
    }
    this.lists.clear();
  }
}

/** Folding double-braced tripod with rubber feet, around an upright tube. */
export function tripod(p: Parts, x: number, z: number, turn: number, spread = 0.27, hub = 0.3) {
  const low = hub * 0.42;
  for (let i = 0; i < 3; i++) {
    const a = turn + (i * Math.PI * 2) / 3;
    const out = v(Math.sin(a), 0, Math.cos(a));
    const side = v(out.z, 0, -out.x).multiplyScalar(0.011);
    const at = (r: number, y: number) => v(x + out.x * r, y, z + out.z * r);
    const foot = at(spread, 0.018);
    for (const s of [-1, 1]) {
      const o = side.clone().multiplyScalar(s);
      p.strip(at(0.018, hub).add(o), at(spread * 0.62, hub * 0.44).add(o));
      p.strip(at(spread * 0.62, hub * 0.44).add(o), foot.clone().addScaledVector(o, 0.4));
      p.strip(at(0.018, low).add(o), at(spread * 0.58, hub * 0.48).add(o), 0.012);
    }
    p.rod(foot.clone().addScaledVector(out, -0.022).setY(0.036), foot.clone().addScaledVector(out, 0.024).setY(0.012), 0.013, black, 0.017);
  }
  p.rod(v(x, hub - 0.02, z), v(x, hub + 0.02, z), 0.022);
  p.rod(v(x, low - 0.016, z), v(x, low + 0.016, z), 0.021);
}

/** Upright of a stand: tubes that get thinner towards the top, with height clamps. */
export function column(p: Parts, x: number, z: number, top: number, turn: number, bottom = 0.05) {
  const a = Math.min(top * 0.55, 0.62), b = Math.min(top * 0.8, a + 0.26);
  p.rod(v(x, bottom, z), v(x, a, z), 0.0145);
  p.rod(v(x, a, z), v(x, b, z), 0.0115);
  p.rod(v(x, b, z), v(x, top, z), 0.009);
  p.collar(v(x, a, z), 0.0145, turn);
  p.collar(v(x, b, z), 0.0115, turn);
}

/**
 * Boom stand holding a cymbal: tripod, upright, tilting arm with its tail
 * sticking out behind, and the felt and wing nut on top of the cymbal.
 */
export function boomStand(p: Parts, base: THREE.Vector3, cymbal: THREE.Vector3, tilt: THREE.Euler, turn: number) {
  tripod(p, base.x, base.z, turn);
  column(p, base.x, base.z, base.y, turn);
  const axis = UP.clone().applyEuler(tilt);
  const joint = cymbal.clone().addScaledVector(axis, -0.075);
  const pivot = v(base.x, base.y + 0.015, base.z);
  const along = joint.clone().sub(pivot).normalize();
  p.rod(pivot.clone().addScaledVector(along, -0.2), joint, 0.0065);
  p.ball(pivot, 0.022).rod(pivot.clone().add(v(-0.022, 0, 0.012)), pivot.clone().add(v(0.022, 0, -0.012)), 0.016);
  p.ball(joint, 0.014).rod(joint, joint.clone().add(v(0.012, -0.05, 0.02)), 0.006, black, 0.009);
  seat(p, cymbal, axis);
}

/** The bolt through a cymbal, with felts below and above and a wing nut. */
function seat(p: Parts, c: THREE.Vector3, axis: THREE.Vector3) {
  const at = (h: number) => c.clone().addScaledVector(axis, h);
  p.rod(at(-0.08), at(0.082), 0.0045);
  p.rod(at(-0.012), at(0.012), 0.015, felt).rod(at(0.044), at(0.056), 0.014, felt);
  p.rod(at(0.056), at(0.066), 0.008);
  p.strip(at(0.07).add(v(-0.02, 0, 0)), at(0.07).add(v(0.02, 0, 0)), 0.01, 0.006);
}

/**
 * What the chrome and cymbals reflect: a photo studio with bright walls, dark
 * strips and a few large lights. The contrast between them is what makes metal look like metal.
 */
export function studio(): THREE.Scene {
  const s = new THREE.Scene();
  const flat = (color: THREE.ColorRepresentation, side: THREE.Side = THREE.DoubleSide) => new THREE.MeshBasicMaterial({ color, side });
  const room = new THREE.Mesh(new THREE.BoxGeometry(12, 7, 12), flat(0x9aa0a9, THREE.BackSide));
  room.position.y = 2.5;
  s.add(room);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), flat(0x74777e));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.9;
  s.add(floor);
  // A pale patch and dark edges on the floor, for metal seen from above
  const patch = new THREE.Mesh(new THREE.CircleGeometry(2.2, 32), flat(0xb9bcc2));
  patch.rotation.x = -Math.PI / 2;
  patch.position.set(0.6, -0.88, 2.6);
  s.add(patch);
  // Dark flags between the lights: they draw the sharp dark lines seen in polished chrome
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.35;
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 5), flat(0x0a0a0c));
    flag.position.set(Math.sin(a) * 5.4, 1.8, Math.cos(a) * 5.4);
    flag.lookAt(0, 1.8, 0);
    s.add(flag);
  }
  const light = (w: number, h: number, x: number, y: number, z: number, power: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(power, power, power * 0.97), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0.5, 0);
    s.add(m);
  };
  light(5, 2.5, 0, 5.8, 0.5, 7);
  light(1.6, 4.5, -5, 2.5, 2, 6);
  light(1.6, 4.5, 5, 2.5, 1, 6);
  light(3.5, 1, 1, 2.2, -5.5, 5);
  light(1, 3.5, -2.5, 2.5, 5.5, 4);
  return s;
}
