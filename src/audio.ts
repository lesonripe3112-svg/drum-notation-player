import { LAYERS, MIX, pickLayer, sourceOf, type RecordingId, type SoundId } from './sounds';

/** The recordings are part of the page, so it also works offline. */
const FILES = import.meta.glob<string>('./samples/*.mp3', { query: '?inline', import: 'default', eager: true });

/** How much of the room is mixed in. */
const ROOM = 0.16;

/** Plays recordings of a real acoustic drum kit (see samples/CREDITS.md). */
export class DrumSampler {
  /** Settles when all recordings can be played. */
  readonly ready: Promise<void>;
  private out: GainNode;
  /** The volume set by the person. It comes last, so the sound itself stays the same. */
  private master: GainNode;
  private inputs = {} as Record<SoundId, AudioNode>;
  private buffers = new Map<string, { buffer: AudioBuffer; start: number }>();
  private lastLayer: Partial<Record<SoundId, number>> = {};
  /** The open hi-hat that is still ringing. */
  private openHat: { gain: GainNode; time: number } | null = null;

  private volume = 1;
  /** The copy for playing live, which keeps the same volume. */
  private liveCopy: DrumSampler | null = null;

  /**
   * A copy for playing live: it answers a hit as fast as the computer can, and
   * uses the recordings that this one has loaded. Songs are planned ahead, so
   * for them a larger, safer sound buffer costs nothing.
   */
  forLive(): DrumSampler {
    return (this.liveCopy ??= new DrumSampler(new AudioContext({ latencyHint: 0 }), this));
  }

  /** `source` is set in the copy for playing live. */
  constructor(readonly ctx: BaseAudioContext = new AudioContext({ latencyHint: 'interactive' }), source?: DrumSampler) {
    const comp = source ? softLimit(ctx) : gentleCompressor(ctx);
    this.out = ctx.createGain();
    this.out.gain.value = 1.35;
    this.master = ctx.createGain();
    this.out.connect(comp.input);
    comp.output.connect(this.master).connect(ctx.destination);

    // The drums were recorded up close; a small room around them puts the kit in one place
    const room = ctx.createConvolver();
    room.buffer = smallRoom(ctx);
    const wet = ctx.createGain();
    wet.gain.value = ROOM;
    room.connect(wet).connect(this.out);
    for (const sound of Object.keys(MIX) as SoundId[]) {
      const pan = ctx.createStereoPanner();
      pan.pan.value = MIX[sound].pan;
      pan.connect(this.out);
      pan.connect(room);
      this.inputs[sound] = pan;
    }
    if (source) {
      this.buffers = source.buffers;
      this.master.gain.value = source.volume ** 2;
    }
    this.ready = source ? source.ready : this.load();
  }

  /** 0 (silent) to 1. */
  setVolume(volume: number) {
    this.volume = volume;
    this.liveCopy?.setVolume(volume);
    // Squared, because ears hear equal steps that way. It glides, so dragging does not crackle.
    this.master.gain.setTargetAtTime(volume * volume, this.ctx.currentTime, 0.015);
  }

  /** Seconds the browser says the sound needs from here to the speakers. */
  get delay(): number {
    return this.ctx instanceof AudioContext ? (this.ctx.baseLatency || 0) + (this.ctx.outputLatency || 0) : 0;
  }

  /** Stops using the sound device until unlock(). */
  rest() {
    if (this.ctx instanceof AudioContext && this.ctx.state === 'running') void this.ctx.suspend();
  }

  async unlock() {
    if (this.ctx instanceof AudioContext && this.ctx.state !== 'running') await this.ctx.resume();
    await this.ready;
  }

  /** Decodes all recordings. It pauses now and then, so the page can draw and react in between. */
  private async load() {
    const files = [...new Set((Object.keys(MIX) as SoundId[]).map((s) => sourceOf(s).file))];
    const loading: Promise<void>[] = [];
    for (const [i, file] of files.entries()) {
      if (i % 4 === 0) await new Promise((next) => setTimeout(next));
      for (let layer = 0; layer < LAYERS; layer++) loading.push(this.decode(file, layer));
    }
    await Promise.all(loading);
  }

  private async decode(file: RecordingId, layer: number) {
    try {
      const buffer = await this.ctx.decodeAudioData(bytes(FILES[`./samples/${file}-${layer + 1}.mp3`]));
      this.buffers.set(`${file}-${layer}`, { buffer, start: hitStart(buffer) });
    } catch (err) {
      console.warn(`Could not load the sound ${file} ${layer + 1}`, err);
    }
  }

  play(sound: SoundId, time: number, velocity = 0.9) {
    const { file, rate } = sourceOf(sound);
    const { layer, gain } = pickLayer(sound, velocity, this.lastLayer[sound]);
    this.lastLayer[sound] = layer;
    const sample = this.buffers.get(`${file}-${layer}`);
    if (!sample) return;
    const at = Math.max(time, this.ctx.currentTime);
    const src = this.ctx.createBufferSource();
    src.buffer = sample.buffer;
    // No two hits of a player are exactly alike
    src.playbackRate.value = rate * (1 + (Math.random() - 0.5) * 0.012);
    const g = this.ctx.createGain();
    g.gain.value = gain * (1 + (Math.random() - 0.5) * 0.12);
    src.connect(g).connect(this.inputs[sound]);
    src.start(at, sample.start);

    // Closing the hi-hat stops the ring of an open one
    if (sound === 'hihat' || sound === 'hihatPedal' || sound === 'hihatOpen') {
      if (this.openHat && this.openHat.time < at) {
        this.openHat.gain.gain.setTargetAtTime(0, at, sound === 'hihatOpen' ? 0.06 : 0.018);
        this.openHat = null;
      }
      if (sound === 'hihatOpen') this.openHat = { gain: g, time: at };
    }
  }
}

function bytes(dataUrl: string): ArrayBuffer {
  const text = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
  return out.buffer;
}

interface Effect {
  input: AudioNode;
  output: AudioNode;
}

/** Gentle, like on a finished recording: it holds the loudest hits together. It delays the sound by 6 ms. */
function gentleCompressor(ctx: BaseAudioContext): Effect {
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -12;
  comp.knee.value = 10;
  comp.ratio.value = 2.5;
  comp.attack.value = 0.008;
  comp.release.value = 0.12;
  return { input: comp, output: comp };
}

/** The compressor also makes everything about this much louder, so live playing gets the same. */
const COMPRESSOR_GAIN = 1.32;
/** Without any delay: leaves the sound alone, and only rounds off peaks that would crackle. */
function softLimit(ctx: BaseAudioContext): Effect {
  const range = 4, knee = 0.75; // peaks up to `range` are rounded, starting at `knee`
  const input = ctx.createGain();
  input.gain.value = COMPRESSOR_GAIN / range;
  const shape = ctx.createWaveShaper();
  const size = 8193;
  shape.curve = Float32Array.from({ length: size }, (_, i) => {
    const x = ((i / (size - 1)) * 2 - 1) * range;
    const over = Math.abs(x) - knee;
    return over <= 0 ? x : Math.sign(x) * (knee + (1 - knee) * Math.tanh(over / (1 - knee)));
  });
  input.connect(shape);
  return { input, output: shape };
}

/** MP3 decoders put a little silence in front, not the same in every browser. Finds the hit, so all notes are on time. */
function hitStart(buffer: AudioBuffer): number {
  const x = buffer.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < x.length; i++) if (x[i] > peak || -x[i] > peak) peak = Math.abs(x[i]);
  let i = 0;
  while (i < x.length && Math.abs(x[i]) <= peak * 0.1) i++;
  return Math.max(0, i / buffer.sampleRate - 0.001);
}

/** Echo of a small, carpeted room: a few early reflections and a short tail that gets darker. */
function smallRoom(ctx: BaseAudioContext): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.round(rate * 0.45);
  const buffer = ctx.createBuffer(2, length, rate);
  // Always the same random numbers, so the room never changes
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let c = 0; c < 2; c++) {
    const x = buffer.getChannelData(c);
    let dark = 0;
    for (let i = Math.round(rate * 0.006); i < length; i++) {
      const t = i / rate;
      const soften = Math.min(0.9, 0.35 + t * 1.6);
      dark = dark * soften + random() * (1 - soften);
      x[i] = dark * Math.exp(-t * 14);
    }
    for (const [ms, size] of c ? [[7.9, 0.5], [13.1, 0.36], [21.7, 0.24]] : [[6.8, 0.5], [14.9, 0.34], [19.3, 0.26]]) x[Math.round((rate * ms) / 1000)] += size;
  }
  return buffer;
}
