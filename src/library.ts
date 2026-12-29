// Imported songs are kept in this browser's local storage, so they stay on the
// device between visits without any account.

import type { DrumId, Hit, Limb, Song, SongKind } from './song';

const KEY = 'drumPlayer.songs.v1';
/** Saved songs refer to these by number: only add new ones at the end. */
const DRUMS: DrumId[] = ['kick', 'snare', 'hihat', 'hihatOpen', 'hihatPedal', 'tom1', 'tom2', 'floorTom', 'crash', 'ride', 'crossStick', 'rideBell'];
const LIMBS: Limb[] = ['L', 'R', 'LF', 'RF'];

interface Stored {
  id: string;
  title: string;
  /** Missing on songs saved before there were kinds; those are grooves. */
  kind?: SongKind;
  bpm: number;
  beatsPerBar: number;
  bars: number;
  /** [beat, drum index, limb index, velocity 0..100] */
  hits: [number, number, number, number][];
  /** Bars still to be checked against the photo. */
  check?: number[];
}

function pack(song: Song & { id: string }): Stored {
  return {
    id: song.id,
    title: song.title,
    ...(song.kind ? { kind: song.kind } : {}),
    bpm: song.bpm,
    beatsPerBar: song.beatsPerBar,
    bars: song.bars,
    hits: song.hits.map((h) => [h.beat, DRUMS.indexOf(h.drum), LIMBS.indexOf(h.limb), Math.round(h.velocity * 100)]),
    ...(song.check?.length ? { check: song.check } : {}),
  };
}

function unpack(s: Stored): Song {
  const hits: Hit[] = s.hits
    .filter(([, d, l]) => DRUMS[d] && LIMBS[l])
    .map(([beat, d, l, v]) => ({ beat, drum: DRUMS[d], limb: LIMBS[l], velocity: v / 100 }));
  return { id: s.id, title: s.title, kind: s.kind, bpm: s.bpm, beatsPerBar: s.beatsPerBar, bars: s.bars, hits, check: s.check };
}

function readAll(): Stored[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as Stored[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function writeAll(list: Stored[]) {
  localStorage.setItem(KEY, JSON.stringify(list));
}

export function loadLibrary(): Song[] {
  return readAll().map(unpack);
}

/** Adds or updates a song. Returns false if the browser refused to store it (e.g. storage full). */
export function saveSong(song: Song): boolean {
  if (!song.id) song.id = `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const list = readAll();
  const packed = pack(song as Song & { id: string });
  const i = list.findIndex((s) => s.id === song.id);
  if (i >= 0) list[i] = packed;
  else list.push(packed);
  try {
    writeAll(list);
    return true;
  } catch {
    return false;
  }
}

export function deleteSong(id: string) {
  try {
    writeAll(readAll().filter((s) => s.id !== id));
  } catch {
    /* ignore */
  }
}
