import { describe, expect, it } from 'vitest';
import { parseVoice, playOrder, songFromBars } from './notation';
import { cleanReply } from './reader';

const info = { title: 't', bpm: 100, beatsPerBar: 4 };

describe('parseVoice', () => {
  it('works out timing from note values', () => {
    // One bar: 16ths, with a pair of 32nds in beat 2
    const v = parseVoice('s:hh s:hh s:bd s:t1 s:>sn t:t1 t:t1 s:t1 s:sn s:bd s:t1 s:ft s:bd s:>sn s:t1 s:ft s:ft');
    expect(v.ok).toBe(true);
    expect(v.length).toBe(4);
    expect(v.hits.map((h) => h.at)).toEqual([0, 0.25, 0.5, 0.75, 1, 1.25, 1.375, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3, 3.25, 3.5, 3.75]);
    expect(v.hits[4]).toMatchObject({ drum: 'snare', velocity: 1 });
  });
  it('reads cross sticks and the ride bell', () => {
    expect(parseVoice('q:rb+bd q:rd+xs h:-').hits.map((h) => h.drum)).toEqual(['rideBell', 'kick', 'ride', 'crossStick']);
  });
  it('handles dots, triplets, rests and ghosts', () => {
    const v = parseVoice('e.:hh+bd s:(sn) e3:t1 e3:t1 e3:t1 h:-');
    expect(v.length).toBe(4);
    expect(v.hits.find((h) => h.drum === 'snare')).toMatchObject({ at: 0.75, velocity: 0.4 });
  });
  it('reports what it cannot read', () => {
    expect(parseVoice('q:zz q:sn').ok).toBe(false);
    expect(parseVoice('banana').ok).toBe(false);
  });
});

describe('playOrder', () => {
  it('plays straight through', () => expect(playOrder([{}, {}])).toEqual([0, 1]));
  it('repeats from the start sign', () =>
    expect(playOrder([{}, { repeatStart: true }, { repeatEnd: 2 }, {}])).toEqual([0, 1, 2, 1, 2, 3]));
  it('follows first and second endings', () =>
    expect(playOrder([{}, { ending: [1], repeatEnd: 2 }, { ending: [2] }, {}])).toEqual([0, 1, 0, 2, 3]));
  it('handles two repeated sections in a row', () =>
    expect(playOrder([{ repeatEnd: 2 }, { repeatEnd: 3 }])).toEqual([0, 0, 1, 1, 1]));
  it('repeats again after endings', () =>
    expect(playOrder([{}, { ending: [1], repeatEnd: 2 }, { ending: [2] }, {}, { repeatEnd: 2 }])).toEqual([0, 1, 0, 2, 3, 4, 3, 4]));
});

describe('songFromBars', () => {
  it('merges voices and flags bars that do not add up', () => {
    const { song, rows } = songFromBars(
      [{ row: 1, up: 'q:hh q:hh+sn q:hh q:hh+sn', down: 'h:bd h:bd' }, { row: 2, up: 'q:sn q:sn q:sn' }],
      info,
    );
    expect(song.bars).toBe(2);
    expect(song.check).toEqual([1]);
    expect(rows).toEqual([1, 2]);
    expect(song.hits.filter((h) => h.drum === 'kick').map((h) => [h.beat, h.limb])).toEqual([[0, 'RF'], [2, 'RF']]);
  });
  it('fills in % bars, long rests and pickups', () => {
    const { song } = songFromBars([{ row: 1, up: 'q:sn', pickup: true }, { row: 1, up: 'w:bd' }, { row: 1, same: 1 }, { row: 1, rest: 2 }], info);
    expect(song.bars).toBe(5);
    expect(song.hits.map((h) => h.beat)).toEqual([3, 4, 8]);
    expect(song.check).toEqual([]);
  });
  it('fills in two-bar repeats', () => {
    const { song } = songFromBars([{ row: 1, up: 'w:bd' }, { row: 1, up: 'w:sn' }, { row: 1, same: 2 }, { row: 1, same: 2 }], info);
    expect(song.hits.map((h) => h.drum)).toEqual(['kick', 'snare', 'kick', 'snare']);
  });
});

describe('cleanReply', () => {
  it('drops anything that is not the expected type', () => {
    const r = cleanReply({ title: 5, bpm: 'x', time: '6/8', bars: [null, 'x', { row: 9, up: 3, repeatEnd: true }], remarks: 'no' }, 2, 3);
    expect(r).toMatchObject({ title: undefined, bpm: undefined, beatsPerBar: 3, remarks: [] });
    expect(r.bars).toHaveLength(1);
    expect(r.bars[0]).toMatchObject({ row: 5, up: undefined, repeatEnd: 2 });
  });
});
