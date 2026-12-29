import { expect, it } from 'vitest';
import { changeKey, keyName, keysOf, USUAL_KEYS } from './keys';
import { MIX, type SoundId } from './sounds';

it('has a key for every drum', () => {
  for (const sound of Object.keys(MIX) as SoundId[]) expect(keysOf(USUAL_KEYS, sound).length).toBeGreaterThan(0);
});
it('leaves the keys of the player alone', () => {
  expect(['Space', 'ArrowUp', 'Escape', 'Enter', 'Tab', 'ShiftLeft'].map(keyName)).toEqual([null, null, null, null, null, null]);
  expect([keyName('KeyF'), keyName('Digit4'), keyName('Numpad7')]).toEqual(['F', '4', 'Num 7']);
});
it('moves a key from one drum to another', () => {
  const keys = changeKey(USUAL_KEYS, 'kick', 'KeyD');
  expect(keysOf(keys, 'kick')).toEqual(['KeyD']);
  expect(keysOf(keys, 'hihat')).toEqual([]);
  expect(keysOf(USUAL_KEYS, 'hihat')).toEqual(['KeyD']);
});
