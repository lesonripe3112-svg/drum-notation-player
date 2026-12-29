// The "Play live" menu: connects a MIDI device and sets which drum each pad plays.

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
}

function load(): Saved {
  const saved: Saved = { on: false, pads: {} };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved> | null;
    saved.on = raw?.on === true;
    for (const [note, sound] of Object.entries(raw?.pads ?? {})) if (sound in LABELS) saved.pads[Number(note)] = sound;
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
  play(sound: SoundId, velocity: number): void;
  toast(text: string, error?: boolean): void;
}

export class LiveMenu {
  private saved = load();
  private midi = new MidiInput((note, velocity) => this.hit(note, velocity), () => this.devicesChanged());
  private problem: MidiProblem | null = null;
  private lastNote: number | null = null;
  private told = new Set<number>();
  private status: HTMLElement;
  private connectBtn: HTMLButtonElement;
  private pad: HTMLElement;
  private padNote: HTMLElement;
  private padSound: HTMLSelectElement;
  private resetBtn: HTMLButtonElement;

  constructor(private menu: HTMLElement, private button: HTMLButtonElement, private actions: Actions) {
    const find = <T extends HTMLElement>(id: string) => menu.querySelector<T>(`#${id}`)!;
    this.status = find('liveStatus');
    this.connectBtn = find('liveConnect');
    this.pad = find('livePad');
    this.padNote = find('livePadNote');
    this.padSound = find('livePadSound');
    this.resetBtn = find('liveReset');
    this.padSound.append(new Option('No drum', ''));
    for (const [sound, label] of Object.entries(LABELS)) this.padSound.append(new Option(label, sound));
    this.padSound.options[0].disabled = true;

    button.addEventListener('click', () => this.open(!this.isOpen));
    document.addEventListener('pointerdown', (e) => {
      const at = e.target as Element;
      if (!menu.contains(at) && !at.closest('footer.bar')) this.open(false);
    });
    this.connectBtn.addEventListener('click', () => void (this.midi.connected ? this.disconnect() : this.connect()));
    this.padSound.addEventListener('change', () => {
      if (this.lastNote === null) return;
      const sound = this.padSound.value as SoundId;
      this.saved.pads[this.lastNote] = sound;
      this.save();
      this.render();
      this.actions.play(sound, 0.9);
      this.padSound.blur(); // so the space bar plays and pauses again
    });
    this.resetBtn.addEventListener('click', () => {
      this.saved.pads = {};
      this.save();
      this.render();
    });
    find('liveElsewhere').hidden = !insideClaude();
    this.connectBtn.hidden = insideClaude();
    this.render();
    if (this.saved.on && !insideClaude()) void MidiInput.allowed().then((yes) => (yes ? this.connect(false) : undefined));
  }

  get isOpen() {
    return !this.menu.hidden;
  }

  open(open: boolean) {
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
    this.lastNote = null;
    this.saved.on = false;
    this.save();
    this.render();
  }

  private devicesChanged() {
    const { devices } = this.midi;
    if (!this.isOpen) this.actions.toast(devices.length ? `Connected: ${devices.join(', ')}. Hit a pad to play.` : 'The MIDI device was disconnected.');
    this.render();
  }

  private hit(note: number, velocity: number) {
    const sound = soundForNote(note, this.saved.pads);
    if (sound) this.actions.play(sound, velocity);
    else if (!this.isOpen && !this.told.has(note)) {
      this.told.add(note);
      this.actions.toast('That pad has no drum yet. Hit it again with "Play live" open to choose one.');
    }
    // Not while the list is being used, or a second pad would change what is chosen
    if (note !== this.lastNote && document.activeElement !== this.padSound) {
      this.lastNote = note;
      if (this.isOpen) this.render();
    }
  }

  private render() {
    const { connected, devices } = this.midi;
    let text = 'Connect an electronic drum kit, pads or a keyboard by USB, and play the drums here.';
    if (insideClaude()) text = 'MIDI devices do not work inside Claude. Open the web version in Chrome or Edge:';
    else if (!MidiInput.supported) text = PROBLEMS.unsupported;
    else if (this.problem) text = PROBLEMS[this.problem];
    else if (connected && devices.length) text = `Connected: ${devices.join(', ')}. Hit a pad to play.`;
    else if (connected) text = 'No device found yet. Plug it in and switch it on, and it will show up here.';
    this.status.textContent = text;
    this.connectBtn.textContent = connected ? 'Disconnect' : this.problem ? 'Try again' : 'Connect MIDI device';
    if (!MidiInput.supported) this.connectBtn.hidden = true;
    this.button.classList.toggle('on', connected && devices.length > 0);

    this.pad.hidden = this.lastNote === null || !devices.length;
    if (this.lastNote !== null) {
      this.padNote.textContent = `Last pad (note ${this.lastNote})`;
      this.padSound.value = soundForNote(this.lastNote, this.saved.pads) ?? '';
    }
    this.resetBtn.hidden = !connected || !Object.keys(this.saved.pads).length;
  }

  private save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.saved));
    } catch {
      /* it then lasts until the page closes */
    }
  }
}
