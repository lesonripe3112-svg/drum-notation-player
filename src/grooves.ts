import { buildSong, type BarGrid, type Song, type SongKind } from './song';

const rockBar: BarGrid = {
  hihat: 'R.R.R.R. R.R.R.R.',
  snare: '....L... ....L...',
  kick: 'K....... K.K.....',
};

const beat = (kind: SongKind, title: string, bpm: number, bar: BarGrid): Song => ({ ...buildSong(title, bpm, [bar]), kind });

// One note at a time: K L R K L R K L R K L R L K R L
const syncopation = beat('groove', 'Syncopation groove', 90, {
  ride: '..R. .R.. R..R ..R.',
  hihat: '.L.. ...L ..L. ...L',
  snare: '.... L... .... L...',
  kick: 'K..K ..K. .K.. .K..',
});

/** The built-in beats. Fills are one bar; the player adds the groove before them. */
export const GROOVES: Song[] = [
  syncopation,
  beat('groove', 'Basic rock beat', 90, rockBar),
  beat('groove', 'Ride groove', 84, {
    ride: 'R.R.R.R. R.R.R.R.',
    snare: '....L... ....L...',
    kick: 'K.....K. K.......',
    hihatPedal: '....H... ....H...',
  }),
  beat('groove', 'Cross-stick groove', 76, {
    hihat: 'R.R.R.R. R.R.R...',
    hihatOpen: '........ ......R.',
    crossStick: '....L... ....L...',
    kick: 'K.....K. K.......',
  }),
  beat('groove', 'Ride bell groove', 92, {
    rideBell: 'R...R... R...R...',
    ride: '..R...R. ..R...R.',
    snare: '...lL..l .l..L..l',
    kick: 'K.....K. ..K.....',
    hihatPedal: '....H... ....H...',
  }),
  beat('groove', 'Paradiddle groove', 80, {
    // Single paradiddle (RLRR LRLL): right hand on hi-hat, left on snare
    hihat: 'R.rr.r.. R.rr.r..',
    snare: '.l..L.ll .l..L.ll',
    kick: 'K....... K.......',
  }),

  beat('fill', 'Tom fill', 100, {
    hihat: 'R.R.R.R. ........',
    snare: '....L... RLRL....',
    tom1: '........ ....RL..',
    tom2: '........ ......RL',
    kick: 'K....... K.......',
  }),
  beat('fill', 'Around the kit', 84, {
    crash: 'R....... ........',
    snare: '..RLRL.. ........',
    tom1: '......RL ........',
    tom2: '........ RL......',
    floorTom: '........ ..RLRLRL',
    kick: 'K....... ........',
  }),
  beat('fill', 'Triplet fill', 90, {
    snare: 'RLR ... ... ...',
    tom1: '... LRL ... ...',
    tom2: '... ... RLR ...',
    floorTom: '... ... ... LRL',
    kick: 'K.. K.. K.. K..',
  }),

  // Exercises 1A to 1E with the printed hands. Lower case is a ghost note.
  beat('chop', 'Exercise 1A', 80, {
    snare: 'Rll. .ll. .ll. .ll.',
    tom1: '.... R... .... ....',
    tom2: '.... .... R... ....',
    floorTom: '.... .... .... R...',
    kick: '...K ...K ...K ...K',
  }),
  beat('chop', 'Exercise 1B', 80, {
    hihat: '.... .... R... ....',
    snare: 'Rll. .ll. .ll. .ll.',
    floorTom: '.... R... .... R...',
    kick: '...K ...K ...K ...K',
  }),
  beat('chop', 'Exercise 1C', 80, {
    hihat: '.... R... R... ....',
    snare: '.ll. ..l. .ll. ..l.',
    floorTom: 'R... .... .... R...',
    kick: '...K .... ...K ....',
  }),
  beat('chop', 'Exercise 1D', 80, {
    hihat: 'R... .... ..R. ..R.',
    snare: '.ll. RlRl l..l l..l',
    kick: 'K..K .... .K.. .KK.',
  }),
  beat('chop', 'Exercise 1E', 80, {
    snare: '.ll. .L.L .ll. .L.L',
    floorTom: 'R... R.R. R... R.R.',
    kick: '...K .... ...K ....',
  }),
];
