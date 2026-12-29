// Finds the rows of music (five-line staves) in a photo of a page.
// Works on plain greyscale pixels so it can be tested without a browser.

export interface Gray {
  data: Uint8Array;
  w: number;
  h: number;
}

export interface Staff {
  /** Top and bottom staff line, and left/right ends, in pixels. */
  top: number;
  bottom: number;
  left: number;
  right: number;
  /** Distance between two staff lines. */
  space: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Marks thin dark strokes. Each pixel is compared with its surroundings, so
 * shadows and uneven light do not matter, and only vertically thin marks are
 * kept, which is what staff lines are.
 */
export function thinInk({ data, w, h }: Gray): Uint8Array {
  const r = Math.max(8, Math.round(w / 50));
  const sum = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += data[y * w + x];
      sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
    }
  }
  const ink = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const total = sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0];
      const mean = total / ((y1 - y0) * (x1 - x0));
      if (data[y * w + x] < mean * 0.88) ink[y * w + x] = 1;
    }
  }
  const maxRun = Math.max(3, Math.round(w / 250));
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; ) {
      if (!ink[y * w + x]) { y++; continue; }
      let e = y;
      while (e < h && ink[e * w + x]) e++;
      if (e - y > maxRun) for (let k = y; k < e; k++) ink[k * w + x] = 0;
      y = e;
    }
  }
  return ink;
}

/** Tilt of the page in degrees (positive = lines run down to the right). */
export function findTilt(ink: Uint8Array, w: number, h: number): number {
  const xs: number[] = [], ys: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x += 2) if (ink[y * w + x]) { xs.push(x - w / 2); ys.push(y); }
  const pad = Math.ceil(w * 0.12);
  const score = (deg: number) => {
    const t = Math.tan((deg * Math.PI) / 180);
    const bins = new Float64Array(h + 2 * pad);
    for (let i = 0; i < xs.length; i++) bins[Math.round(ys[i] - t * xs[i]) + pad]++;
    let s = 0;
    for (const b of bins) s += b * b;
    return s;
  };
  let best = 0, bestScore = -1;
  const consider = (d: number) => {
    const s = score(d);
    if (s > bestScore) { bestScore = s; best = d; }
  };
  for (let d = -10; d <= 10; d += 0.5) consider(d);
  const mid = best;
  for (let d = mid - 0.4; d <= mid + 0.41; d += 0.1) consider(d);
  return Math.abs(best) < 0.05 ? 0 : best;
}

/** Finds staves in an (almost) level page, top to bottom. */
export function findStaves(ink: Uint8Array, w: number, h: number): Staff[] {
  // Look at the page in narrow columns, so curved or slanted paper still works.
  const COLS = 12;
  const colW = Math.floor(w / COLS);
  const minSpace = Math.max(4, w / 280), maxSpace = w / 25;
  type Found = { y: number; space: number; score: number };
  type Chain = { col: number; first: number; items: (Found & { col: number })[] };
  const chains: Chain[] = [];

  for (let c = 0; c < COLS; c++) {
    const p = new Float64Array(h);
    for (let y = 0; y < h; y++) {
      let n = 0;
      for (let x = c * colW; x < (c + 1) * colW; x++) n += ink[y * w + x];
      p[y] = n / colW;
    }
    // A line may straddle two or three pixel rows
    const line = p.map((v, y) => Math.min(1, v + Math.max(p[y - 1] ?? 0, p[y + 1] ?? 0)));
    const at = (y: number) => line[Math.round(y)] ?? 0;
    const found: Found[] = [];
    for (let y = 0; y < h; y++) {
      if (line[y] < 0.4) continue;
      let best: Found | null = null;
      for (let s = minSpace; s <= maxSpace; s += 0.25) {
        if (y + 4 * s >= h) break;
        let low = 1, total = 0, gaps = 0;
        for (let k = 0; k < 5; k++) {
          const v = at(y + k * s);
          low = Math.min(low, v);
          total += v;
          if (k < 4) gaps += at(y + (k + 0.5) * s);
        }
        if (low < 0.4) continue;
        const score = total / 5 - gaps / 4 - 0.3 * (at(y - s) + at(y + 5 * s));
        if (score > 0.3 && (!best || score > best.score)) best = { y, space: s, score };
      }
      if (best) found.push(best);
    }
    // Keep the best candidate around each place
    found.sort((a, b) => b.score - a.score);
    const kept: Found[] = [];
    for (const f of found) if (kept.every((k) => Math.abs(k.y - f.y) > 4 * Math.max(k.space, f.space))) kept.push(f);
    for (const f of kept) {
      const near = chains
        .map((ch) => ({ ch, last: ch.items[ch.items.length - 1] }))
        .filter(({ last }) => last.col < c && Math.abs(last.y - f.y) < 1.5 * f.space && Math.abs(last.space - f.space) < 0.25 * f.space)
        .sort((a, b) => Math.abs(a.last.y - f.y) - Math.abs(b.last.y - f.y))[0];
      if (near) near.ch.items.push({ ...f, col: c });
      else chains.push({ col: c, first: c, items: [{ ...f, col: c }] });
    }
  }

  const good = chains.filter((ch) => ch.items.length >= 3);
  if (!good.length) return [];
  const spaces = good.map((ch) => median(ch.items.map((i) => i.space)));
  const typical = median(spaces);
  return good
    .map((ch, i) => ({
      top: Math.min(...ch.items.map((k) => k.y)),
      bottom: Math.max(...ch.items.map((k) => k.y + 4 * k.space)),
      left: ch.items[0].col * colW,
      right: (ch.items[ch.items.length - 1].col + 1) * colW,
      space: spaces[i],
    }))
    .filter((s) => Math.abs(s.space - typical) < typical * 0.35)
    .sort((a, b) => a.top - b.top);
}

/** The area to read for each staff: the lines plus room for cymbals, feet and repeat brackets. */
export function rowBoxes(staves: Staff[], w: number, h: number): Box[] {
  if (!staves.length) return [];
  const left = Math.max(0, Math.min(...staves.map((s) => s.left)) - w / 12);
  const right = Math.min(w, Math.max(...staves.map((s) => s.right)) + w / 12);
  return staves.map((s, i) => {
    const prev = staves[i - 1], next = staves[i + 1];
    const y0 = Math.max(0, s.top - 5.5 * s.space, prev ? prev.bottom + s.space : 0);
    const y1 = Math.min(h, s.bottom + 4.5 * s.space, next ? next.top - s.space : h);
    return { x: left, y: y0, w: right - left, h: y1 - y0 };
  });
}

function median(v: number[]) {
  const s = [...v].sort((a, b) => a - b);
  return s[s.length >> 1];
}
