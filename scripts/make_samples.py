#!/usr/bin/env python3
"""Builds src/samples/ from the AVL Drumkits recordings.

The recordings are in the Debian/Ubuntu package avldrums.lv2-soundfont:

    apt-get download avldrums.lv2-soundfont && dpkg -x avldrums*.deb avl
    python3 scripts/make_samples.py avl/usr/share/sounds/sf2

Needs numpy, and ffmpeg with libmp3lame. Each sound is cut to its start, cleaned
of rumble below the instrument, faded out and saved as a mono MP3 with its peak
just under full scale. levels.json keeps how loud each file then is (dB, over
the first 50 ms), so the player can set the loudness of every hit exactly.
"""
import json
import struct
import subprocess
import sys
from pathlib import Path

import numpy as np

RATE = 44100
OUT = Path(__file__).resolve().parent.parent / 'src' / 'samples'
ZEPPELIN, BLONDE = 'Red_Zeppelin_4_LV2', 'Blonde_Bop_LV2'

# name: (kit, recording, seconds kept, high-pass in Hz, MP3 kbit/s)
SOUNDS = {
    'kick': (ZEPPELIN, '36-Kick', 0.9, 28, 96),
    'snare': (ZEPPELIN, '38-Snare', 0.7, 70, 128),
    'crossStick': (ZEPPELIN, '37-Sidestick', 0.5, 90, 128),
    'tom': (ZEPPELIN, '45-Tom', 1.1, 60, 96),
    'floorTom': (ZEPPELIN, '41-FloorTom', 1.8, 40, 96),
    'hihat': (BLONDE, '42-HatClosed', 0.6, 180, 128),
    'hihatOpen': (BLONDE, '46-HatSemi', 2.6, 180, 128),
    'hihatPedal': (BLONDE, '44-HatPedal', 0.45, 150, 128),
    'crash': (BLONDE, '49-Crash1', 4.0, 150, 112),
    'crash2': (BLONDE, '57-Crash2', 4.0, 150, 112),
    'ride': (BLONDE, '51-RideTip', 3.0, 180, 128),
    'rideBell': (BLONDE, '53-RideBell', 2.8, 180, 128),
}


def read_sf2(path):
    """All recordings in a SoundFont, by name."""
    data = path.read_bytes()
    chunks = {}

    def walk(at, end):
        while at + 8 <= end:
            tag, size = data[at:at + 4], struct.unpack('<I', data[at + 4:at + 8])[0]
            if tag in (b'RIFF', b'LIST'):
                walk(at + 12, at + 8 + size)
            else:
                chunks[tag] = (at + 8, size)
            at += 8 + size + (size & 1)

    walk(0, len(data))
    start = chunks[b'smpl'][0]
    at, size = chunks[b'shdr']
    sounds = {}
    for i in range(size // 46):
        name, first, last, _, _, rate, _, _, _, _ = struct.unpack('<20sIIIIIBbHH', data[at + i * 46:at + i * 46 + 46])
        name = name.split(b'\0')[0].decode('latin1').strip()
        if last > first and rate == RATE:
            sounds[name] = np.frombuffer(data, '<i2', last - first, start + 2 * first) / 32768
    return sounds


def high_pass(x, hz):
    """Cuts below hz without shifting anything in time."""
    size = 1 << int(np.ceil(np.log2(len(x) + RATE)))
    f = np.fft.rfftfreq(size, 1 / RATE)
    keep = 1 / np.sqrt(1 + (hz / np.maximum(f, 1e-3)) ** 6)
    return np.fft.irfft(np.fft.rfft(x, size) * keep, size)[:len(x)]


def onset(x):
    return int(np.argmax(np.abs(x) > 0.1 * np.abs(x).max()))


def main(folder):
    kits = {k: read_sf2(Path(folder) / f'{k}.sf2') for k in (ZEPPELIN, BLONDE)}
    levels = {}
    for old in OUT.glob('*.mp3'):
        old.unlink()
    for name, (kit, recording, seconds, hz, kbps) in SOUNDS.items():
        levels[name] = []
        for layer in range(1, 6):
            x = high_pass(kits[kit][f'{recording}-0{layer}'], hz)
            at = onset(x)
            x = x[max(0, at - 44):][:int(seconds * RATE)]  # keep 1 ms before the hit
            x[:22] *= np.linspace(0, 1, len(x[:22]))
            fade = int(len(x) * 0.4)
            x[-fade:] *= np.cos(np.linspace(0, np.pi / 2, fade)) ** 2
            x *= 0.84 / np.abs(x).max()
            at = onset(x)
            levels[name].append(round(float(10 * np.log10(np.mean(x[at:at + RATE // 20] ** 2))), 1))
            subprocess.run(
                ['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '1', '-i', '-',
                 '-c:a', 'libmp3lame', '-b:a', f'{kbps}k', '-map_metadata', '-1', str(OUT / f'{name}-{layer}.mp3')],
                input=x.astype('<f4').tobytes(), check=True)
    (OUT / 'levels.json').write_text('{\n' + ',\n'.join(f'  "{k}": {json.dumps(v)}' for k, v in levels.items()) + '\n}\n')


if __name__ == '__main__':
    main(sys.argv[1])
