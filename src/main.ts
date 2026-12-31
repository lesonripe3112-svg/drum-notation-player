import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import './style.css';
import { arrange, GROOVE_BARS, KIND_LABELS, kindOf, writtenBeat } from './arrange';
import { GROOVES } from './grooves';
import { Crossing } from './apart';
import { Drawer } from './drawer';
import { buildKit } from './kit';
import { floorTexture, studio } from './parts';
import { HAND_COLORS, handPose, LimbTimeline, Stick } from './limbs';
import { beaterPose } from './motion';
import { pieceFor, type PieceId } from './pieces';
import { Player } from './player';
import { DRUM_LABELS, type Hit, type Song, type SongKind } from './song';
import type { SoundId } from './sounds';
import { SongEditor, stepsPerBeat, type EditorMode } from './editor';
import { LiveFeet } from './live';
import { LiveMenu } from './liveMenu';
import { deleteSong, loadLibrary, saveSong } from './library';
import { canDownload, downloadMidi } from './download';
import { parseMidi } from './midi';
import { midiFileName, writeMidi } from './midiWrite';
import { PhotoPanel, type PhotoResult } from './photoPanel';
import { insideClaude } from './reader';
import { suggestStickings } from './sticking';
import { VolumeMenu } from './volumeMenu';

// ---------- scene ----------
const canvas = document.getElementById('scene') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
// Ordinary screens get drawn at double size and scaled down, which keeps thin rods and edges crisp
const SHARPEST = Math.max(2, Math.min(window.devicePixelRatio, 2.5));
renderer.setPixelRatio(SHARPEST);
renderer.toneMapping = THREE.NeutralToneMapping;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0f1115);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(studio(), 0, 0.1, 100, { size: 512 }).texture;
scene.environmentIntensity = 0.8;

scene.add(new THREE.HemisphereLight(0xffffff, 0x303040, 0.25));
const key = new THREE.DirectionalLight(0xfff6ea, 1.7);
key.position.set(1.5, 3, 2);
scene.add(key);
// A second light from behind draws a bright line along edges, so parts stand out from each other
const rim = new THREE.DirectionalLight(0xdfe9ff, 1.1);
rim.position.set(-2, 2.2, -2.5);
scene.add(rim);

const floor = new THREE.Mesh(
  new THREE.CircleGeometry(1.6, 96),
  new THREE.MeshBasicMaterial({ map: floorTexture(1.6), toneMapped: false }),
);
floor.rotation.x = -Math.PI / 2;
scene.add(floor);

const kit = buildKit();
scene.add(kit.root);

const camera = new THREE.PerspectiveCamera(26, 1, 0.05, 50);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.minDistance = 0.8;
controls.maxDistance = 11;
controls.maxPolarAngle = Math.PI * 0.49;
controls.enablePan = false;

// Seen from a distance with a long lens, like a product photo. Close up, a wide
// lens makes the nearest drums look far too big next to the others.
const VIEWS = {
  drummer: { pos: new THREE.Vector3(0.07, 2.42, 3.45), target: new THREE.Vector3(0.07, 0.56, -0.1) },
  front: { pos: new THREE.Vector3(1.1, 1.95, -3.95), target: new THREE.Vector3(0.05, 0.58, -0.1) },
  top: { pos: new THREE.Vector3(0.05, 4.7, 0.75), target: new THREE.Vector3(0.05, 0.6, -0.1) },
};
let viewAnim: { from: THREE.Spherical; to: THREE.Spherical; tFrom: THREE.Vector3; tTo: THREE.Vector3; t: number } | null = null;
let currentView: keyof typeof VIEWS = 'drummer';
function setView(name: keyof typeof VIEWS, instant = false) {
  currentView = name;
  const base = VIEWS[name];
  // portrait phones need the camera further back to fit the kit
  const scale = window.innerWidth / window.innerHeight < 0.8 ? 1.72 : 1;
  const v = { pos: base.pos.clone().sub(base.target).multiplyScalar(scale).add(base.target), target: base.target };
  if (instant) {
    camera.position.copy(v.pos);
    controls.target.copy(v.target);
    return;
  }
  // orbit around the kit (spherical path) instead of flying through it
  const from = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
  const to = new THREE.Spherical().setFromVector3(v.pos.clone().sub(v.target));
  let d = to.theta - from.theta;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  to.theta = from.theta + d;
  viewAnim = { from, to, tFrom: controls.target.clone(), tTo: v.target.clone(), t: 0 };
}

// ---------- sticks & feet ----------
const sticks = {
  L: new Stick('L', kit.pieces.snare.hitPoint),
  R: new Stick('R', kit.pieces.hihat.hitPoint),
};
for (const s of Object.values(sticks)) scene.add(s.object, s.label);

// Floating "L"/"R" markers that pop up where each hit lands
const popTextures = { L: labelTexture('L', HAND_COLORS.L), R: labelTexture('R', HAND_COLORS.R) };
const pops: { sprite: THREE.Sprite; age: number }[] = [];
function labelTexture(text: string, color: number) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#' + color.toString(16).padStart(6, '0');
  g.beginPath();
  g.arc(64, 64, 58, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#fff';
  g.font = 'bold 80px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 64, 70);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function spawnPop(hand: 'L' | 'R', at: THREE.Vector3) {
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: popTextures[hand], depthTest: false, transparent: true }));
  sprite.renderOrder = 11;
  sprite.position.copy(at).add(new THREE.Vector3(0, 0.05, 0));
  sprite.scale.setScalar(0.05);
  scene.add(sprite);
  pops.push({ sprite, age: 0 });
}

// ---------- transport ----------
/** The song as written, which is what gets edited and saved. The player gets it arranged: fills with groove bars added. */
let openSong = GROOVES[0];
const player = new Player(arrange(openSong));
let timeline = new LimbTimeline(player.song, kit);

const ui = {
  groove: document.getElementById('groove') as HTMLSelectElement,
  play: document.getElementById('play') as HTMLButtonElement,
  stop: document.getElementById('stop') as HTMLButtonElement,
  loop: document.getElementById('loop') as HTMLButtonElement,
  bpm: document.getElementById('bpm') as HTMLInputElement,
  bpmLabel: document.getElementById('bpmLabel')!,
  slower: document.getElementById('slower')!,
  faster: document.getElementById('faster')!,
  count: document.getElementById('count')!,
  now: document.getElementById('now')!,
};

// ---------- song list: one type at a time, songs saved on this device + built-in ones ----------
let library = loadLibrary();
let shownKind: SongKind = 'groove';
/** The song last picked in each type, so switching back returns to it. */
const lastPicked: Partial<Record<SongKind, string>> = {};
const kindButtons = document.querySelectorAll<HTMLButtonElement>('#kinds button');

function fillSongList(selected: string) {
  ui.groove.innerHTML = '';
  const own = library.filter((s) => kindOf(s) === shownKind);
  if (own.length) {
    const mine = document.createElement('optgroup');
    mine.label = `My ${shownKind}s`;
    for (const s of own) mine.append(new Option(s.title, `u:${s.id}`));
    ui.groove.append(mine);
  }
  const built = document.createElement('optgroup');
  built.label = `Built-in ${shownKind}s`;
  GROOVES.forEach((g, i) => {
    if (kindOf(g) === shownKind) built.append(new Option(g.title, `b:${i}`));
  });
  ui.groove.append(built);
  ui.groove.value = selected;
  if (selected) lastPicked[shownKind] = selected;
  kindButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kind === shownKind)));
}
function songForValue(v: string): Song | undefined {
  if (v.startsWith('u:')) return library.find((s) => s.id === v.slice(2));
  return GROOVES[Number(v.slice(2))];
}
/** Shows one type in the list and opens a song of it. */
function openKind(kind: SongKind) {
  shownKind = kind;
  const last = lastPicked[kind];
  const lastSong = last ? songForValue(last) : undefined;
  const value = lastSong && kindOf(lastSong) === kind ? last! : `b:${GROOVES.findIndex((g) => kindOf(g) === kind)}`;
  fillSongList(value);
  loadSong(songForValue(value)!);
}
fillSongList('b:0');
kindButtons.forEach((b) =>
  b.addEventListener('click', () => {
    if (b.dataset.kind !== shownKind) openKind(b.dataset.kind as SongKind);
  }),
);
ui.groove.addEventListener('change', () => {
  const song = songForValue(ui.groove.value);
  if (!song) return;
  lastPicked[shownKind] = ui.groove.value;
  loadSong(song);
  ui.groove.blur(); // so the keys play drums and not this list
});

function loadSong(song: Song) {
  editor.reset();
  editor.steps = noteGrid(song);
  openSong = song;
  player.setSong(arrange(song));
  timeline = new LimbTimeline(player.song, kit);
  lastBeat = player.currentBeat();
  syncTempo();
  buildCount();
  refreshPlay();
  refreshEditor();
}

// ---------- MIDI import ----------
const toastEl = document.getElementById('toast')!;
let toastTimer: number | undefined;
function toast(text: string, error = false, ms = 4500) {
  toastEl.textContent = text;
  toastEl.classList.toggle('error', error);
  toastEl.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), ms);
}

const fileInput = document.getElementById('midiFile') as HTMLInputElement;
const photoInput = document.getElementById('photoFile') as HTMLInputElement;
const importBtn = document.getElementById('importBtn')!;
const importMenu = document.getElementById('importMenu')!;
function setMenu(open: boolean) {
  importMenu.hidden = !open;
  importBtn.setAttribute('aria-expanded', String(open));
}
importBtn.addEventListener('click', () => setMenu(!!importMenu.hidden));
document.addEventListener('pointerdown', (e) => {
  if (!importMenu.contains(e.target as Node) && !importBtn.contains(e.target as Node)) setMenu(false);
});
importMenu.addEventListener('click', () => setMenu(false));
document.getElementById('importMidi')!.addEventListener('click', () => fileInput.click());
const importPhoto = document.getElementById('importPhoto')!;
importPhoto.addEventListener('click', () => photoInput.click());
// Only claude.ai can read the notes; elsewhere the picture is a guide for typing them in
if (!insideClaude()) importPhoto.querySelector('span')!.textContent = 'Type in the notes next to your picture';
document.getElementById('newSong')!.addEventListener('click', () => {
  addSong({ title: 'New song', bpm: 90, beatsPerBar: 4, bars: shownKind === 'groove' ? 2 : 1, hits: [] });
  openNotes();
});
photoInput.addEventListener('change', () => {
  const f = photoInput.files?.[0];
  if (f) void importFile(f);
  photoInput.value = '';
});
fileInput.addEventListener('change', () => {
  const f = fileInput.files?.[0];
  if (f) void importFile(f);
  fileInput.value = '';
});

/** Saves a new song on this device, adds it to the list and opens it. It gets the type that is showing. */
function addSong(song: Song): boolean {
  song.kind = shownKind;
  const saved = saveSong(song);
  library = loadLibrary();
  const stored = library.find((s) => s.id === song.id) ?? song;
  fillSongList(saved ? `u:${stored.id}` : '');
  if (!saved) {
    ui.groove.add(new Option(`${song.title} (not saved)`, 'tmp'));
    ui.groove.value = 'tmp';
  }
  loadSong(stored);
  return saved;
}

const playsAs = (kind: SongKind) =>
  kind === 'fill' ? `Saved as a fill: each bar comes after ${GROOVE_BARS} bars of groove.` : `Saved as a ${kind}: it plays as written.`;

async function importFile(file: File) {
  setTab(false);
  if (file.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|heic|heif|bmp)$/i.test(file.name)) {
    player.pause();
    refreshPlay();
    await photoPanel.open(file);
    return;
  }
  try {
    const { song, skipped, tempoChanges, usedAllChannels } = parseMidi(await file.arrayBuffer(), file.name);
    const saved = addSong(song);
    const notes: string[] = [`Imported "${song.title}": ${song.bars} bars, ${song.hits.length} notes.`];
    if (song.kind === 'fill') notes.push(playsAs(song.kind!));
    if (!saved) notes.push('It could not be saved on this device (storage full?).');
    if (skipped) notes.push(`${skipped} ${skipped === 1 ? 'note' : 'notes'} for instruments not on the kit ${skipped === 1 ? 'was' : 'were'} left out.`);
    if (tempoChanges) notes.push(`The file changes tempo; it plays at ${song.bpm} BPM throughout.`);
    if (usedAllChannels) notes.push('No drum channel (10) was found, so all notes were read as drums.');
    notes.push('Tap "Edit" to check the stickings.');
    toast(notes.join(' '), false, 7000);
  } catch (err) {
    toast(err instanceof Error ? err.message : 'That file could not be read.', true);
  }
}

const photoPanel = new PhotoPanel((r: PhotoResult) => {
  const saved = addSong(r.song);
  editor.setPhoto(r.strips, r.rows);
  openNotes();
  const notes: string[] = [];
  if (r.wasRead) {
    const n = r.song.check?.length ?? 0;
    notes.push(`Read ${r.song.bars} ${r.song.bars === 1 ? 'bar' : 'bars'}.`);
    notes.push(n ? `${n} ${n === 1 ? 'bar needs' : 'bars need'} checking, marked in yellow.` : 'Compare the notes with the picture before you play.');
    if (r.remarks.length) notes.push(`Not followed: ${r.remarks.join('; ')}.`);
  } else notes.push('Tap the squares to add notes.');
  if (r.song.kind === 'fill') notes.push(playsAs(r.song.kind!));
  if (!saved) notes.push('It could not be saved on this device (storage full?).');
  toast(notes.join(' '), false, 9000);
  if (r.song.check?.length) editor.select(r.song.check[0], true);
});

// ---------- MIDI download ----------
const downloadBtn = document.getElementById('downloadBtn') as HTMLButtonElement;
void canDownload().then((can) => (downloadBtn.hidden = !can));
downloadBtn.addEventListener('click', async () => {
  const song = openSong;
  if (!song.hits.length) {
    toast('This song has no notes yet. Add some first, then download it.', true);
    return;
  }
  downloadBtn.disabled = true;
  try {
    const name = await downloadMidi(midiFileName(song.title), writeMidi(song));
    if (name) toast(name.endsWith('.zip') ? `Saved "${name}". Open it to get the MIDI file.` : `Saved "${name}".`);
  } catch (err) {
    toast(err instanceof Error ? err.message : 'The file could not be saved.', true);
  } finally {
    downloadBtn.disabled = false;
  }
});

// drag and drop a photo or .mid file anywhere (computer)
const dropEl = document.getElementById('drop')!;
let dragDepth = 0;
window.addEventListener('dragenter', (e) => {
  if (!e.dataTransfer?.types.includes('Files')) return;
  e.preventDefault();
  dragDepth++;
  dropEl.hidden = false;
});
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) dropEl.hidden = true;
});
window.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  dropEl.hidden = true;
  const f = e.dataTransfer?.files[0];
  if (f) void importFile(f);
});

// ---------- song editor ----------
const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const editorEl = byId('editor');
const editBtn = byId('editBtn');
const deleteBtn = byId<HTMLButtonElement>('deleteSong');
const titleInput = byId<HTMLInputElement>('songTitle');
const bpmInput = byId<HTMLInputElement>('songBpm');
const gridSelect = byId<HTMLSelectElement>('gridSteps');
const kindSelect = byId<HTMLSelectElement>('songKind');

function noteGrid(song: Song) {
  const s = stepsPerBeat(song);
  return s === 1 || s === 2 ? 4 : s === 12 ? 24 : s;
}
/** The notes or hands changed: update the sticks, the sound and the saved copy. */
function songChanged() {
  player.song = arrange(openSong);
  timeline = new LimbTimeline(player.song, kit);
  nowKey = '';
  if (openSong.id) saveSong(openSong);
}
const editor = new SongEditor(editorEl, songChanged, syncEditorTools);

function syncEditorTools() {
  const song = openSong;
  const notes = editor.mode === 'notes';
  const check = song.check ?? [];
  byId('modeHands').setAttribute('aria-pressed', String(!notes));
  byId('modeNotes').setAttribute('aria-pressed', String(notes));
  byId('editorHint').textContent = notes ? 'Tap a square to add or remove a note. Tap a snare note again for a ghost note' : 'Tap a note to switch hands';
  byId('noteTools').hidden = !notes;
  editorEl.classList.toggle('tall', notes);
  byId('resuggest').hidden = notes;
  byId('barLabel').textContent = `Bar ${editor.bar + 1}:`;
  byId<HTMLButtonElement>('undo').disabled = !editor.canUndo;
  byId<HTMLButtonElement>('copyBar').disabled = editor.bar === 0;
  byId<HTMLButtonElement>('deleteBar').disabled = song.bars < 2;
  byId('barOk').hidden = !check.includes(editor.bar);
  byId('nextCheck').hidden = !check.length;
  byId('nextCheck').textContent = `Next to check (${check.length})`;
  gridSelect.value = String(editor.steps);
  byId('kindField').hidden = GROOVES.includes(song);
  kindSelect.value = kindOf(song);
}
function setMode(mode: EditorMode) {
  if (mode === 'notes' && !openSong.id && GROOVES.includes(openSong)) {
    // Built-in grooves stay as they are; edit a copy
    const { title, bpm, beatsPerBar, bars, hits } = openSong;
    addSong({ title: `${title} (my version)`, bpm, beatsPerBar, bars, hits: hits.map((h) => ({ ...h })) });
    toast(`Editing your own copy of this ${shownKind}.`);
  }
  editor.mode = mode;
  refreshEditor();
}
function openNotes() {
  setEditorOpen(true);
  setMode('notes');
}
byId('modeHands').addEventListener('click', () => setMode('hands'));
byId('modeNotes').addEventListener('click', () => setMode('notes'));
gridSelect.addEventListener('change', () => {
  editor.steps = Number(gridSelect.value);
  editor.render(openSong);
});
byId('undo').addEventListener('click', () => editor.undo());
byId('copyBar').addEventListener('click', () => editor.copyPrevious());
byId('addBar').addEventListener('click', () => editor.addBar());
byId('deleteBar').addEventListener('click', () => editor.deleteBar());
byId('barOk').addEventListener('click', () => editor.markChecked());
byId('nextCheck').addEventListener('click', () => editor.nextCheck());
kindSelect.addEventListener('change', () => {
  const kind = kindSelect.value as SongKind;
  openSong.kind = kind;
  const saved = !!openSong.id && library.includes(openSong);
  shownKind = kind;
  fillSongList(saved ? `u:${openSong.id}` : '');
  if (!saved) {
    ui.groove.add(new Option(`${openSong.title} (not saved)`, 'tmp'));
    ui.groove.value = 'tmp';
  }
  // The song is now longer or shorter, so start it again, at the tempo that was set
  const { bpm } = player;
  player.setSong(arrange(openSong));
  setBpm(bpm);
  lastBeat = player.currentBeat();
  songChanged();
  toast(playsAs(kind));
});
titleInput.addEventListener('change', () => {
  const song = openSong;
  song.title = titleInput.value.trim() || song.title;
  titleInput.value = byId('editorTitle').textContent = song.title;
  if (ui.groove.selectedOptions[0]) ui.groove.selectedOptions[0].textContent = song.title;
  songChanged();
});
bpmInput.addEventListener('change', () => {
  const bpm = Number(bpmInput.value);
  if (bpm) {
    openSong.bpm = Math.round(Math.max(40, Math.min(200, bpm)));
    setBpm(openSong.bpm);
    songChanged();
  }
  bpmInput.value = String(openSong.bpm);
});

function setEditorOpen(open: boolean) {
  editorEl.hidden = !open;
  editBtn.setAttribute('aria-pressed', String(open));
  document.body.classList.toggle('editing', open);
  if (open) refreshEditor();
}
function refreshEditor() {
  if (editorEl.hidden) return;
  // A built-in groove picked while editing notes shows its hands instead
  if (GROOVES.includes(openSong)) editor.mode = 'hands';
  byId('editorTitle').textContent = titleInput.value = openSong.title;
  bpmInput.value = String(openSong.bpm);
  deleteBtn.hidden = !openSong.id;
  deleteBtn.classList.remove('armed');
  deleteBtn.textContent = 'Delete song';
  editor.render(openSong);
}
editBtn.addEventListener('click', () => setEditorOpen(editorEl.hidden !== false));
byId('closeEditor').addEventListener('click', () => setEditorOpen(false));
byId('resuggest').addEventListener('click', () => {
  suggestStickings(openSong);
  songChanged();
  refreshEditor();
});
deleteBtn.addEventListener('click', () => {
  const id = openSong.id;
  if (!id) return;
  if (!deleteBtn.classList.contains('armed')) {
    deleteBtn.classList.add('armed');
    deleteBtn.textContent = 'Tap again to delete';
    return;
  }
  deleteSong(id);
  library = loadLibrary();
  openKind(shownKind);
  toast('Song deleted from this device.');
});

// The editor and view buttons sit just above the bottom bar, wherever it is pulled to
let barUp = 0;
const freed = { target: 0, now: 0 }; // pixels of the screen the kit gained
new Drawer(document.querySelector('footer.bar') as HTMLElement, document.getElementById('grip') as HTMLButtonElement, (covered, down) => {
  document.body.style.setProperty('--footer-h', `${covered}px`);
  freed.target = down ? barUp - covered : 0;
  if (!down) barUp = covered;
});

function syncTempo() {
  ui.bpm.value = String(Math.round(player.bpm));
  ui.bpmLabel.textContent = `${Math.round(player.bpm)} BPM`;
}
function setBpm(bpm: number) {
  player.setBpm(Math.max(40, Math.min(200, bpm)));
  syncTempo();
}
ui.bpm.addEventListener('input', () => setBpm(Number(ui.bpm.value)));
ui.slower.addEventListener('click', () => setBpm(player.bpm - 5));
ui.faster.addEventListener('click', () => setBpm(player.bpm + 5));

function refreshPlay() {
  ui.play.textContent = player.playing ? '❚❚' : '▶';
  ui.play.setAttribute('aria-label', player.playing ? 'Pause' : 'Play');
}
ui.play.addEventListener('click', async () => {
  if (player.playing) player.pause();
  else await player.play();
  lastBeat = player.currentBeat();
  refreshPlay();
});
ui.stop.addEventListener('click', () => {
  player.stop();
  lastBeat = 0;
  refreshPlay();
});
ui.loop.addEventListener('click', () => {
  player.loop = !player.loop;
  ui.loop.classList.toggle('on', player.loop);
  ui.loop.setAttribute('aria-pressed', String(player.loop));
});
player.onEnded = refreshPlay;

let liveTab = false;
/** The sound that is in use: each tab has its own. */
const heard = () => (liveTab ? player.kit.forLive() : player.kit);
const volumeMenu = new VolumeMenu(byId('volumeMenu'), byId<HTMLButtonElement>('volumeBtn'), player.kit, heard, () => player.playing);

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!importMenu.hidden) setMenu(false);
    else if (volumeMenu.isOpen) volumeMenu.open(false);
    else if (liveMenu.isOpen) liveMenu.open(false);
    else if (photoPanel.isOpen) photoPanel.close();
    return;
  }
  if (liveTab) return; // the song is not in sight
  if (e.target instanceof HTMLButtonElement && !photoPanel.isOpen && (e.code === 'Space' || e.key === 'Enter')) {
    if (e.code === 'Space' && e.target !== ui.play) {
      // Space always plays/pauses, even after tapping a note or menu button
      e.preventDefault();
      ui.play.click();
    }
    return;
  }
  if (e.target instanceof HTMLSelectElement || photoPanel.isOpen) return;
  if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return;
  if (e.target instanceof HTMLInputElement && e.target.id === 'volume' && e.code !== 'Space') return; // arrow keys move it
  if (e.code === 'Space') {
    e.preventDefault();
    ui.play.click();
  } else if (e.key === 'ArrowUp') setBpm(player.bpm + 1);
  else if (e.key === 'ArrowDown') setBpm(player.bpm - 1);
});

document.querySelectorAll<HTMLButtonElement>('.views button').forEach((b) =>
  b.addEventListener('click', () => setView(b.dataset.view as keyof typeof VIEWS)),
);

let dots: HTMLElement[] = [];
let barText: HTMLElement;
function buildCount() {
  ui.count.innerHTML = '';
  barText = document.createElement('span');
  ui.count.append(barText);
  dots = [];
  for (let i = 0; i < player.song.beatsPerBar; i++) {
    const d = document.createElement('span');
    d.className = 'dot';
    ui.count.append(d);
    dots.push(d);
  }
}

// "What's coming next" panel: the next stroke for each limb
let nowKey = '';
function updateNow(beat: number) {
  const rows: string[] = [];
  for (const limb of ['L', 'R'] as const) {
    const a = timeline.around(limb, beat);
    if (!a) continue;
    const hits = player.song.hits.filter((h) => h.limb === limb && Math.abs(h.beat - a.next.hit.beat) < 1e-6);
    const names = hits.map((h) => DRUM_LABELS[h.drum]).join(' + ');
    rows.push(`<div class="row"><span class="chip ${limb.toLowerCase()}">${limb}</span> next: ${names}</div>`);
  }
  if (timeline.has('RF')) rows.push('<div class="row"><span class="chip" style="background:#666">F</span> right foot: bass drum</div>');
  const html = rows.join('');
  if (html !== nowKey) {
    ui.now.innerHTML = html;
    nowKey = html;
  }
}

// ---------- per-frame ----------
let lastBeat = 0;

function onHit(hit: Hit) {
  showHit(hit, timeline.pieces.get(hit)!);
}
/** Lights up and moves the piece. `color` is for live hits, which no stick plays. */
function showHit(hit: Omit<Hit, 'beat'>, pieceId: PieceId, color?: number) {
  const piece = kit.pieces[pieceId];
  if (color !== undefined) {
    piece.flash = 0.6 + 0.4 * hit.velocity;
    piece.flashColor.setHex(color);
  } else if (hit.limb === 'L' || hit.limb === 'R') {
    piece.flash = 0.6 + 0.4 * hit.velocity;
    piece.flashColor.setHex(HAND_COLORS[hit.limb]);
    spawnPop(hit.limb, kit.spots[hit.drum] ?? piece.hitPoint);
  } else {
    piece.flash = 0.5;
    piece.flashColor.setHex(0xffffff);
  }
  piece.skin?.strike(hit.velocity * (hit.drum === 'crossStick' ? 0.25 : 1));
  if (hit.drum === 'hihatPedal') return;
  // A closed hi-hat is clamped and barely moves; an open one sways
  if (hit.drum === 'hihatOpen') piece.tilt.set(2.2, 0.12, 1.3);
  else if (hit.drum === 'hihat') piece.tilt.set(4, 0.35, 0.5);
  piece.tilt.strike(hit.velocity, hit.limb === 'L' ? -0.02 : hit.limb === 'R' ? 0.02 : 0);
}

function fireHitsBetween(from: number, to: number) {
  if (to <= from || to - from > 4) return; // skip big jumps (e.g. after seeking)
  const L = timeline.length;
  for (let k = Math.floor(from / L); k <= Math.floor(to / L); k++) {
    for (const h of player.song.hits) {
      const b = k * L + h.beat;
      if (b > from && b <= to) onHit(h);
    }
  }
}

// ---------- the two tabs: songs from MIDI, or playing live with keys or a MIDI device ----------
const LIVE_COLOR = 0x22c55e;
const liveFeet = new LiveFeet(kit);
function liveHit(sound: SoundId, velocity: number, fromKey = false) {
  const drums = player.kit.forLive();
  const { ctx } = drums;
  const now = performance.now() / 1000;
  lastTouch = performance.now();
  // Browsers keep the sound off until the first tap or key
  if (ctx.state === 'running') drums.play(sound, ctx.currentTime, velocity);
  else if (fromKey) void drums.unlock().then(() => performance.now() / 1000 - now < 0.3 && drums.play(sound, ctx.currentTime, velocity));
  else toast('Tap the screen once to turn the sound on.');
  liveFeet.strike(sound, now);
  showHit({ drum: sound === 'crash2' ? 'crash' : sound, limb: 'R', velocity }, pieceFor(sound), LIVE_COLOR);
}
const liveMenu = new LiveMenu(byId('liveMenu'), byId<HTMLButtonElement>('liveBtn'), { unlock: () => heard().unlock(), play: liveHit, toast, soundDelay: () => player.kit.forLive().delay, active: () => liveTab && !photoPanel.isOpen });
for (const type of ['pointerup', 'keydown']) window.addEventListener(type, () => void heard().unlock());

let songSharpness = SHARPEST;
function setTab(toLive: boolean) {
  if (toLive === liveTab) return;
  liveTab = toLive;
  document.body.classList.toggle('live', toLive); // hides what the other tab needs, see style.css
  byId('tabMidi').setAttribute('aria-pressed', String(!toLive));
  byId('tabLive').setAttribute('aria-pressed', String(toLive));
  for (const stick of Object.values(sticks)) stick.object.visible = stick.label.visible = !toLive;
  if (toLive) {
    player.pause();
    refreshPlay();
    setEditorOpen(false);
    setMenu(false);
    for (const p of pops) p.age = 1; // gone in the next picture
    player.kit.rest();
  } else player.kit.forLive().rest();
  // A hit has to wait for the picture being drawn, so while playing live pictures are quick to draw
  if (toLive) songSharpness = renderer.getPixelRatio();
  renderer.setPixelRatio(toLive ? Math.min(songSharpness, SOFTEST) : songSharpness);
  resize();
  void heard().unlock();
  volumeMenu.open(false);
  liveMenu.open(toLive);
}
byId('tabMidi').addEventListener('click', () => setTab(false));
byId('tabLive').addEventListener('click', () => setTab(true));

let wasPlaying = false;
let wasLive = false;
let shownTimeline = timeline;
const crossing = new Crossing();
function animateSticks(beat: number, dt: number, time: number) {
  if (liveTab) {
    wasLive = true;
    liveFeet.animate(performance.now() / 1000, dt);
    return;
  }
  const changed = player.playing !== wasPlaying || timeline !== shownTimeline || wasLive;
  wasLive = false;
  wasPlaying = player.playing;
  shownTimeline = timeline;
  for (const hand of ['L', 'R'] as const) {
    const stick = sticks[hand];
    if (changed) stick.ease();
    const a = timeline.around(hand, beat);
    const sway = Math.sin(time * 1.6 + (hand === 'L' ? 0 : 0.7));
    if (!a) stick.hover({ pos: stick.restPoint }, sway);
    else if (!player.playing && beat === 0) stick.hover(a.next.hit, sway); // ready for the first stroke
    else {
      const pose = handPose(a, beat, player.bpm);
      const near = pose.hand < 0.5 ? a.prev : a.next;
      stick.play(a.prev.hit, a.next.hit, pose, beat, kit.pieces[near.hit.piece].tilt.rise);
    }
  }
  if (changed) crossing.reset();
  crossing.separate(sticks.L.settle(dt), sticks.R.settle(dt), (step) => {
    const then = beat + (step * 0.02 * player.bpm) / 60;
    const l = timeline.around('L', then), r = timeline.around('R', then);
    return l && r ? [sticks.L.ahead(l, then, player.bpm), sticks.R.ahead(r, then, player.bpm)] : null;
  });
  sticks.L.show();
  sticks.R.show();

  // right foot: bass drum pedal and beater
  const foot = timeline.around('RF', beat);
  let back = 1;
  if (foot && (player.playing || beat > 0)) {
    const sec = 60 / player.bpm;
    back = beaterPose((beat - foot.prev.beat) * sec, (foot.next.beat - foot.prev.beat) * sec);
  }
  kit.setKick(back);
  kit.setHat(timeline.hatOpen(beat, player.bpm));
}

const clock = new THREE.Clock();
let lastTouch = 0;
for (const type of ['pointerdown', 'pointermove', 'wheel', 'keydown']) window.addEventListener(type, () => (lastTouch = performance.now()), { passive: true });
/** Nothing is happening: the sticks only hover. Then half the pictures will do, which saves battery. */
const resting = () => !player.playing && !viewAnim && !pops.length && performance.now() - lastTouch > 1500;
let lastDrawn = 0;
/** Without sticks nothing moves by itself, so once the cymbals hang still the picture can stay as it is. */
const still = () => liveTab && !viewAnim && performance.now() - lastTouch > 6000;
function loop(now: number) {
  if (still()) return;
  if (resting() && now - lastDrawn < 30) return;
  lastDrawn = now;
  frame();
}
function frame() {
  const dt = Math.min(0.05, clock.getDelta());
  const beat = player.currentBeat();
  if (!resting()) keepSmooth(dt);

  if (player.playing) fireHitsBetween(lastBeat, beat);
  lastBeat = beat;

  updateNow(beat);
  editor.update(writtenBeat(openSong, beat), player.playing);

  // beat counter
  const L = timeline.length;
  const local = ((beat % L) + L) % L;
  const bpb = player.song.beatsPerBar;
  const bar = Math.floor(local / bpb);
  const inBar = Math.floor(local - bar * bpb);
  const part = kindOf(openSong) === 'fill' ? ` · ${KIND_LABELS[writtenBeat(openSong, beat) === null ? 'groove' : 'fill']}` : '';
  barText.textContent = `Bar ${bar + 1}/${player.song.bars}${part}`;
  dots.forEach((d, i) => d.classList.toggle('on', i === inBar && player.playing));

  // flashes, and pieces swinging after a hit
  for (const piece of Object.values(kit.pieces)) {
    piece.flash = Math.max(0, piece.flash - dt * 4);
    for (const m of piece.glow) {
      m.emissive.copy(piece.flashColor);
      m.emissiveIntensity = piece.flash * 0.9;
    }
    piece.tilt.update(dt);
    piece.skin?.update(dt);
  }
  animateSticks(beat, dt, clock.elapsedTime);

  for (let i = pops.length - 1; i >= 0; i--) {
    const p = pops[i];
    p.age += dt;
    p.sprite.position.y += dt * 0.12;
    (p.sprite.material as THREE.SpriteMaterial).opacity = Math.max(0, 1 - p.age / 0.7);
    if (p.age > 0.7) {
      scene.remove(p.sprite);
      p.sprite.material.dispose();
      pops.splice(i, 1);
    }
  }

  if (viewAnim) {
    viewAnim.t = Math.min(1, viewAnim.t + dt * 2);
    const e = 1 - Math.pow(1 - viewAnim.t, 3);
    const { from, to } = viewAnim;
    const sph = new THREE.Spherical(
      from.radius + (to.radius - from.radius) * e,
      from.phi + (to.phi - from.phi) * e,
      from.theta + (to.theta - from.theta) * e,
    );
    controls.target.lerpVectors(viewAnim.tFrom, viewAnim.tTo, e);
    camera.position.setFromSpherical(sph).add(controls.target);
    if (viewAnim.t >= 1) viewAnim = null;
  }
  if (Math.abs(freed.target - freed.now) > 0.2) {
    freed.now += (freed.target - freed.now) * (1 - Math.exp(-dt * 14));
    centreKit();
  }
  controls.update();
  renderer.render(scene, camera);
}

/** On slow devices, lower the sharpness in steps to stay smooth, but never below what the screen can show well. */
const SOFTEST = Math.min(window.devicePixelRatio, 1.5);
let slowFrames = 0;
let frames = 0;
function keepSmooth(dt: number) {
  frames++;
  if (dt > 1 / 32) slowFrames++;
  if (frames < 120) return;
  if (slowFrames > 60 && renderer.getPixelRatio() > SOFTEST) {
    renderer.setPixelRatio(Math.max(SOFTEST, renderer.getPixelRatio() * 0.8));
    resize();
  }
  frames = slowFrames = 0;
}

/** On a phone held upright, keep the kit in the middle of the space above the bottom bar. */
function centreKit() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.setViewOffset(w, h, 0, w / h < 0.8 ? -freed.now / 2 : 0, w, h); // also updates the projection
}

function resize() {
  lastTouch = performance.now(); // draw again
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // pull back a little on narrow portrait screens so the whole kit fits
  camera.fov = w / h < 0.8 ? 32 : 26;
  centreKit();
}
let wasPortrait = window.innerWidth / window.innerHeight < 0.8;
window.addEventListener('resize', () => {
  resize();
  const portrait = window.innerWidth / window.innerHeight < 0.8;
  if (portrait !== wasPortrait) setView(currentView, true);
  wasPortrait = portrait;
});
resize();
setView('drummer', true);
buildCount();
syncTempo();
renderer.setAnimationLoop(loop);

// expose for debugging / automated checks
(window as unknown as { __drum: unknown }).__drum = { player, importFile, get timeline() { return timeline; }, camera, controls, renderer, scene, frame, setView, sticks, kit };
