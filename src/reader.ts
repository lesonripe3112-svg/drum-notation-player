// Asks Claude to read the notes from pictures of staff rows. This uses the
// `sample` feature that claude.ai gives to published pages; elsewhere (for
// example on a local dev server) it is missing and photos are typed in by hand.

import type { ReadBar } from './notation';

interface Sample {
  json(input: string, options: { images: Blob[]; modelTier: string; signal: AbortSignal }): Promise<unknown>;
  limits(): Promise<{ images?: { maxCount: number } }>;
}
interface ClaudeHost {
  use(name: 'sample'): Promise<Sample | null>;
}

export interface PageInfo {
  title?: string;
  bpm?: number;
  /** Quarter-note beats per bar. */
  beatsPerBar?: number;
  /** Anything the app cannot follow, such as "D.S. al Coda". */
  remarks: string[];
}

export interface ReadResult extends PageInfo {
  bars: ReadBar[];
}

const ROWS_PER_CALL = 5;

async function getSample(): Promise<{ sample: Sample; maxImages: number } | null> {
  const host = (window as unknown as { claude?: ClaudeHost }).claude;
  if (!host?.use) return null;
  try {
    const sample = await host.use('sample');
    const max = sample && (await sample.limits()).images?.maxCount;
    return sample && max ? { sample, maxImages: max } : null;
  } catch {
    return null;
  }
}

/** Whether the page runs inside claude.ai at all. Unlike canRead, this never asks for permission. */
export const insideClaude = () => !!(window as unknown as { claude?: ClaudeHost }).claude?.use;

let ready: ReturnType<typeof getSample> | undefined;
/** Whether this page can read photos here. */
export const canRead = async () => !!(await (ready ??= getSample()));

export async function readRows(
  header: Blob | null,
  rows: Blob[],
  beatsPerBar: number | undefined,
  signal: AbortSignal,
  onProgress: (firstRow: number, lastRow: number) => void,
): Promise<ReadResult> {
  const got = await (ready ??= getSample());
  if (!got) throw { code: 'not_granted' };
  const out: ReadResult = { bars: [], remarks: [], beatsPerBar };
  let key = '';
  for (let i = 0; i < rows.length; ) {
    const extra = i === 0 && header && got.maxImages > 1 ? [header] : [];
    const batch = rows.slice(i, i + Math.min(ROWS_PER_CALL, got.maxImages - extra.length));
    onProgress(i + 1, i + batch.length);
    const reply = await got.sample.json(prompt(batch.length, extra.length > 0, out.beatsPerBar, key), {
      images: [...extra, ...batch], modelTier: 'complex', signal,
    });
    const page = cleanReply(reply, i, batch.length);
    if (i === 0) {
      out.title = page.title;
      out.bpm = page.bpm;
    }
    out.beatsPerBar ??= page.beatsPerBar;
    if (page.key) key = page.key;
    out.bars.push(...page.bars);
    out.remarks.push(...page.remarks);
    i += batch.length;
  }
  return out;
}

export function prompt(rowCount: number, hasHeader: boolean, beatsPerBar: number | undefined, key: string): string {
  return `You are transcribing drum set sheet music from photos. ${
    hasHeader ? 'The first image is the top of the page (title, tempo, maybe a drum key). The other' : 'The'
  } ${rowCount} image(s) are consecutive rows (staves) of music, in order: row 1 to row ${rowCount}. Each image is centred on ONE staff; ignore parts of neighbouring staves at its top or bottom edge.

Copy every bar exactly as printed, left to right. Do not guess a "typical" groove, and do not fix rhythms: if you cannot read a bar well, give your best reading and set "unsure": true.

Drum codes: bd bass drum, sn snare, xs cross-stick (rim click), hh closed hi-hat, ho open hi-hat, hp hi-hat with foot, t1 high tom, t2 middle tom, ft floor tom, cr crash (also china and splash), rd ride, rb ride bell.
Usual places on the five-line staff (a drum key on the page wins over this):
- round note heads: bottom space = bd; third space from the bottom = sn; top space = t1; fourth line from the bottom = t2; second space from the bottom = ft
- x note heads: just above the top line = hh (a small "o" above = ho, "+" = hh); on the top line = rd (a diamond note head there, or the word "bell" = rb); on or above the first ledger line above the staff = cr; below the staff = hp; x on the snare space (cross-stick) = xs
${key ? `Key already found on this page: ${key}\n` : ''}
Write each bar as one or two voices. "up" holds the notes with stems up, "down" the notes with stems down. If all stems go one way, use "up" only. A voice is a list of tokens separated by spaces, in order, rests included, covering the whole bar. Token = value:notes
- value: w whole, h half, q quarter, e eighth, s sixteenth, t thirty-second. Add "." for a dot, and "3" for a triplet note (e3 = eighth-note triplet, s3 = sixteenth triplet or sextuplet note). Look at the number of beams or flags of each note.
- notes: codes joined with "+", or "-" for a rest. Put a ghost note in brackets, (sn), and ">" before an accented note, >sn.
- Leave out grace notes. A note tied to an earlier one is a rest.
Example, a 4/4 rock beat: {"row":1,"up":"e:hh e:hh e:hh+sn e:hh e:hh e:hh e:hh+sn e:hh","down":"q:bd q:- e:bd e:bd q:-"}

${beatsPerBar ? `A full bar lasts ${beatsPerBar} quarter notes.` : 'Read the time signature.'} Check that every voice adds up to a full bar; look again if it does not, and set "unsure": true if it still does not.

Other bar fields, only when they apply: "same":1 for a % sign (repeat the bar before; "same":1 again for the next one) or "same":2 on each of the two bars of a two-bar repeat; "rest":N for N empty bars; "repeatStart":true; "repeatEnd":N on the bar with the closing repeat sign, N = total times played, normally 2; "ending":[1] for bars under a first-ending bracket, [2] for the second; "pickup":true for a short bar before the first full bar.

Reply with only this JSON:
{"title":string or null,"bpm":quarter-note tempo as number or null,"time":"4/4" or null,"key":short note on this page's drum positions if they differ from the usual ones, else "","remarks":[short strings for things not covered above, such as "D.S. al Coda" or a time signature change],"bars":[...]}`;
}

/** Checks the reply field by field: it is outside data, so nothing in it is trusted. */
export function cleanReply(reply: unknown, rowOffset: number, rowCount: number): ReadResult & { key: string } {
  const r = (reply && typeof reply === 'object' ? reply : {}) as Record<string, unknown>;
  const list = Array.isArray(reply) ? reply : Array.isArray(r.bars) ? r.bars : [];
  const bars: ReadBar[] = [];
  let row = 1;
  for (const item of list.slice(0, 400)) {
    if (!item || typeof item !== 'object') continue;
    const b = item as Record<string, unknown>;
    row = Math.min(rowCount, Math.max(row, Math.round(num(b.row) ?? row)));
    const ending = (Array.isArray(b.ending) ? b.ending : [b.ending]).map(num).filter((n): n is number => !!n);
    bars.push({
      row: row + rowOffset,
      up: str(b.up), down: str(b.down),
      same: num(b.same), rest: num(b.rest),
      repeatStart: b.repeatStart === true,
      repeatEnd: b.repeatEnd === true ? 2 : num(b.repeatEnd),
      ending: ending.length ? ending : undefined,
      pickup: b.pickup === true, unsure: b.unsure === true,
    });
  }
  const time = /^(\d{1,2})\/(\d{1,2})$/.exec(str(r.time) ?? '');
  const beats = time ? (Number(time[1]) * 4) / Number(time[2]) : undefined;
  const bpm = num(r.bpm);
  return {
    bars,
    title: str(r.title)?.slice(0, 80),
    bpm: bpm && bpm >= 20 && bpm <= 400 ? Math.round(bpm) : undefined,
    beatsPerBar: beats && beats >= 1 && beats <= 16 ? beats : undefined,
    key: str(r.key)?.slice(0, 500) ?? '',
    remarks: (Array.isArray(r.remarks) ? r.remarks : []).map(str).filter((s): s is string => !!s).map((s) => s.slice(0, 120)).slice(0, 5),
  };
}

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined;
}
function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
}
