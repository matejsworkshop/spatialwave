// spatialwave — app state, UI and the animation loop.

import * as THREE from 'three';
import { AudioEngine } from './audio.js';
import { PRESETS, renderPreset } from './sounds.js';
import { SceneView, clampPosition, FLOOR_Y } from './scene.js';

const TAU = Math.PI * 2;
const DEG = 180 / Math.PI;
const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const PALETTE = ['#ff5d73', '#4cc9f0', '#ffd166', '#c77dff', '#90be6d', '#f8961e', '#06d6a0', '#f15bb5', '#8ecae6'];
const MOTIONS = [
  ['none', 'Static'],
  ['orbit', 'Orbit around head'],
  ['vorbit', 'Loop over head'],
  ['wander', 'Wander'],
  ['flyby', 'Fly-by (left ↔ right)'],
];

const engine = new AudioEngine();
const view = new SceneView($('#stage'));

const state = { sources: [], selected: null, playing: false, nextId: 1 };
const presetCache = new Map();

function presetBuffer(id) {
  if (!presetCache.has(id)) presetCache.set(id, engine.bufferFromSamples(renderPreset(id, engine.ctx.sampleRate)));
  return presetCache.get(id);
}

// ---------- sources ----------

function nextColor(preferred) {
  const used = new Set(state.sources.map((s) => s.color));
  if (preferred && !used.has(preferred)) return preferred;
  return PALETTE.find((c) => !used.has(c)) || PALETTE[state.sources.length % PALETTE.length];
}

function polarToPos(azDeg, elDeg, dist) {
  const az = azDeg / DEG, el = elDeg / DEG;
  return new THREE.Vector3(dist * Math.cos(el) * Math.sin(az), dist * Math.sin(el), -dist * Math.cos(el) * Math.cos(az));
}

function posToPolar(p) {
  const d = p.length() || 1e-6;
  return { az: Math.atan2(p.x, -p.z) * DEG, el: Math.asin(Math.max(-1, Math.min(1, p.y / d))) * DEG, d };
}

function randomPos() {
  return polarToPos(Math.random() * 360 - 180, Math.random() * 25, 1.4 + Math.random() * 1.4);
}

function addSource(opts, { select: doSelect = true } = {}) {
  const s = {
    id: state.nextId++,
    name: opts.name,
    color: nextColor(opts.color),
    buffer: opts.buffer,
    presetId: opts.presetId ?? null,
    fileName: opts.fileName ?? null,
    fileBuffer: opts.fileBuffer ?? null,
    gain: opts.gain ?? 0.8,
    rate: opts.rate ?? 1,
    rolloff: opts.rolloff ?? 1,
    muted: false,
    solo: false,
    silent: false,
    dragging: false,
    level: 0,
    pos: clampPosition(opts.pos.clone()),
    motion: { type: 'none', speed: 0.15, phase: 0, base: null, ...opts.motion },
  };
  s.voice = engine.createVoice();
  s.voice.setBuffer(s.buffer);
  s.voice.setRate(s.rate);
  s.voice.setRolloff(s.rolloff);
  s.voice.setPosition(s.pos);
  if (s.motion.type !== 'none') initMotion(s);

  state.sources.push(s);
  view.addSource(s);
  applyGains();
  if (state.playing) s.voice.start();
  renderList();
  if (doSelect) select(s);
  return s;
}

function removeSource(s) {
  s.voice.dispose();
  view.removeSource(s.id);
  state.sources.splice(state.sources.indexOf(s), 1);
  if (state.selected === s) select(null);
  applyGains();
  renderList();
}

function addPreset(id, extra = {}, opts) {
  const p = PRESETS.find((x) => x.id === id);
  return addSource({ name: p.name, color: p.color, gain: p.gain, presetId: id, buffer: presetBuffer(id), pos: randomPos(), ...extra }, opts);
}

async function addFiles(files) {
  const list = [...files].filter((f) => f.type.startsWith('audio/') || /\.(wav|mp3|ogg|oga|flac|m4a|aac|opus|webm)$/i.test(f.name));
  if (!list.length) { toast('No audio files found in that selection.'); return; }
  for (const f of list) {
    try {
      const buffer = await engine.decodeFile(f);
      addSource({ name: f.name.replace(/\.[^.]+$/, ''), buffer, fileName: f.name, fileBuffer: buffer, pos: randomPos() });
    } catch (err) {
      console.error(err);
      toast(`Couldn't decode “${f.name}”. Try WAV, MP3 or OGG.`);
    }
  }
}

function applyGains() {
  const anySolo = state.sources.some((s) => s.solo);
  for (const s of state.sources) {
    s.silent = s.muted || (anySolo && !s.solo);
    s.voice.setGain(s.silent ? 0 : s.gain);
  }
}

// ---------- motion ----------

function initMotion(s) {
  const m = s.motion, p = s.pos;
  const r = Math.hypot(p.x, p.z);
  const { az, el, d } = posToPolar(p);
  m.base = { y: p.y, r: Math.max(r, 0.5), az: az / DEG, el: el / DEG, d: Math.max(d, 0.5), x: p.x, z: p.z };
  m.phase = m.type === 'flyby' ? (Math.max(-8, Math.min(8, p.x)) + 8) / 16 : 0;
}

function stepMotion(s, dt) {
  const m = s.motion;
  if (m.type === 'none' || s.dragging || !m.base) return false;
  m.phase += m.speed * dt;
  const b = m.base, a = m.phase * TAU, p = s.pos;
  switch (m.type) {
    case 'orbit': {
      const ang = b.az + a;
      p.set(b.r * Math.sin(ang), b.y, -b.r * Math.cos(ang));
      break;
    }
    case 'vorbit': {
      const el = b.el + a;
      const h = b.d * Math.cos(el);
      p.set(h * Math.sin(b.az), b.d * Math.sin(el), -h * Math.cos(b.az));
      break;
    }
    case 'wander': {
      const rr = b.r * (0.75 + 0.35 * Math.sin(a * 1.7));
      const ang = b.az + a * 0.6 + 0.8 * Math.sin(a * 0.9);
      p.set(rr * Math.sin(ang), b.y + 0.35 * Math.sin(a * 1.3), -rr * Math.cos(ang));
      break;
    }
    case 'flyby': {
      const f = ((m.phase % 1) + 1) % 1;
      const lane = Math.abs(b.z) < 0.5 ? -1.5 : b.z;
      p.set(-8 + 16 * f, b.y, lane);
      break;
    }
  }
  clampPosition(p);
  return true;
}

// ---------- transport ----------

async function play() {
  await engine.resume();
  const when = engine.ctx.currentTime + 0.05;
  engine.transportStart = when;
  for (const s of state.sources) s.voice.start(when);
  state.playing = true;
  updatePlayBtn();
}

function stop() {
  for (const s of state.sources) s.voice.stop();
  engine.transportStart = null;
  state.playing = false;
  updatePlayBtn();
  if (recorder) stopRecording();
}

function updatePlayBtn() {
  $('#playBtn').textContent = state.playing ? '■ Stop' : '▶ Play';
}

// ---------- recording ----------

let recorder = null, recChunks = [], recStart = 0;

function startRecording() {
  if (!engine.recordDest || !window.MediaRecorder) { toast('Recording is not supported in this browser.'); return; }
  const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
  const mimeType = types.find((t) => MediaRecorder.isTypeSupported(t));
  recorder = new MediaRecorder(engine.recordDest.stream, mimeType ? { mimeType } : undefined);
  recChunks = [];
  recorder.ondataavailable = (e) => e.data.size && recChunks.push(e.data);
  recorder.onstop = () => {
    const type = recorder.mimeType || mimeType || 'audio/webm';
    const ext = type.includes('ogg') ? 'ogg' : type.includes('mp4') ? 'm4a' : 'webm';
    const blob = new Blob(recChunks, { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `spatialwave-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    recorder = null;
    $('#recBtn').classList.remove('recording');
    $('#recBtn').textContent = '● Rec';
    toast('Recording saved.');
  };
  recorder.start();
  recStart = performance.now();
  $('#recBtn').classList.add('recording');
  if (!state.playing) play();
}

function stopRecording() {
  if (recorder && recorder.state !== 'inactive') recorder.stop();
}

// ---------- selection & UI ----------

function select(s) {
  state.selected = s;
  view.setSelected(s ? s.id : null);
  renderList();
  renderInspector();
}

function renderList() {
  const ul = $('#sourceList');
  ul.innerHTML = state.sources.length
    ? state.sources.map((s) => `
      <li data-id="${s.id}" class="${s === state.selected ? 'sel' : ''} ${s.silent ? 'silent' : ''}">
        <span class="dot" style="--c:${s.color}"></span>
        <span class="nm">${esc(s.name)}</span>
        <button class="tg ${s.muted ? 'on' : ''}" data-act="mute" title="Mute">M</button>
        <button class="tg solo ${s.solo ? 'on' : ''}" data-act="solo" title="Solo">S</button>
      </li>`).join('')
    : '<li class="empty-li">No sounds yet — add one below.</li>';
  $('#count').textContent = state.sources.length || '';
}

const FMT = {
  iGain: (v) => `${Math.round(v * 100)}%`,
  iRate: (v) => `${v.toFixed(2)}×`,
  iAz: (v) => `${Math.round(v)}° ${Math.abs(v) < 3 ? 'front' : Math.abs(v) > 177 ? 'back' : v > 0 ? 'right' : 'left'}`,
  iEl: (v) => `${Math.round(v)}°`,
  iDist: (v) => `${v.toFixed(2)} m`,
  iSpeed: (v) => `${v.toFixed(2)} Hz`,
  iRolloff: (v) => v.toFixed(2),
};

function slider(id, label, min, max, step, value) {
  return `<label class="field slider"><span>${label}</span><output id="${id}Out">${FMT[id](value)}</output>
    <input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${value}"></label>`;
}

function renderInspector() {
  const el = $('#inspector');
  const s = state.selected;
  if (!s) {
    el.innerHTML = `<h2>Inspector</h2><div class="empty"><div class="empty-icon">◎</div>
      <p>Select a sound in the scene or in the list to edit it.</p>
      <p class="hint">Drag sounds around the head. Hold <kbd>Shift</kbd> (or turn on ↕ Height drag) to move them up and down.</p>
      <p class="hint"><kbd>Space</kbd> play / stop · <kbd>Del</kbd> delete · <kbd>Esc</kbd> deselect</p></div>`;
    return;
  }
  const { az, el: elev, d } = posToPolar(s.pos);
  const soundOpts = PRESETS.map((p) => `<option value="${p.id}" ${s.presetId === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')
    + (s.fileName ? `<option value="__file" ${!s.presetId ? 'selected' : ''}>📁 ${esc(s.fileName)}</option>` : '');
  const motionOpts = MOTIONS.map(([v, n]) => `<option value="${v}" ${s.motion.type === v ? 'selected' : ''}>${n}</option>`).join('');

  el.innerHTML = `
    <h2>Inspector</h2>
    <div class="insp-title">
      <input type="color" id="iColor" value="${s.color}" title="Colour">
      <input type="text" id="iName" value="${esc(s.name)}" maxlength="40" spellcheck="false" aria-label="Name">
    </div>
    <label class="field"><span>Sound</span><select id="iSound">${soundOpts}</select></label>
    <label class="btn small upload">📁 Use my own audio file…<input type="file" id="iFile" accept="audio/*" hidden></label>
    ${slider('iGain', 'Volume', 0, 1.5, 0.01, s.gain)}
    ${slider('iRate', 'Pitch / speed', 0.25, 2, 0.01, s.rate)}
    <p class="hint">Stays in sync at 0.5×, 1× and 2× (the slider snaps to them). Other values drift off the beat.</p>

    <h3>Position</h3>
    ${slider('iAz', 'Direction (azimuth)', -180, 180, 1, az)}
    ${slider('iEl', 'Elevation', -60, 90, 1, elev)}
    ${slider('iDist', 'Distance', 0.35, 9, 0.01, d)}
    <div class="xyz" id="iXYZ"></div>

    <h3>Motion</h3>
    <label class="field"><span>Path</span><select id="iMotion">${motionOpts}</select></label>
    ${slider('iSpeed', 'Speed', -0.5, 0.5, 0.01, s.motion.speed)}
    <p class="hint">Motion runs while playing. Negative speed reverses direction.</p>

    <h3>Distance</h3>
    ${slider('iRolloff', 'Distance falloff', 0, 3, 0.05, s.rolloff)}
    <p class="hint">How quickly it gets quieter as it moves away. 0 = same volume at any distance.</p>

    <div class="row">
      <button class="btn small" id="iDup">Duplicate</button>
      <button class="btn small danger" id="iDel">Delete</button>
    </div>`;

  const on = (id, ev, fn) => $(`#${id}`).addEventListener(ev, fn);
  const num = (id) => parseFloat($(`#${id}`).value);
  const out = (id) => { $(`#${id}Out`).textContent = FMT[id](num(id)); };

  on('iName', 'input', (e) => { s.name = e.target.value || 'Untitled'; view.restyleSource(s); renderListLabel(s); });
  on('iColor', 'input', (e) => { s.color = e.target.value; view.restyleSource(s); renderList(); });
  on('iSound', 'change', (e) => {
    const v = e.target.value;
    const wasDefaultName = !s.presetId ? s.name === s.fileName?.replace(/\.[^.]+$/, '') : PRESETS.find((p) => p.id === s.presetId)?.name === s.name;
    if (v === '__file') {
      s.presetId = null;
      s.buffer = s.fileBuffer;
      if (wasDefaultName) s.name = s.fileName.replace(/\.[^.]+$/, '');
    } else {
      s.presetId = v;
      s.buffer = presetBuffer(v);
      if (wasDefaultName) s.name = PRESETS.find((p) => p.id === v).name;
    }
    s.voice.setBuffer(s.buffer);
    view.restyleSource(s);
    renderList();
    $('#iName').value = s.name;
  });
  on('iFile', 'change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const buf = await engine.decodeFile(f);
      s.fileName = f.name; s.fileBuffer = buf; s.buffer = buf; s.presetId = null;
      s.name = f.name.replace(/\.[^.]+$/, '');
      s.voice.setBuffer(buf);
      view.restyleSource(s);
      renderList();
      renderInspector();
    } catch {
      toast(`Couldn't decode “${f.name}”.`);
    }
  });
  on('iGain', 'input', () => { s.gain = num('iGain'); out('iGain'); applyGains(); });
  on('iRate', 'input', () => {
    let r = num('iRate');
    const snap = [0.5, 1, 2].find((v) => Math.abs(r - v) < 0.04);
    if (snap) { r = snap; $('#iRate').value = r; }
    s.rate = r; out('iRate'); s.voice.setRate(r);
  });
  on('iRate', 'change', () => s.voice.resync()); // realign to the beat when the slider is released
  const polar = () => {
    out('iAz'); out('iEl'); out('iDist');
    s.pos.copy(clampPosition(polarToPos(num('iAz'), num('iEl'), num('iDist'))));
    if (s.motion.type !== 'none') initMotion(s);
  };
  on('iAz', 'input', polar);
  on('iEl', 'input', polar);
  on('iDist', 'input', polar);
  on('iMotion', 'change', (e) => { s.motion.type = e.target.value; initMotion(s); });
  on('iSpeed', 'input', () => { s.motion.speed = num('iSpeed'); out('iSpeed'); });
  on('iRolloff', 'input', () => { s.rolloff = num('iRolloff'); out('iRolloff'); s.voice.setRolloff(s.rolloff); });
  on('iDup', 'click', () => duplicate(s));
  on('iDel', 'click', () => removeSource(s));

  lastPosKey = '';
  updatePositionFields();
}

function renderListLabel(s) {
  const li = document.querySelector(`#sourceList li[data-id="${s.id}"] .nm`);
  if (li) li.textContent = s.name;
}

let lastPosKey = '';
function updatePositionFields() {
  const s = state.selected;
  if (!s) return;
  const key = `${s.pos.x.toFixed(3)},${s.pos.y.toFixed(3)},${s.pos.z.toFixed(3)}`;
  if (key === lastPosKey) return;
  lastPosKey = key;
  const { az, el, d } = posToPolar(s.pos);
  for (const [id, v] of [['iAz', az], ['iEl', el], ['iDist', d]]) {
    const input = document.getElementById(id);
    if (!input || document.activeElement === input) continue;
    input.value = v;
    document.getElementById(`${id}Out`).textContent = FMT[id](v);
  }
  const xyz = $('#iXYZ');
  if (xyz) {
    const f = (v) => (v >= 0 ? ' ' : '') + v.toFixed(2);
    xyz.textContent = `x ${f(s.pos.x)}  y ${f(s.pos.y)}  z ${f(s.pos.z)}  (m)`;
  }
}

function duplicate(s) {
  const p = s.pos.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 6);
  addSource({
    name: `${s.name} copy`, color: s.color, buffer: s.buffer, presetId: s.presetId, fileName: s.fileName,
    fileBuffer: s.fileBuffer, gain: s.gain, rate: s.rate, rolloff: s.rolloff, pos: p,
    motion: { type: s.motion.type, speed: s.motion.speed },
  });
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
}

// ---------- demo scene ----------

function loadDemo() {
  for (const s of [...state.sources]) removeSource(s);
  addPreset('drums', { pos: polarToPos(-35, 0, 2.2) }, { select: false });
  addPreset('guitar', { pos: polarToPos(40, 5, 1.8), gain: 0.7 }, { select: false });
  addPreset('helicopter', { pos: polarToPos(90, 25, 2.2), gain: 0.5, motion: { type: 'orbit', speed: 0.1 } }, { select: false });
  addPreset('bells', { pos: polarToPos(160, 30, 2.6), gain: 0.55 }, { select: false });
  select(null);
}

// ---------- wiring ----------

view.onSelect = (id) => select(state.sources.find((s) => s.id === id) || null);
view.onDragStart = (id) => { const s = state.sources.find((x) => x.id === id); if (s) s.dragging = true; };
view.onDrag = (id, p) => { const s = state.sources.find((x) => x.id === id); if (s) s.pos.copy(p); };
view.onDragEnd = (id) => {
  const s = state.sources.find((x) => x.id === id);
  if (!s) return;
  s.dragging = false;
  if (s.motion.type !== 'none') initMotion(s);
};

$('#presetGrid').innerHTML = PRESETS.map((p) =>
  `<button data-preset="${p.id}" style="--c:${p.color}"><span class="dot" style="--c:${p.color}"></span>${esc(p.name)}</button>`).join('');
$('#presetGrid').addEventListener('click', (e) => {
  const b = e.target.closest('[data-preset]');
  if (b) addPreset(b.dataset.preset);
});

$('#sourceList').addEventListener('click', (e) => {
  const li = e.target.closest('li[data-id]');
  if (!li) return;
  const s = state.sources.find((x) => x.id === +li.dataset.id);
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'mute') { s.muted = !s.muted; applyGains(); renderList(); return; }
  if (act === 'solo') { s.solo = !s.solo; applyGains(); renderList(); return; }
  select(s);
});

$('#fileInput').addEventListener('change', (e) => { addFiles(e.target.files); e.target.value = ''; });

$('#playBtn').addEventListener('click', () => (state.playing ? stop() : play()));
$('#recBtn').addEventListener('click', () => (recorder ? stopRecording() : startRecording()));

function setOutputMode(mode) {
  engine.setPanningModel(mode);
  for (const b of document.querySelectorAll('#outputMode button')) b.classList.toggle('active', b.dataset.mode === mode);
}
$('#outputMode').addEventListener('click', (e) => {
  const b = e.target.closest('[data-mode]');
  if (b) setOutputMode(b.dataset.mode);
});

$('#masterVol').addEventListener('input', (e) => engine.setMasterVolume(+e.target.value));
$('#reverb').addEventListener('input', (e) => engine.setReverb(+e.target.value));
engine.setReverb(+$('#reverb').value);

// ---------- output device (Chrome / Edge) ----------

const OUTPUT_KEY = 'spatialwave.outputDevice';
const SHOW_NAMES = '__show-names';
let currentOutput = 'default';

function fillOutputSelect(opts) {
  const sel = $('#outputSelect');
  if (!opts.some(([id]) => id === currentOutput)) currentOutput = 'default';
  sel.innerHTML = opts.map(([id, name]) => `<option value="${esc(id)}">${esc(name)}</option>`).join('');
  sel.value = currentOutput;
  sel.title = sel.selectedOptions[0]?.textContent || '';
}

/** Rebuilds the Output dropdown. Returns false if the selected device has disappeared.
 *  The dropdown always keeps "System default", even if the device lookup fails or stalls. */
async function refreshOutputs() {
  const opts = [['default', 'System default']];
  let devices = [];
  try {
    devices = await Promise.race([
      engine.listOutputs(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('device lookup timed out')), 3000)),
    ]);
  } catch (err) {
    console.warn('Could not list audio outputs', err);
  }
  for (const d of devices) {
    // Chrome adds "default" and "communications" aliases of real devices; the real ones are listed too.
    if (!d.deviceId || d.deviceId === 'default' || d.deviceId === 'communications') continue;
    opts.push([d.deviceId, d.label || `Output ${opts.length}`]);
  }
  if (!devices.some((d) => d.label) && navigator.mediaDevices?.getUserMedia) {
    opts.push([SHOW_NAMES, 'Show device names…']);
  }
  const stillThere = opts.some(([id]) => id === currentOutput);
  fillOutputSelect(opts);
  return stillThere;
}

async function selectOutput(id, { quiet = false } = {}) {
  try {
    await engine.setOutputDevice(id);
    currentOutput = id;
    localStorage.setItem(OUTPUT_KEY, id);
    $('#outputSelect').value = id;
    $('#outputSelect').title = $('#outputSelect').selectedOptions[0]?.textContent || '';
    if (!quiet) toast(`Output: ${$('#outputSelect').selectedOptions[0]?.textContent}`);
  } catch (err) {
    console.warn('Could not switch output', err);
    $('#outputSelect').value = currentOutput;
    if (!quiet) toast("Couldn't switch to that output device.");
  }
}

/** Browsers hide device names until the page has microphone permission. We ask once and
 *  immediately stop the microphone: nothing is recorded, it only reveals the names. */
async function showDeviceNames() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
  } catch {
    toast('Without microphone permission the browser keeps device names hidden.');
  }
  await refreshOutputs();
}

if (engine.canSelectOutput) {
  $('#outputWrap').hidden = false;
  fillOutputSelect([['default', 'System default'], [SHOW_NAMES, 'Show device names…']]); // usable right away
  $('#outputSelect').addEventListener('change', (e) => {
    if (e.target.value === SHOW_NAMES) {
      e.target.value = currentOutput;
      showDeviceNames();
    } else {
      selectOutput(e.target.value);
    }
  });
  navigator.mediaDevices.addEventListener('devicechange', async () => {
    if (!(await refreshOutputs())) {
      await selectOutput('default', { quiet: true });
      toast('Output device disconnected. Switched to the system default.');
    }
  });
  refreshOutputs().then(() => {
    const saved = localStorage.getItem(OUTPUT_KEY);
    const sel = $('#outputSelect');
    if (saved && saved !== 'default' && [...sel.options].some((o) => o.value === saved)) {
      selectOutput(saved, { quiet: true });
    }
  });
}

$('#headYaw').addEventListener('input', (e) => {
  const deg = +e.target.value;
  engine.setListenerYaw(deg);
  view.setHeadYaw(deg);
  $('#yawOut').textContent = `${deg}° ${deg === 0 ? '' : deg > 0 ? 'right' : 'left'}`;
});

$('#demoBtn').addEventListener('click', loadDemo);
$('#clearBtn').addEventListener('click', () => { for (const s of [...state.sources]) removeSource(s); });

document.querySelector('.view-btns').addEventListener('click', (e) => {
  const b = e.target.closest('[data-view]');
  if (!b) return;
  view.setView(b.dataset.view);
  for (const x of document.querySelectorAll('.view-btns button')) x.classList.toggle('active', x === b);
});

$('#heightMode').addEventListener('click', (e) => {
  view.heightMode = !view.heightMode;
  e.currentTarget.classList.toggle('on', view.heightMode);
});

document.querySelectorAll('[data-start]').forEach((b) => b.addEventListener('click', () => {
  setOutputMode(b.dataset.start);
  $('#splash').classList.add('hidden');
  play();
}));

window.addEventListener('keydown', (e) => {
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' && document.activeElement.type === 'text') return;
  if (tag === 'SELECT' || !$('#splash').classList.contains('hidden')) return;
  if (e.code === 'Space') { e.preventDefault(); state.playing ? stop() : play(); }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && state.selected) { e.preventDefault(); removeSource(state.selected); }
  else if (e.key === 'Escape') select(null);
});

// drag & drop audio files
let dragDepth = 0;
window.addEventListener('dragenter', (e) => {
  if (![...e.dataTransfer.types].includes('Files')) return;
  dragDepth++;
  $('#dropOverlay').classList.add('show');
});
window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('#dropOverlay').classList.remove('show'); } });
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  $('#dropOverlay').classList.remove('show');
  if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
});

// ---------- main loop ----------

const meter = $('#meter');
const meterCtx = meter.getContext('2d');
let meterLevel = 0;

function drawMeter() {
  const lv = state.playing ? engine.level() : 0;
  meterLevel = Math.max(lv, meterLevel * 0.92);
  const w = meter.width, h = meter.height;
  meterCtx.clearRect(0, 0, w, h);
  const db = 20 * Math.log10(meterLevel + 1e-6);
  const frac = Math.max(0, Math.min(1, (db + 48) / 48));
  const g = meterCtx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, '#4cc9f0');
  g.addColorStop(0.75, '#7f5cff');
  g.addColorStop(1, '#ff5d73');
  meterCtx.fillStyle = g;
  meterCtx.fillRect(0, 0, w * frac, h);
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;

  const dots = document.querySelectorAll('#sourceList li[data-id] .dot');
  state.sources.forEach((s, i) => {
    if (state.playing) stepMotion(s, dt);
    s.voice.setPosition(s.pos);
    s.level = Math.max(s.voice.level(), s.level * 0.88);
    view.updateSource(s, s.level);
    dots[i]?.style.setProperty('--lv', Math.min(1, s.level * 4).toFixed(2));
  });

  updatePositionFields();
  if (recorder) $('#recBtn').textContent = `■ ${((performance.now() - recStart) / 1000).toFixed(0)}s`;
  drawMeter();
  view.render(dt);
  requestAnimationFrame(frame);
}

loadDemo();
renderInspector();
requestAnimationFrame(frame);

// Exposed for debugging in the console.
window.spatialwave = { engine, view, state, FLOOR_Y };
