// The menu with the volume slider. The volume is remembered on this device.

import type { DrumSampler } from './audio';

const KEY = 'drumPlayer.volume.v1';

/** Percent, 0 to 100. */
function loadVolume(): number {
  try {
    const saved = parseInt(localStorage.getItem(KEY) ?? '', 10);
    return saved >= 0 && saved <= 100 ? saved : 100;
  } catch {
    return 100;
  }
}

export class VolumeMenu {
  constructor(private menu: HTMLElement, private button: HTMLButtonElement, kit: DrumSampler, heard: () => DrumSampler, isPlaying: () => boolean) {
    const slider = menu.querySelector('input')!, text = menu.querySelector('output')!;
    const apply = () => {
      text.textContent = slider.value === '0' ? 'Muted' : `${slider.value}%`;
      kit.setVolume(Number(slider.value) / 100);
    };
    slider.value = String(loadVolume());
    apply();
    slider.addEventListener('input', apply);
    slider.addEventListener('change', async () => {
      try {
        localStorage.setItem(KEY, slider.value);
      } catch {
        /* it then lasts until the page closes */
      }
      // One hit to hear the new volume, unless a song is playing
      const now = heard();
      await now.unlock();
      if (!isPlaying()) now.play('snare', now.ctx.currentTime, 0.9);
    });
    button.addEventListener('click', () => this.open(!this.isOpen));
    document.addEventListener('pointerdown', (e) => {
      const at = e.target as Element;
      // The play and tempo controls can be used while it is open
      if (!menu.contains(at) && !at.closest('footer.bar')) this.open(false);
    });
  }

  get isOpen() {
    return !this.menu.hidden;
  }

  open(open: boolean) {
    this.menu.hidden = !open;
    this.button.setAttribute('aria-expanded', String(open));
  }
}
