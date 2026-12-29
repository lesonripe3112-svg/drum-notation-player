// The bottom bar as a drawer: pull it down to see the whole kit, tap the
// handle that stays behind (or pull it up) to bring it back.

/** Finger movement, in pixels, before a touch counts as a pull and not a tap. */
const SLOP = 6;
/** A flick faster than this (pixels per millisecond) decides the direction, however short it is. */
const FLICK = 0.4;

export class Drawer {
  /** 0 = up, 1 = down, and between while it is pulled. */
  private at = 0;
  private down = false;
  private drag: { id: number; y: number; from: number; pulling: boolean; lastY: number; lastT: number; speed: number } | null = null;
  private pulled = false;

  /** `onMove` gets the height in pixels that the bar still covers, and how far down it is going, 0 or 1. */
  constructor(private bar: HTMLElement, private grip: HTMLButtonElement, private onMove: (covered: number, down: number) => void) {
    new ResizeObserver(() => this.place()).observe(bar);
    bar.addEventListener('pointerdown', (e) => this.start(e));
    bar.addEventListener('pointermove', (e) => this.move(e));
    bar.addEventListener('pointerup', (e) => this.end(e));
    bar.addEventListener('pointercancel', (e) => this.end(e));
    // Letting go after a pull must not press the button under the finger
    bar.addEventListener('click', (e) => {
      if (!this.pulled) return;
      this.pulled = false;
      e.stopPropagation();
      e.preventDefault();
    }, true);
    grip.addEventListener('click', () => this.set(!this.down));
    this.set(false);
  }

  /** Slide all the way down or up. */
  set(down: boolean) {
    this.down = down;
    this.at = down ? 1 : 0;
    this.bar.classList.toggle('down', down);
    this.grip.setAttribute('aria-expanded', String(!down));
    this.grip.setAttribute('aria-label', down ? 'Show the controls' : 'Hide the controls');
    // Hidden buttons must not be reachable with the keyboard
    for (const el of this.bar.children) if (el !== this.grip) (el as HTMLElement).inert = down;
    this.place();
  }

  /** How far the bar can slide: all but the handle, which stays above the phone's own home bar. */
  private get travel() {
    const safe = parseFloat(getComputedStyle(this.bar).scrollPaddingBottom) || 0;
    return Math.max(1, this.bar.offsetHeight - this.grip.offsetHeight - safe);
  }

  private place() {
    const slid = this.at * this.travel;
    this.bar.style.transform = slid ? `translateY(${slid}px)` : '';
    this.bar.style.setProperty('--down', String(this.at));
    this.onMove(this.bar.offsetHeight - slid, this.at);
  }

  private start(e: PointerEvent) {
    this.pulled = false;
    if (this.drag || e.button !== 0 || (e.target as HTMLElement).tagName === 'INPUT') return;
    this.drag = { id: e.pointerId, y: e.clientY, from: this.at, pulling: false, lastY: e.clientY, lastT: e.timeStamp, speed: 0 };
  }

  private move(e: PointerEvent) {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    const moved = e.clientY - d.y;
    if (!d.pulling) {
      if (Math.abs(moved) < SLOP) return;
      d.pulling = true;
      this.bar.setPointerCapture(e.pointerId);
      this.bar.classList.add('pulling');
    }
    const dt = e.timeStamp - d.lastT;
    if (dt > 0) d.speed = d.speed * 0.4 + ((e.clientY - d.lastY) / dt) * 0.6;
    d.lastY = e.clientY;
    d.lastT = e.timeStamp;
    this.at = Math.min(1, Math.max(0, d.from + moved / this.travel));
    this.place();
  }

  private end(e: PointerEvent) {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    this.drag = null;
    if (!d.pulling) return;
    this.pulled = true;
    setTimeout(() => (this.pulled = false), 50); // touchscreens send no click after a pull
    this.bar.classList.remove('pulling');
    // A finger that rested before letting go is not a flick
    const speed = e.timeStamp - d.lastT > 80 ? 0 : d.speed;
    this.set(Math.abs(speed) > FLICK ? speed > 0 : Math.abs(this.at - d.from) > 0.3 ? this.at > d.from : this.down);
  }
}
