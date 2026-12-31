// The "Keys and pads" menu of the Play live tab: plays the drums with the computer keyboard or a MIDI device,
// and sets which drum each key and pad plays.

import { changeKey, keyName, keysOf, USUAL_KEYS, type KeyMap } from './keys';
import { MidiInput, soundForNote, type MidiProblem, type PadMap } from './midiInput';
import { insideClaude } from './reader';
import { DRUM_LABELS } from './song';
import type { SoundId } from './sounds';

const KEY = 'drumPlayer.live.v1';
const LABELS: Record<SoundId, string> = { ...DRUM_LABELS, crash: 'Left crash', crash2: 'Right crash' };

interface Saved {
  /** Connect again when the app is opened. */
  on: boolean;
  pads: PadMap;
  keys: KeyMap;
}

/** How hard a key hits, and with Shift held down, for ghost notes. */
const KEY_VELOCITY = 0.88;
const SOFT_KEY_VELOCITY = 0.4;

function load(): Saved {
  const saved: Saved = { on: false, pads: {}, keys: { ...USUAL_KEYS } };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved> | null;
    saved.on = raw?.on === true;
    for (const [note, sound] of Object.entries(raw?.pads ?? {})) if (sound in LABELS) saved.pads[Number(note)] = sound;
    if (raw?.keys) saved.keys = Object.fromEntries(Object.entries(raw.keys).filter(([code, sound]) => keyName(code) && sound in LABELS));
  } catch {
    /* start with the usual pads */
  }
  return saved;
}

const PROBLEMS: Record<MidiProblem, string> = {
  unsupported: 'This browser cannot use MIDI devices. Use Chrome or Edge on a computer, or Chrome on an Android phone. No iPhone or iPad browser can do it.',
  refused: 'The browser did not allow MIDI devices. Allow them in the site settings, next to the web address, then try again.',
  failed: 'The MIDI devices could not be opened. Close other music apps that may be using them, then try again.',
};

interface Actions {
  /** Turns the sound on. Must run inside a tap. */
  unlock(): Promise<void>;
  play(sound: SoundId, velocity: number, fromKey?: boolean): void;
  /** Seconds from the app to the speakers, as far as the browser knows. */
  soundDelay(): number;
  /** Whether hits should sound now. */
  active(): boolean;
  toast(text: string, error?: boolean): void;
}

export class LiveMenu {
  private saved = load();
  private midi = new MidiInput((note, velocity, time) => this.hit(note, velocity, time), () => this.devicesChanged());
  private problem: MidiProblem | null = null;
  private told = new Set<number>();
  /** The drum that gets the next key or pad. */
  private changing: SoundId | null = null;
  /** Phones have no keyboard, so there the keys are only listed once one is used. */
  private hasKeyboard = matchMedia('(any-pointer: fine)').matches;
  private status: HTMLElement;
  private delay: HTMLElement;
  /** How long the last hits waited before the app could play them, in ms. */
  private waits: number[] = [];
  private connectBtn: HTMLButtonElement;
  private inputs: HTMLElement;
  private hint: HTMLElement;
  private resetBtn: HTMLButtonElement;
  private rows = new Map<SoundId, { row: HTMLButtonElement; keys: HTMLElement }>();

  constructor(private menu: HTMLElement, private button: HTMLButtonElement, private actions: Actions) {
    const find = <T extends HTMLElement>(id: string) => menu.querySelector<T>(`#${id}`)!;
    this.status = find('liveStatus');
    this.delay = find('liveDelay');
    this.connectBtn = find('liveConnect');
    this.inputs = find('liveInputs');
    this.hint = find('liveHint');
    this.resetBtn = find('liveReset');
    const list = find('liveDrums');
    for (const [sound, label] of Object.entries(LABELS) as [SoundId, string][]) {
      const row = document.createElement('button'), name = document.createElement('span'), keys = document.createElement('span');
      name.textContent = label;
      keys.className = 'keys';
      row.append(name, keys);
      row.addEventListener('click', () => this.change(this.changing === sound ? null : sound));
      list.append(row);
      this.rows.set(sound, { row, keys });
    }

    button.addEventListener('click', () => this.open(!this.isOpen));
    document.addEventListener('pointerdown', (e) => {
      const at = e.target as Element;
      if (!menu.contains(at) && !at.closest('footer.bar')) this.open(false);
    });
    this.connectBtn.addEventListener('click', () => void (this.midi.connected ? this.disconnect() : this.connect()));
    this.resetBtn.addEventListener('click', () => {
      this.saved.pads = {};
      this.saved.keys = { ...USUAL_KEYS };
      this.save();
      this.change(null);
    });
    // Before all other shortcuts, so that a new key does nothing else
    window.addEventListener('keydown', (e) => this.key(e), true);
    find('liveElsewhere').hidden = !insideClaude();
    this.connectBtn.hidden = insideClaude();
    this.render();
    if (this.saved.on && !insideClaude()) void MidiInput.allowed().then((yes) => (yes ? this.connect(false) : undefined));
  }

  get isOpen() {
    return !this.menu.hidden;
  }

  open(open: boolean) {
    if (!open && this.changing) this.change(null);
    this.menu.hidden = !open;
    this.button.setAttribute('aria-expanded', String(open));
  }

  private async connect(tapped = true) {
    this.connectBtn.disabled = true;
    // Not awaited: the question about MIDI devices has to follow the tap directly
    if (tapped) void this.actions.unlock();
    this.problem = await this.midi.connect();
    this.connectBtn.disabled = false;
    if (!this.problem) {
      this.saved.on = true;
      this.save();
    }
    this.render();
  }

  private disconnect() {
    this.midi.disconnect();
    this.saved.on = false;
    this.save();
    this.render();
  }

  private devicesChanged() {
    const { devices } = this.midi;
    if (!this.isOpen && this.actions.active()) this.actions.toast(devices.length ? `Connected: ${devices.join(', ')}. Hit a pad to play.` : 'The MIDI device was disconnected.');
    this.render();
  }

  /** Waits for a new key or pad for this drum, or stops waiting. */
  private change(sound: SoundId | null) {
    this.changing = sound;
    this.render();
  }

  private key(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (this.changing) {
      if (e.key === 'Tab') return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat || e.key === 'Shift') return;
      if (e.key === 'Escape') return this.change(null);
      if (!keyName(e.code)) {
        this.hint.textContent = 'That key cannot play a drum. Press a letter or a number.';
        return;
      }
      this.saved.keys = changeKey(this.saved.keys, this.changing, e.code);
      this.save();
      this.change(null);
    }
    const sound = this.saved.keys[e.code];
    const at = e.target;
    const typing = at instanceof HTMLSelectElement || (at instanceof HTMLInputElement && at.type !== 'range');
    if (!sound || e.repeat || typing || !this.actions.active()) return;
    if (!this.hasKeyboard) {
      this.hasKeyboard = true;
      this.render();
    }
    this.play(sound, e.shiftKey ? SOFT_KEY_VELOCITY : KEY_VELOCITY, e.timeStamp, true);
  }

  private hit(note: number, velocity: number, time: number) {
    if (!this.actions.active()) return;
    if (this.changing) {
      this.saved.pads[note] = this.changing;
      this.save();
      this.change(null);
    }
    const sound = soundForNote(note, this.saved.pads);
    if (sound) this.play(sound, velocity, time);
    else if (this.isOpen) this.hint.textContent = 'That pad has no drum yet. Tap a drum here, then hit the pad again.';
    else if (!this.told.has(note)) {
      this.told.add(note);
      this.actions.toast('That pad has no drum yet. Open "Keys and pads", tap a drum, then hit the pad.');
    }
  }

  private play(sound: SoundId, velocity: number, time: number, fromKey = false) {
    this.actions.play(sound, velocity, fromKey);
    this.waits.push(Math.max(0, performance.now() - time));
    if (this.waits.length > 20) this.waits.shift();
    if (!this.isOpen) return;
    // Show in the list what was played
    const { row } = this.rows.get(sound)!;
    row.classList.remove('played');
    void row.offsetWidth; // starts the flash again
    row.classList.add('played');
    const app = this.waits.reduce((a, b) => a + b) / this.waits.length;
    const out = this.actions.soundDelay() * 1000;
    this.delay.hidden = false;
    this.delay.textContent = `Delay: about ${Math.round(app)} ms in the app${out ? ` and ${Math.round(out)} ms in the computer's sound` : ''}.`;
  }

  private render() {
    const { connected, devices } = this.midi;
    let text = 'You can also connect an electronic drum kit, pads or a MIDI keyboard by USB.';
    if (insideClaude()) text = 'MIDI devices do not work inside Claude. Open the web version in Chrome or Edge:';
    else if (!MidiInput.supported) text = PROBLEMS.unsupported;
    else if (this.problem) text = PROBLEMS[this.problem];
    else if (connected && devices.length) text = `Connected: ${devices.join(', ')}. Hit a pad to play.`;
    else if (connected) text = 'No device found yet. Plug it in and switch it on, and it will show up here.';
    this.status.textContent = text;
    this.connectBtn.textContent = connected ? 'Disconnect' : this.problem ? 'Try again' : 'Connect MIDI device';
    if (!MidiInput.supported) this.connectBtn.hidden = true;
    this.button.classList.toggle('on', connected && devices.length > 0);

    // Without a keyboard or pads there is nothing to list
    this.inputs.hidden = !this.hasKeyboard && !devices.length;
    const either = this.hasKeyboard && devices.length ? 'key or pad' : devices.length ? 'pad' : 'key';
    this.hint.textContent = this.changing
      ? `${LABELS[this.changing]}: ${this.hasKeyboard ? 'press a new key' : ''}${either === 'key or pad' ? ' or ' : ''}${devices.length ? 'hit a pad' : ''}${this.hasKeyboard ? '. Esc cancels.' : '.'}`
      : `${this.hasKeyboard ? 'Press the keys to play, with Shift for soft notes. ' : ''}Tap a drum to change its ${either}.`;
    for (const [sound, { row, keys }] of this.rows) {
      const names = keysOf(this.saved.keys, sound).map((code) => keyName(code)!);
      keys.replaceChildren(...names.map((n) => Object.assign(document.createElement('kbd'), { textContent: n })));
      keys.hidden = !this.hasKeyboard;
      row.setAttribute('aria-pressed', String(this.changing === sound));
    }
  }

  private save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.saved));
    } catch {
      /* it then lasts until the page closes */
    }
  }
}
