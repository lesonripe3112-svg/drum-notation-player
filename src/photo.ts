// Loads a picture of sheet music, straightens it and cuts out the rows.

import { findStaves, findTilt, rowBoxes, thinInk, type Box } from './staves';

/** Longest side kept from the photo: sharp enough to read, small enough for phones. */
const MAX_SIDE = 3200;
const DETECT_W = 1400;

export interface Page {
  canvas: HTMLCanvasElement;
  rows: Box[];
}

export async function loadPage(file: Blob): Promise<Page> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch {
      throw new Error('That picture could not be opened. Try a JPG or PNG, or a screenshot of it.');
    }
    const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    return analyse(draw(img, Math.round(img.naturalWidth * k), Math.round(img.naturalHeight * k)));
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function rotatePage(page: Page): Page {
  const src = page.canvas;
  const c = blank(src.height, src.width);
  const g = c.getContext('2d')!;
  g.translate(c.width, 0);
  g.rotate(Math.PI / 2);
  g.drawImage(src, 0, 0);
  return analyse(c);
}

function analyse(canvas: HTMLCanvasElement): Page {
  const k = Math.min(1, DETECT_W / canvas.width);
  let small = draw(canvas, Math.round(canvas.width * k), Math.round(canvas.height * k));
  let ink = thinInk(gray(small));
  const tilt = findTilt(ink, small.width, small.height);
  if (tilt) {
    const straight = blank(canvas.width, canvas.height);
    const g = straight.getContext('2d')!;
    g.translate(canvas.width / 2, canvas.height / 2);
    g.rotate((-tilt * Math.PI) / 180);
    g.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
    canvas = straight;
    small = draw(canvas, small.width, small.height);
    ink = thinInk(gray(small));
  }
  const boxes = rowBoxes(findStaves(ink, small.width, small.height), small.width, small.height);
  return { canvas, rows: boxes.map((b) => ({ x: b.x / k, y: b.y / k, w: b.w / k, h: b.h / k })) };
}

export function crop(page: Page, box: Box): Promise<Blob> {
  const w = Math.max(1, Math.round(box.w)), h = Math.max(1, Math.round(box.h));
  const c = blank(w, h);
  c.getContext('2d')!.drawImage(page.canvas, box.x, box.y, box.w, box.h, 0, 0, w, h);
  return new Promise((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error('The picture could not be cut into rows.'))), 'image/jpeg', 0.92));
}

/** The part of the page above the first row, where the title and tempo are. */
export function headerBox(page: Page): Box | null {
  const h = Math.min(...page.rows.map((r) => r.y + r.h * 0.35));
  return Number.isFinite(h) && h > page.canvas.height * 0.03 ? { x: 0, y: 0, w: page.canvas.width, h } : null;
}

/** White canvas, so pictures with a transparent background keep black notes on white. */
function blank(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, h);
  return c;
}
function draw(src: CanvasImageSource, w: number, h: number) {
  const c = blank(Math.max(1, w), Math.max(1, h));
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, c.width, c.height);
  return c;
}
function gray(c: HTMLCanvasElement) {
  const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
  const out = new Uint8Array(c.width * c.height);
  for (let i = 0; i < out.length; i++) out[i] = (data[i * 4] * 77 + data[i * 4 + 1] * 150 + data[i * 4 + 2] * 29) >> 8;
  return { data: out, w: c.width, h: c.height };
}
