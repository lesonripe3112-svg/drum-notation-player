// Playing the drums with the letters and numbers of a computer keyboard.
// Keys go by their place on the keyboard, so typing in another language does not matter.

import type { SoundId } from './sounds';

export type KeyMap = Record<string, SoundId>;

/** Left hand on the hi-hat and snare, right hand on the toms, thumbs on the bass drum. */
export const USUAL_KEYS: Readonly<KeyMap> = {
  KeyV: 'kick', KeyB: 'kick',
  KeyF: 'snare', KeyG: 'snare', KeyH: 'crossStick',
  KeyD: 'hihat', KeyS: 'hihatOpen', KeyA: 'hihatPedal',
  KeyJ: 'tom1', KeyK: 'tom2', KeyL: 'floorTom',
  KeyE: 'crash', KeyU: 'crash2', KeyI: 'ride', KeyO: 'rideBell',
};

const SIGNS: Record<string, string> = {
  Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\', BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Backquote: '`',
};

/** What is printed on the key, or null for keys that cannot play a drum, such as space and the arrows. */
export function keyName(code: string): string | null {
  const plain = /^(?:Key([A-Z])|Digit(\d))$/.exec(code);
  if (plain) return plain[1] ?? plain[2];
  const pad = /^Numpad(\d)$/.exec(code);
  return pad ? `Num ${pad[1]}` : (SIGNS[code] ?? null);
}

export const keysOf = (keys: KeyMap, sound: SoundId) => Object.keys(keys).filter((code) => keys[code] === sound);

/** Gives a drum one new key instead of the ones it had. A key plays one drum, so another drum may lose it. */
export function changeKey(keys: KeyMap, sound: SoundId, code: string): KeyMap {
  const others = Object.entries(keys).filter(([c, s]) => s !== sound && c !== code);
  return { ...Object.fromEntries(others), [code]: sound };
}
