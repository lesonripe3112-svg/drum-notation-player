// Song editor: a scrolling step grid with two modes.
//  - hands: each hand note shows L or R; tapping it flips the hand
//  - notes: tap a square to add or remove a note (a snare note first turns into a
//    ghost note), and copy, add or delete bars
// For songs read from a photo, the matching row of the picture is shown above.

import { DRUM_LABELS, GHOST, type DrumId, type Hit, type Song } from './song';
import { suggestStickings } from './sticking';

/** Top-to-bottom row order, like a drum chart (cymbals on top, kick at the bottom). */
const ROW_ORDER: DrumId[] = ['crash', 'rideBell', 'ride', 'hihatOpen', 'hihat', 'tom1', 'tom2', 'snare', 'crossStick', 'floorTom', 'hihatPedal', 'kick'];
const SHORT: Record<DrumId, string> = {
  crash: 'Crash', ride: 'Ride', rideBell: 'Bell', hihatOpen: 'Open', hihat: 'Hi-hat', tom1: 'Tom 1', tom2: 'Tom 2',
  snare: 'Snare', crossStick: 'X-stick', floorTom: 'Floor', hihatPedal: 'HH foot', kick: 'Kick',
};
const ROW_H = 30;
const CELL_W = 26;
const HEAD_H = 24;
const SAME = 0.01;

export type EditorMode = 'hands' | 'notes';

/** Smallest steps-per-beat that puts every hit on a grid line. */
export function stepsPerBeat(song: Song): number {
  for (const s of [1, 2, 3, 4, 6, 8, 12, 24]) {
    if (song.hits.every((h) => Math.abs(h.beat * s - Math.round(h.beat * s)) < 0.02)) return s;
  }
  return 24;
}

export class SongEditor {
  mode: EditorMode = 'hands';
  /** Grid used in notes mode, in steps per beat. */
  steps = 4;
  /** Bar the bar buttons act on. */
  bar = 0;
  private beatW = 4 * CELL_W;
  private playhead: HTMLDivElement;
  private scroller: HTMLDivElement;
  private body: HTMLDivElement;
  private strip: HTMLDivElement;
  private stripImg: HTMLImageElement;
  private labelW = 64;
  private song: Song | null = null;
  private userScrollUntil = 0;
  private undoStack: string[] = [];
  private photo: { urls: string[]; rows: number[] } | null = null;
  private stripKey = '';

  constructor(
    private root: HTMLElement,
    /** Called after any change; the song object is changed in place. */
    private onChange: () => void,
    /** Called when the selected bar, undo state or bars to check change. */
    private onState: () => void,
  ) {
    this.strip = document.createElement('div');
    this.strip.className = 'photo-strip';
    this.strip.hidden = true;
    this.stripImg = document.createElement('img');
    this.stripImg.alt = 'Photo of this row of music';
    this.stripImg.addEventListener('load', () => this.syncStrip(true));
    this.strip.append(this.stripImg);
    this.scroller = document.createElement('div');
    this.scroller.className = 'grid-scroll';
    this.body = document.createElement('div');
    this.body.className = 'grid-body';
    this.playhead = document.createElement('div');
    this.playhead.className = 'playhead';
    this.scroller.append(this.body);
    root.append(this.strip, this.scroller);
    // Pause auto-follow for a moment while the person scrolls by hand.
    const hold = () => (this.userScrollUntil = performance.now() + 2500);
    this.scroller.addEventListener('wheel', hold, { passive: true });
    this.scroller.addEventListener('touchstart', hold, { passive: true });
    this.scroller.addEventListener('pointerdown', hold);
    this.scroller.addEventListener('scroll', () => this.syncStrip(), { passive: true });
  }

  /** Start on another song: forget undo steps and the photo. */
  reset() {
    this.undoStack = [];
    this.bar = 0;
    this.setPhoto([], []);
    this.scroller.scrollLeft = 0;
  }

  /** Show pictures of the rows above the grid. rows[bar] is a 1-based row number. */
  setPhoto(strips: Blob[], rows: number[]) {
    this.photo?.urls.forEach((u) => URL.revokeObjectURL(u));
    this.photo = strips.length ? { urls: strips.map((b) => URL.createObjectURL(b)), rows: [...rows] } : null;
    this.strip.hidden = !this.photo;
    this.stripKey = '';
    this.syncStrip();
  }

  get canUndo() {
    return this.undoStack.length > 0;
  }

  render(song: Song) {
    this.song = song;
    this.bar = Math.min(this.bar, song.bars - 1);
    const notes = this.mode === 'notes';
    const left = this.scroller.scrollLeft / this.beatW;
    const spb = notes ? this.steps : stepsPerBeat(song);
    this.beatW = Math.max(56, spb * CELL_W);
    const stepW = this.beatW / spb;
    const rows = notes ? ROW_ORDER : ROW_ORDER.filter((d) => song.hits.some((h) => h.drum === d));
    const rowOf = new Map(rows.map((d, i) => [d, i]));
    const barW = song.beatsPerBar * this.beatW;
    const width = song.bars * barW;
    const height = rows.length * ROW_H;

    this.body.innerHTML = '';
    this.body.style.width = `${this.labelW + width}px`;
    this.body.style.height = `${height + HEAD_H}px`;

    const labels = document.createElement('div');
    labels.className = 'grid-labels';
    labels.style.width = `${this.labelW}px`;
    rows.forEach((d, i) => {
      const l = document.createElement('div');
      l.textContent = SHORT[d];
      l.title = DRUM_LABELS[d];
      l.style.top = `${HEAD_H + i * ROW_H}px`;
      labels.append(l);
    });

    const lane = document.createElement('div');
    lane.className = 'grid-lane';
    lane.style.width = `${width}px`;
    lane.style.height = `${height + HEAD_H}px`;
    lane.style.setProperty('--bar', `${barW}px`);
    lane.style.setProperty('--beat', `${this.beatW}px`);
    lane.style.setProperty('--step', `${stepW}px`);
    lane.style.setProperty('--row', `${ROW_H}px`);
    lane.style.setProperty('--head', `${HEAD_H}px`);

    const frag = document.createDocumentFragment();
    for (let b = 0; b < song.bars; b++) {
      const check = song.check?.includes(b);
      if (check || (notes && b === this.bar)) {
        const bg = document.createElement('div');
        bg.className = `bar-bg${check ? ' check' : ''}${notes && b === this.bar ? ' selected' : ''}`;
        bg.style.left = `${b * barW}px`;
        bg.style.width = `${barW}px`;
        frag.append(bg);
      }
      const n = document.createElement(notes ? 'button' : 'div');
      n.className = `bar-num${check ? ' check' : ''}`;
      n.textContent = check ? `${b + 1} · check` : String(b + 1);
      n.style.left = `${b * barW}px`;
      if (notes) n.addEventListener('click', () => this.select(b));
      frag.append(n);
    }

    for (const h of song.hits) {
      const foot = h.limb === 'LF' || h.limb === 'RF';
      const el = document.createElement(foot || notes ? 'span' : 'button');
      el.className = `note ${foot ? 'foot' : h.limb.toLowerCase()}`;
      el.textContent = foot ? (h.drum === 'kick' ? 'K' : 'H') : h.limb;
      el.style.left = `${h.beat * this.beatW + stepW / 2}px`;
      el.style.top = `${HEAD_H + rowOf.get(h.drum)! * ROW_H + ROW_H / 2}px`;
      if (h.velocity < GHOST) el.classList.add('ghost');
      if (!foot && !notes) {
        el.setAttribute('aria-label', `${DRUM_LABELS[h.drum]}, bar ${Math.floor(h.beat / song.beatsPerBar) + 1}: ${h.limb === 'L' ? 'left' : 'right'} hand. Tap to switch.`);
        el.addEventListener('click', () => {
          h.limb = h.limb === 'L' ? 'R' : 'L';
          el.textContent = h.limb;
          el.className = `note ${h.limb.toLowerCase()}${h.velocity < GHOST ? ' ghost' : ''}`;
          this.onChange();
        });
      }
      frag.append(el);
    }
    if (notes) {
      lane.classList.add('tappable');
      lane.addEventListener('click', (e) => {
        if (e.target instanceof HTMLButtonElement) return;
        const r = lane.getBoundingClientRect();
        const row = Math.floor((e.clientY - r.top - HEAD_H) / ROW_H);
        if (rows[row]) this.toggle(rows[row], (e.clientX - r.left) / this.beatW);
      });
    }
    lane.append(frag, this.playhead);
    this.body.append(labels, lane);
    this.scroller.scrollLeft = left * this.beatW;
    this.syncStrip();
    this.onState();
  }

  /** Add a note at the tapped square, or remove the one that is there. On the snare, a ghost note comes in between. */
  private toggle(drum: DrumId, beat: number) {
    const song = this.song!;
    const step = Math.floor(beat * this.steps + 1e-6);
    // Notes are drawn from their own start, so one between two grid lines is found by where it shows
    const hit = song.hits.find((h) => h.drum === drum && Math.abs(h.beat - step / this.steps) < 0.5 / this.steps - SAME);
    this.remember();
    if (hit?.drum === 'snare' && hit.velocity >= GHOST) hit.velocity = 0.4;
    else if (hit) song.hits.splice(song.hits.indexOf(hit), 1);
    else {
      const added: Hit = { beat: step / this.steps, drum, limb: 'R', velocity: 0.8 };
      song.hits.push(added);
      song.hits.sort((a, b) => a.beat - b.beat);
      added.limb = suggestedLimb(song, added);
    }
    this.bar = Math.min(song.bars - 1, Math.floor(step / this.steps / song.beatsPerBar + 1e-6));
    this.changed();
  }

  select(bar: number, scroll = false) {
    if (!this.song) return;
    this.bar = Math.max(0, Math.min(this.song.bars - 1, bar));
    this.render(this.song);
    if (scroll) {
      this.userScrollUntil = performance.now() + 2500;
      this.scroller.scrollLeft = this.bar * this.song.beatsPerBar * this.beatW;
    }
  }

  /** Go to the next bar that needs checking after the selected one. */
  nextCheck() {
    const list = this.song?.check ?? [];
    const next = list.find((b) => b > this.bar) ?? list[0];
    if (next !== undefined) this.select(next, true);
  }

  markChecked() {
    this.remember();
    this.song!.check = this.song!.check?.filter((b) => b !== this.bar);
    this.changed();
  }

  copyPrevious() {
    const song = this.song!;
    if (!this.bar) return;
    const len = song.beatsPerBar, from = (this.bar - 1) * len, to = this.bar * len;
    this.remember();
    song.hits = song.hits.filter((h) => !within(h, to, len));
    song.hits.push(...song.hits.filter((h) => within(h, from, len)).map((h) => ({ ...h, beat: tidy(h.beat + len) })));
    song.check = song.check?.filter((b) => b !== this.bar);
    this.changed();
  }

  /** Insert an empty bar after the selected one. */
  addBar() {
    const song = this.song!;
    const len = song.beatsPerBar, at = (this.bar + 1) * len;
    this.remember();
    for (const h of song.hits) if (h.beat >= at - SAME) h.beat = tidy(h.beat + len);
    song.check = song.check?.map((b) => (b > this.bar ? b + 1 : b));
    this.photo?.rows.splice(this.bar + 1, 0, this.photo.rows[this.bar]);
    song.bars++;
    this.bar++;
    this.changed();
  }

  deleteBar() {
    const song = this.song!;
    if (song.bars < 2) return;
    const len = song.beatsPerBar, at = this.bar * len;
    this.remember();
    song.hits = song.hits.filter((h) => !within(h, at, len));
    for (const h of song.hits) if (h.beat > at) h.beat = tidy(h.beat - len);
    song.check = song.check?.filter((b) => b !== this.bar).map((b) => (b > this.bar ? b - 1 : b));
    this.photo?.rows.splice(this.bar, 1);
    song.bars--;
    this.bar = Math.min(this.bar, song.bars - 1);
    this.changed();
  }

  undo() {
    const last = this.undoStack.pop();
    if (!last || !this.song) return;
    const { rows, bar, ...state } = JSON.parse(last);
    Object.assign(this.song, state);
    if (this.photo && rows) this.photo.rows = rows;
    this.bar = bar;
    this.changed();
  }

  private remember() {
    const { hits, bars, check } = this.song!;
    this.undoStack.push(JSON.stringify({ hits, bars, check: check ?? [], rows: this.photo?.rows, bar: this.bar }));
    if (this.undoStack.length > 100) this.undoStack.shift();
  }

  private changed() {
    this.song!.hits.sort((a, b) => a.beat - b.beat);
    this.render(this.song!);
    this.onChange();
  }

  /** Keep the photo on the row, and the part of the row, that the grid shows. */
  private syncStrip(force = false) {
    if (!this.photo || !this.song) return;
    const barW = this.song.beatsPerBar * this.beatW;
    const bar = Math.max(0, Math.min(this.song.bars - 1, Math.floor((this.scroller.scrollLeft + barW * 0.4) / barW)));
    const { rows, urls } = this.photo;
    const row = rows[bar] ?? urls.length;
    const key = `${row}:${bar}`;
    if (key === this.stripKey && !force) return;
    this.stripKey = key;
    const url = urls[row - 1];
    if (url && this.stripImg.src !== url) this.stripImg.src = url;
    // Repeats play a printed row more than once, so count bars in this pass only
    let first = bar, last = bar;
    while (rows[first - 1] === row) first--;
    while (rows[last + 1] === row) last++;
    this.strip.scrollLeft = this.stripImg.offsetWidth * ((bar - first) / (last - first + 1)) - 10;
  }

  /** Move the playhead; while playing, keep it in view. No beat hides it. */
  update(beat: number | null, playing: boolean) {
    if (!this.song || this.root.hidden) return;
    this.playhead.hidden = beat === null;
    if (beat === null) return;
    const L = this.song.bars * this.song.beatsPerBar;
    const local = ((beat % L) + L) % L;
    const x = local * this.beatW;
    this.playhead.style.transform = `translateX(${x}px)`;
    if (!playing || performance.now() < this.userScrollUntil) return;
    const view = this.scroller.clientWidth - this.labelW;
    const left = this.scroller.scrollLeft;
    if (x < left + view * 0.1 || x > left + view * 0.75) this.scroller.scrollLeft = Math.max(0, x - view * 0.25);
  }
}

/** Hand for a note added by tapping, leaving the hands of all other notes alone. */
function suggestedLimb(song: Song, added: Hit) {
  const together = song.hits.filter((h) => h !== added && Math.abs(h.beat - added.beat) < SAME && (h.limb === 'L' || h.limb === 'R'));
  const copy = { ...song, hits: song.hits.map((h) => ({ ...h })) };
  const mine = copy.hits[song.hits.indexOf(added)];
  suggestStickings(copy);
  if ((mine.limb === 'L' || mine.limb === 'R') && together.length === 1) return together[0].limb === 'R' ? 'L' : 'R';
  return mine.limb;
}

function within(h: Hit, start: number, len: number) {
  return h.beat >= start - SAME && h.beat < start + len - SAME;
}
function tidy(x: number) {
  return Math.round(x * 1e6) / 1e6;
}
