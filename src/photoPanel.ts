// The "Import from a photo" screen: shows the page with the rows it found, lets
// you fix them, then reads the notes.

import { songFromBars, type BuiltSong } from './notation';
import { crop, headerBox, loadPage, rotatePage, type Page } from './photo';
import { canRead, readRows } from './reader';
import type { Box } from './staves';

export interface PhotoResult extends BuiltSong {
  /** A picture of each row, to compare with while editing. */
  strips: Blob[];
  remarks: string[];
  /** False when the notes still have to be typed in. */
  wasRead: boolean;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export class PhotoPanel {
  private root = $('photo');
  private stage = $('photoStage');
  private status = $('photoStatus');
  private readBtn = $<HTMLButtonElement>('photoRead');
  private manualBtn = $<HTMLButtonElement>('photoManual');
  private timeSel = $<HTMLSelectElement>('photoTime');
  private page: Page | null = null;
  private title = '';
  private busy: AbortController | null = null;
  private loadId = 0;
  private able = true;

  constructor(private onDone: (r: PhotoResult) => void) {
    $('photoClose').addEventListener('click', () => this.close());
    $('photoCancel').addEventListener('click', () => (this.busy ? this.busy.abort() : this.close()));
    $('photoRotate').addEventListener('click', () => {
      if (this.page && !this.busy) this.show(rotatePage(this.page));
    });
    this.readBtn.addEventListener('click', () => void this.read());
    this.manualBtn.addEventListener('click', () => void this.manual());
    this.stage.addEventListener('pointerdown', (e) => this.drag(e));
  }

  get isOpen() {
    return !this.root.hidden;
  }

  async open(file: File) {
    this.busy?.abort();
    const id = ++this.loadId;
    this.root.hidden = false;
    this.page = null;
    this.stage.innerHTML = '';
    this.title = file.name.replace(/\.\w+$/, '').replace(/[_-]+/g, ' ').trim();
    if (!this.title || /^(img|image|photo|dsc|screenshot|pxl|\d)/i.test(this.title)) this.title = 'Song from photo';
    this.timeSel.value = '';
    this.setBusy(false);
    this.readBtn.disabled = this.manualBtn.disabled = true;
    this.status.textContent = 'Looking for the rows of music…';
    await new Promise((r) => setTimeout(r, 30)); // let the screen draw first
    try {
      const page = await loadPage(file);
      if (id !== this.loadId) return;
      this.show(page);
    } catch (err) {
      if (id === this.loadId) this.status.textContent = err instanceof Error ? err.message : 'That picture could not be opened.';
      return;
    }
    const able = await canRead();
    this.able = able;
    if (id !== this.loadId || able) return;
    this.readBtn.hidden = true;
    this.status.textContent = 'Automatic reading is not available here. You can still type the notes in next to the picture.';
  }

  close() {
    this.loadId++;
    this.busy?.abort();
    this.page = null;
    this.stage.innerHTML = '';
    this.root.hidden = true;
  }

  private show(page: Page) {
    this.page = page;
    const { canvas } = page;
    canvas.className = 'photo-page';
    this.stage.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.className = 'photo-wrap';
    wrap.style.aspectRatio = `${canvas.width} / ${canvas.height}`;
    wrap.style.setProperty('--ratio', String(canvas.width / canvas.height));
    wrap.append(canvas);
    this.stage.append(wrap);
    this.readBtn.hidden = !this.able;
    this.drawBoxes();
  }

  private drawBoxes() {
    const { page } = this;
    if (!page) return;
    page.rows.sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2));
    const wrap = this.stage.firstElementChild!;
    wrap.querySelectorAll('.row-box').forEach((e) => e.remove());
    page.rows.forEach((r, i) => {
      const el = document.createElement('div');
      el.className = 'row-box';
      this.place(el, r);
      const x = document.createElement('button');
      x.textContent = `${i + 1} ✕`;
      x.setAttribute('aria-label', `Leave out row ${i + 1}`);
      x.addEventListener('click', () => {
        if (this.busy) return;
        page.rows.splice(i, 1);
        this.drawBoxes();
      });
      el.append(x);
      wrap.append(el);
    });
    const n = page.rows.length;
    this.readBtn.disabled = this.manualBtn.disabled = !n;
    this.status.textContent = n
      ? `Found ${n} ${n === 1 ? 'row' : 'rows'} of music. Tap ✕ to leave one out, or drag over the picture to add one.`
      : 'No rows of music were found. Drag a box over each row, or rotate the picture.';
  }

  private place(el: HTMLElement, r: Box) {
    const { width, height } = this.page!.canvas;
    el.style.left = `${(r.x / width) * 100}%`;
    el.style.top = `${(r.y / height) * 100}%`;
    el.style.width = `${(r.w / width) * 100}%`;
    el.style.height = `${(r.h / height) * 100}%`;
  }

  /** Drag on the picture to mark a row by hand. */
  private drag(e: PointerEvent) {
    const page = this.page;
    const wrap = this.stage.firstElementChild;
    if (!page || !wrap || this.busy || !e.isPrimary || e.target instanceof HTMLButtonElement) return;
    const rect = wrap.getBoundingClientRect();
    const k = page.canvas.width / rect.width;
    const at = (ev: PointerEvent) => ({
      x: Math.min(page.canvas.width, Math.max(0, (ev.clientX - rect.left) * k)),
      y: Math.min(page.canvas.height, Math.max(0, (ev.clientY - rect.top) * k)),
    });
    const a = at(e);
    const box: Box = { x: a.x, y: a.y, w: 0, h: 0 };
    const el = document.createElement('div');
    el.className = 'row-box new';
    wrap.append(el);
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      const b = at(ev);
      Object.assign(box, { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });
      this.place(el, box);
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      el.remove();
      if (ev.type === 'pointerup' && this.page === page && box.w / k > 40 && box.h / k > 10) {
        page.rows.push(box);
        this.drawBoxes();
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }

  private setBusy(on: boolean) {
    this.root.classList.toggle('busy', on);
    this.readBtn.disabled = this.manualBtn.disabled = this.timeSel.disabled = on;
    $('photoCancel').textContent = on ? 'Stop' : 'Cancel';
  }

  private async read() {
    const page = this.page;
    if (!page || this.busy) return;
    const ctl = (this.busy = new AbortController());
    this.setBusy(true);
    let error = '';
    try {
      const strips = await Promise.all(page.rows.map((r) => crop(page, r)));
      const head = headerBox(page);
      const read = await readRows(head && (await crop(page, head)), strips, Number(this.timeSel.value) || undefined, ctl.signal, (from, to) => {
        const rows = from === to ? `row ${from}` : `rows ${from} to ${to}`;
        this.status.textContent = `Reading ${rows} of ${strips.length}… This can take a minute or two.`;
      });
      if (ctl.signal.aborted) return;
      if (!read.bars.length) error = 'No notes were found in this picture. Try a closer, sharper photo.';
      else {
        const built = songFromBars(read.bars, { title: read.title || this.title, bpm: read.bpm ?? 90, beatsPerBar: read.beatsPerBar ?? 4 });
        this.finish({ ...built, strips, remarks: read.remarks, wasRead: true });
      }
    } catch (err) {
      if (!ctl.signal.aborted) error = explain(err);
    } finally {
      if (this.busy === ctl) {
        this.busy = null;
        this.setBusy(false);
        if (this.page === page) {
          this.drawBoxes();
          if (error) this.status.textContent = error;
        }
      }
    }
  }

  /** Skip reading: start with empty bars next to the picture. */
  private async manual() {
    const page = this.page;
    if (!page || this.busy) return;
    const strips = await Promise.all(page.rows.map((r) => crop(page, r)));
    const beatsPerBar = Number(this.timeSel.value) || 4;
    const rows = strips.flatMap((_, i) => [i + 1, i + 1, i + 1, i + 1]);
    this.finish({
      song: { title: this.title, bpm: 90, beatsPerBar, bars: rows.length, hits: [] },
      rows, strips, remarks: [], wasRead: false,
    });
  }

  private finish(r: PhotoResult) {
    this.page = null;
    this.stage.innerHTML = '';
    this.root.hidden = true;
    this.onDone(r);
  }
}

function explain(err: unknown): string {
  const code = (err as { code?: string } | null)?.code;
  switch (code) {
    case 'not_granted':
      return 'The app needs your permission to send the picture to Claude. Reload the page to be asked again, or type the notes in.';
    case 'rate_limited':
      return 'Your Claude usage limit was reached. Wait a while and try again, or type the notes in.';
    case 'session_expired':
      return 'Sign in to Claude again, then retry.';
    case 'image_rejected':
      return 'Claude could not open this picture. Try another photo.';
    case 'sampling_disabled':
    case 'not_declared':
    case 'images_unavailable':
    case 'capability_disabled':
    case 'capability_removed':
      return 'Automatic reading is not available here. You can type the notes in next to the picture.';
    default:
      return 'The notes could not be read this time. Tap "Read notes" to try again.';
  }
}
