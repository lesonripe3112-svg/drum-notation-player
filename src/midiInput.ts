// Live playing: hits from a MIDI device (electronic drum kit, pads or keyboard),
// through the Web MIDI feature of the browser. Safari and all iPhone browsers lack it.

import { GM_DRUMS } from './midi';
import type { SoundId } from './sounds';

/** Which sound each note plays. Electronic kits use the General MIDI notes, plus a few of their own for edges and rims. */
const KIT_NOTES: Record<number, SoundId> = {
  ...GM_DRUMS,
  22: 'hihat', 26: 'hihatOpen', // edge of the hi-hat
  52: 'crash2', 57: 'crash2',
  58: 'floorTom', // rim
};

export type PadMap = Record<number, SoundId>;

export const soundForNote = (note: number, own: PadMap): SoundId | undefined => own[note] ?? KIT_NOTES[note];

/** The note and strength (0..1) of a hit, or null for any other message, such as letting go of a key. */
export function readHit(data: ArrayLike<number>): { note: number; velocity: number } | null {
  if (data.length < 3 || (data[0] & 0xf0) !== 0x90 || data[2] === 0) return null;
  return { note: data[1], velocity: Math.max(0.15, data[2] / 127) };
}

/** Why the devices cannot be used. */
export type MidiProblem = 'unsupported' | 'refused' | 'failed';

export class MidiInput {
  private access: MIDIAccess | null = null;
  /** Names of the devices that are plugged in. */
  devices: string[] = [];

  constructor(private onHit: (note: number, velocity: number, time: number) => void, private onDevices: () => void) {}

  static get supported() {
    return 'requestMIDIAccess' in navigator;
  }
  get connected() {
    return !!this.access;
  }

  /** True when the browser would connect without asking. */
  static async allowed(): Promise<boolean> {
    if (!MidiInput.supported) return false;
    try {
      return (await navigator.permissions.query({ name: 'midi' as PermissionName })).state === 'granted';
    } catch {
      return false;
    }
  }

  /** Asks for permission if needed, then listens to every device, also ones plugged in later. */
  async connect(): Promise<MidiProblem | null> {
    if (!MidiInput.supported) return 'unsupported';
    if (this.access) return null;
    try {
      this.access = await navigator.requestMIDIAccess();
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      return name === 'NotAllowedError' || name === 'SecurityError' ? 'refused' : 'failed';
    }
    this.access.onstatechange = () => this.listen();
    this.listen();
    return null;
  }

  disconnect() {
    if (!this.access) return;
    this.access.onstatechange = null;
    for (const input of this.access.inputs.values()) {
      input.onmidimessage = null;
      void input.close();
    }
    this.access = null;
    this.devices = [];
  }

  private listen() {
    // "Midi Through" is not a device: Linux and Android computers always have it
    const inputs = [...this.access!.inputs.values()].filter((i) => i.state === 'connected' && !/^midi through/i.test(i.name ?? ''));
    for (const input of inputs) {
      input.onmidimessage = (e) => {
        const hit = e.data && readHit(e.data);
        if (hit) this.onHit(hit.note, hit.velocity, e.timeStamp);
      };
    }
    const devices = inputs.map((i) => i.name || 'MIDI device');
    if (devices.join('\n') === this.devices.join('\n')) return;
    this.devices = devices;
    this.onDevices();
  }
}
