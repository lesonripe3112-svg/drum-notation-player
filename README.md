# Drum Notation Player

This project helps new drummers to visualize hard and complex beats.

A personal practice tool: a rotatable 3D drum kit that plays drum grooves with sound and shows which stick (Left or Right) hits which drum, in time. Works on phones and computers.

## Status
Step 1: 3D kit, drum sounds, L/R stick animation, built-in grooves, play/pause, tempo and loop.

Step 2: import standard MIDI files (General MIDI drum map, channel 10) with "+ Import" or by dropping a file on the page. Stickings are suggested automatically; "Edit" opens a step grid where tapping a note flips it between L and R. Imported songs and your edits are saved in the browser on that device.

Step 3: import from a photo of sheet music ("+ Import", then "Photo of sheet music"). The app straightens the picture and finds each row of music, Claude reads the notes, and the app works out the timing and follows repeats. Bars that do not add up are marked in yellow. The "Notes" editor adds and removes notes and bars next to the picture, and can also write a song from scratch.

Reading photos uses the `sample` feature of claude.ai artifacts (the artifact declares `{"sample": {"images": true}}`) and the viewer's own Claude usage. On GitHub Pages or a local dev server there is no Claude, so photos can only be typed in by hand.

"↓ MIDI" downloads the song that is open as a standard MIDI file, with your edits and the song's own tempo (not the practice tempo of the slider). MIDI has no place for sticking, so L/R choices are not in the file. The published page can only save files through the `downloads` feature of claude.ai artifacts (declared as `{"downloads": true}`), which does not take `.mid`, so there the file comes in a `.zip`.

Beats are sorted into grooves, fills and chops. Grooves and chops play as written and loop. Each bar of a fill comes after three bars of a normal groove, so it ends a phrase of four bars. The phrase starts with a crash and bass drum. New and imported songs get the type that is showing; change it with "Type" in the editor. The added groove bars are not part of the song, so they are not in the editor or the MIDI file.

The sounds are recordings of real acoustic drums, each at five strengths, so ghost notes are soft hits and not loud ones turned down. Cross stick, open, closed and foot hi-hat, ride and ride bell are separate sounds. In the editor, tap a snare note again to make it a ghost note. "♪ Volume" sets the volume, which is kept on the device. The recordings come from the AVL Drumkits by Glen MacArthur and are licensed CC BY-SA 3.0; see `src/samples/CREDITS.md`.

The app has two tabs. "Play from MIDI" is the song player described above. "Play live" is for playing the drums yourself, and shows only the kit, the views, the volume and "Keys and pads". It has no sticks, because nobody can tell which hand plays a live hit. Keys and pads only sound in that tab.

Live, a computer keyboard plays the drums: D hi-hat, F snare, V bass drum, and so on, with Shift for soft notes. "Keys and pads" lists the keys. Tap a drum there, then press a key or hit a pad to change it; your choices are kept on the device. This works in every browser, also on claude.ai.

Live hits have their own sound path with the smallest sound buffer the browser offers and no compressor, which would delay every hit by 6 ms. "Keys and pads" shows the delay that is left: how long hits waited in the app, and what the browser reports for the sound device.

"Keys and pads" also connects an electronic drum kit, pads or a keyboard by USB. The usual General MIDI notes and those of common electronic kits work straight away. This needs a browser with Web MIDI: Chrome or Edge on a computer, Chrome on Android, or Firefox on a computer. Safari and iPhone or iPad browsers do not have it, and claude.ai does not pass it on to artifacts, so there the menu links to the GitHub Pages version.

Next: practice polish (step 4).

## Develop
```
npm install
npm run dev      # local dev server (also reachable from your phone on the same Wi-Fi)
npm test         # unit tests
npm run build    # single self-contained dist/index.html
```

## Publish
`.github/workflows/pages.yml` tests, builds and publishes the app on GitHub Pages after every change to `main`. In the repository, Settings > Pages > Source must be "GitHub Actions". The app is then at https://lesonripe3112-svg.github.io/drum-notation-player/. Songs are saved per site, so songs from the claude.ai version do not show up there. There, "↓ MIDI" saves a plain `.mid` file.

## Code map
- `src/song.ts` – data model (hits with beat, drum, limb, velocity) and the step-grid notation used for built-in grooves
- `src/grooves.ts` – built-in grooves, fills and chops
- `src/arrange.ts` – adds the groove bars before a fill
- `src/audio.ts` – plays the drum recordings, with a small room around them
- `src/sounds.ts` – loudness and position of each sound, and which recording a hit uses
- `src/volumeMenu.ts` – the volume slider
- `src/samples/` – the recordings, made by `scripts/make_samples.py`
- `src/player.ts` – transport and look-ahead scheduler
- `src/kit.ts` – the 3D drum kit: drums, cymbals, pedals and where everything stands
- `src/parts.ts` – materials, tubes, stands and studio lighting the kit is built from
- `src/pieces.ts` – which piece each note is played on (there are two crashes)
- `src/motion.ts` – physics of a stroke, the pedal beater and swinging cymbals (plain numbers, unit tested)
- `src/apart.ts` – keeps the two sticks from passing through each other
- `src/limbs.ts` – the sticks, and which hit each limb plays next
- `src/midi.ts` – Standard MIDI File parser and GM drum map
- `src/midiInput.ts` – hits from a MIDI device, and which sound each note plays
- `src/keys.ts` – which key of a computer keyboard plays which drum
- `src/live.ts` – moves the pedal and hi-hat for live hits
- `src/liveMenu.ts` – the "Keys and pads" menu of the Play live tab
- `src/midiWrite.ts` – writes a song as a Standard MIDI File
- `src/download.ts` – saves the file on the device (`src/zip.ts` wraps it where `.mid` is not allowed)
- `src/sticking.ts` – automatic L/R sticking suggestions
- `src/staves.ts` – finds the rows of music in a photo
- `src/photo.ts` – loads, straightens and crops the photo
- `src/reader.ts` – asks Claude to read the rows and checks the reply
- `src/notation.ts` – note values to timing, repeats and endings
- `src/photoPanel.ts` – the photo import screen
- `src/editor.ts` – song editor (flip hands, change notes and bars)
- `src/drawer.ts` – the bottom bar that can be pulled down out of the way
- `src/library.ts` – saving imported songs in local storage
- `src/main.ts` – scene, camera views, UI wiring
