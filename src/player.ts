import { DrumSampler } from './audio';
import { assignPieces, type PieceId } from './pieces';
import { songLengthBeats, type Hit, type Song } from './song';
import { soundFor } from './sounds';

/**
 * Sample-accurate transport. Audio is scheduled slightly ahead on the
 * AudioContext clock; visuals read currentBeat() every frame so they stay
 * locked to what you hear.
 */
export class Player {
  readonly kit = new DrumSampler();
  bpm: number;
  loop = true;
  playing = false;
  onEnded: () => void = () => {};

  private current!: Song;
  private pieces!: Map<Hit, PieceId>;
  private starting = false;
  private anchorTime = 0;
  private anchorBeat = 0;
  private scheduledUntil = 0;
  private timer: number | undefined;

  constructor(song: Song) {
    this.song = song;
    this.bpm = song.bpm;
  }

  get song(): Song {
    return this.current;
  }
  /** Set it again after changing its hits. */
  set song(song: Song) {
    this.current = song;
    this.pieces = assignPieces(song.hits);
  }

  get length(): number {
    return songLengthBeats(this.song);
  }

  currentBeat(): number {
    if (!this.playing) return this.anchorBeat;
    return this.anchorBeat + ((this.kit.ctx.currentTime - this.anchorTime) * this.bpm) / 60;
  }

  setSong(song: Song) {
    const wasPlaying = this.playing;
    this.stop();
    this.song = song;
    this.bpm = song.bpm;
    if (wasPlaying) void this.play();
  }

  async play() {
    if (this.playing || this.starting) return;
    this.starting = true;
    try {
      await this.kit.unlock();
    } finally {
      this.starting = false;
    }
    if (!this.loop && this.anchorBeat >= this.length) this.anchorBeat = 0;
    this.anchorTime = this.kit.ctx.currentTime + 0.06;
    this.scheduledUntil = this.anchorBeat;
    this.playing = true;
    this.tick();
    this.timer = window.setInterval(() => this.tick(), 25);
  }

  pause() {
    if (!this.playing) return;
    this.anchorBeat = Math.max(0, this.currentBeat());
    if (this.loop) this.anchorBeat %= this.length;
    this.playing = false;
    window.clearInterval(this.timer);
  }

  stop() {
    this.pause();
    this.anchorBeat = 0;
  }

  setBpm(bpm: number) {
    if (this.playing) {
      const now = this.kit.ctx.currentTime;
      this.anchorBeat = this.currentBeat();
      this.anchorTime = now;
    }
    this.bpm = bpm;
  }

  private timeForBeat(beat: number): number {
    return this.anchorTime + ((beat - this.anchorBeat) * 60) / this.bpm;
  }

  private tick() {
    const L = this.length;
    const from = this.scheduledUntil;
    const to = this.currentBeat() + (0.12 * this.bpm) / 60;
    if (to <= from) return;
    const firstLoop = Math.floor(from / L);
    const lastLoop = this.loop ? Math.floor(to / L) : 0;
    for (let k = firstLoop; k <= lastLoop; k++) {
      for (const hit of this.song.hits) {
        const b = k * L + hit.beat;
        if (b >= from && b < to) this.kit.play(soundFor(hit.drum, this.pieces.get(hit)!), this.timeForBeat(b), hit.velocity);
      }
    }
    this.scheduledUntil = to;
    if (!this.loop && this.currentBeat() >= L) {
      this.stop();
      this.onEnded();
    }
  }
}
