// Built-in sounds, synthesized in code so the site needs no audio assets.
// Every generator returns a mono Float32Array that loops seamlessly.

const TAU = Math.PI * 2;

// Shared tempo: every built-in loop is 120 BPM and its length divides one 2-bar phrase (4 s),
// so loops started on the same clock stay locked together.
export const BPM = 120;
const BEAT = 60 / BPM;

export const PRESETS = [
  // music (Am–F–C–G, so these all fit together)
  { id: 'drums', name: 'Drum loop', color: '#ff5d73' },
  { id: 'bass', name: 'Bass line', color: '#e85d04', gain: 0.4 },
  { id: 'guitar', name: 'Acoustic guitar', color: '#ffd166' },
  { id: 'arp', name: 'Synth arp', color: '#4cc9f0' },
  { id: 'pad', name: 'Synth pad', color: '#9d4edd', gain: 0.45 },
  { id: 'bells', name: 'Bells', color: '#c77dff' },
  { id: 'shaker', name: 'Shaker', color: '#f4a261' },
  { id: 'clap', name: 'Hand claps', color: '#ffafcc' },
  { id: 'marimba', name: 'Marimba', color: '#dda15e' },
  // everyday & nature
  { id: 'clock', name: 'Ticking clock', color: '#e9edc9' },
  { id: 'phone', name: 'Phone ringing', color: '#ef476f' },
  { id: 'steps', name: 'Footsteps', color: '#f8961e' },
  { id: 'typing', name: 'Keyboard typing', color: '#adb5bd' },
  { id: 'helicopter', name: 'Helicopter', color: '#90be6d', gain: 0.6 },
  { id: 'heart', name: 'Heartbeat', color: '#d62828' },
  { id: 'birds', name: 'Birdsong', color: '#80ed99' },
  { id: 'owl', name: 'Owl', color: '#bc6c25' },
  { id: 'crickets', name: 'Crickets', color: '#b5e48c' },
  { id: 'rain', name: 'Rain', color: '#8ecae6' },
  { id: 'waves', name: 'Ocean waves', color: '#48cae4', gain: 0.6 },
  { id: 'drip', name: 'Water drips', color: '#00b4d8' },
  { id: 'campfire', name: 'Campfire', color: '#fb8500', gain: 1.1 },
  { id: 'chimes', name: 'Wind chimes', color: '#cdb4db', gain: 0.6 },
  { id: 'beep', name: 'Beeper', color: '#06d6a0' },
];

export function renderPreset(id, sr) {
  const gen = GENERATORS[id];
  if (!gen) throw new Error(`Unknown preset: ${id}`);
  const data = gen(sr);
  normalize(data, 0.8);
  return data;
}

const GENERATORS = {
  drums, bass, guitar, arp, pad, bells, shaker, clap, marimba, clock, phone, steps, typing, helicopter, heart,
  birds, owl, crickets, rain, waves, drip, campfire, chimes, beep,
};

// ---------- helpers ----------

function rng(seed) {
  // mulberry32: deterministic noise so presets sound the same every time
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalize(data, peak) {
  let max = 0;
  for (let i = 0; i < data.length; i++) max = Math.max(max, Math.abs(data[i]));
  if (max > 0) {
    const k = peak / max;
    for (let i = 0; i < data.length; i++) data[i] *= k;
  }
}

// Adds a sample with wrap-around so events near the end bleed into the start (seamless loop).
function add(out, i, v) { out[i % out.length] += v; }

const midiHz = (m) => 440 * Math.pow(2, (m - 69) / 12);

const CHORDS = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]; // Am F C G, one per bar half (1 s)

/** Resonant 2-pole bandpass (returns a new array); q = sharpness. */
function resonate(input, sr, freq, q) {
  const out = new Float32Array(input.length);
  const w = TAU * freq / sr, r = 1 - w / (2 * q);
  const a1 = 2 * r * Math.cos(w), a2 = -r * r;
  let y1 = 0, y2 = 0;
  for (let i = 0; i < input.length; i++) {
    const y = (1 - r) * input[i] + a1 * y1 + a2 * y2;
    out[i] = y; y2 = y1; y1 = y;
  }
  return out;
}

// One cycle of a 10-harmonic saw, used as a lookup table where many oscillators run at once.
const SAW_N = 4096;
const SAW_TABLE = new Float32Array(SAW_N);
for (let i = 0; i < SAW_N; i++) for (let h = 1; h <= 10; h++) SAW_TABLE[i] += Math.sin(TAU * h * i / SAW_N) / h;

/** Band-limited saw by summing harmonics below ~8 kHz. */
function saw(f, t, maxH = 30) {
  let v = 0;
  for (let h = 1; h <= maxH && h * f < 8000; h++) v += Math.sin(TAU * f * h * t) / h;
  return v;
}

// ---------- generators ----------

function drums(sr) {
  const step = BEAT / 4;
  const steps = 32;
  const out = new Float32Array(Math.round(step * steps * sr));
  const rand = rng(7);
  const kick = [0, 8, 10, 16, 24, 27];
  const snare = [4, 12, 20, 28];
  const ghost = [15, 31];

  for (let s = 0; s < steps; s++) {
    const at = Math.round(s * step * sr);
    if (kick.includes(s)) {
      let ph = 0;
      for (let j = 0, n = 0.45 * sr; j < n; j++) {
        const t = j / sr;
        ph += TAU * (46 + 115 * Math.exp(-t * 28)) / sr;
        add(out, at + j, Math.sin(ph) * Math.exp(-t * 7));
      }
    }
    if (snare.includes(s) || ghost.includes(s)) {
      const g = ghost.includes(s) ? 0.25 : 0.9;
      let prev = 0;
      for (let j = 0, n = 0.25 * sr; j < n; j++) {
        const t = j / sr;
        const x = rand() * 2 - 1;
        const hp = x - prev * 0.6; prev = x;
        add(out, at + j, g * (hp * 0.45 * Math.exp(-t * 17) + Math.sin(TAU * 186 * t) * 0.5 * Math.exp(-t * 30)));
      }
    }
    if (s % 2 === 0 || s === 14 || s === 30) {
      const open = s === 14 || s === 30;
      const g = open ? 0.28 : (s % 4 === 2 ? 0.26 : 0.16);
      const decay = open ? 0.16 : 0.035;
      let prev = 0;
      for (let j = 0, n = decay * 5 * sr; j < n; j++) {
        const t = j / sr;
        const x = rand() * 2 - 1;
        add(out, at + j, (x - prev) * 0.5 * g * Math.exp(-t / decay));
        prev = x;
      }
    }
  }
  return out;
}

function arp(sr) {
  const step = BEAT / 4;
  const chords = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]; // Am F C G
  const pattern = [0, 1, 2, 3, 2, 1, 3, 2];
  const out = new Float32Array(Math.round(step * 32 * sr));

  chords.forEach((ch, ci) => {
    // bass note under each chord
    const bassAt = Math.round(ci * 8 * step * sr);
    const fb = midiHz(ch[0] - 12);
    for (let j = 0, n = 8 * step * sr; j < n; j++) {
      const t = j / sr;
      const env = Math.min(1, t * 200) * Math.exp(-t * 0.9);
      add(out, bassAt + j, 0.35 * env * (Math.sin(TAU * fb * t) + 0.3 * Math.sin(TAU * 2 * fb * t)));
    }
    // arpeggio
    pattern.forEach((p, k) => {
      const m = p === 3 ? ch[0] + 12 : ch[p];
      const f = midiHz(m + 12);
      const at = Math.round((ci * 8 + k) * step * sr);
      let lp = 0;
      for (let j = 0, n = step * 2.2 * sr; j < n; j++) {
        const t = j / sr;
        let v = 0;
        for (let h = 1; h <= 7; h++) v += Math.sin(TAU * f * h * t) / h;
        lp += 0.35 * (v - lp);
        const env = Math.min(1, t * 300) * Math.exp(-t * 7);
        add(out, at + j, 0.3 * lp * env);
      }
    });
  });
  return out;
}

function guitar(sr) {
  // Fingerpicked nylon-string guitar, Am–F–C–G (same chords as the synth arp, bass and pad).
  // Additive model of a plucked string: harmonic amplitudes follow the pluck position,
  // higher harmonics die away faster, and a slight inharmonicity keeps it from sounding like an organ.
  const eighth = BEAT / 2;
  const out = new Float32Array(Math.round(16 * eighth * sr));
  const rand = rng(42);
  const pattern = [
    [45, 57, 64, 60], // Am: A2 A3 E4 C4
    [41, 57, 65, 60], // F:  F2 A3 F4 C4
    [48, 55, 64, 60], // C:  C3 G3 E4 C4
    [43, 55, 62, 59], // G:  G2 G3 D4 B3
  ];
  const pluckPos = 0.17;
  const ring = 2.6;
  pattern.forEach((notes, ci) => {
    notes.forEach((m, k) => {
      const f = midiHz(m);
      const at = Math.round((ci * 4 + k) * eighth * sr);
      const vel = (k === 0 ? 1 : 0.7) * (0.9 + 0.2 * rand());
      const partials = [];
      for (let h = 1; h <= 18 && h * f < 9000; h++) {
        const amp = Math.abs(Math.sin(h * Math.PI * pluckPos)) / Math.pow(h, 1.15);
        const fh = h * f * Math.sqrt(1 + 0.00008 * h * h);
        const decay = 0.9 + 0.55 * Math.pow(h, 1.25) + f / 400;
        partials.push([fh, amp, decay, rand() * TAU]);
      }
      const n = ring * sr;
      // Each partial is a recursive sine oscillator with a per-sample decay: no sin()/exp() in the loop.
      const P = partials.length;
      const env = new Float64Array(P), fall = new Float64Array(P), c = new Float64Array(P);
      const s1 = new Float64Array(P), s2 = new Float64Array(P);
      partials.forEach(([fh, amp, decay, ph], q) => {
        const w = TAU * fh / sr;
        env[q] = amp; fall[q] = Math.exp(-decay / sr); c[q] = 2 * Math.cos(w);
        s1[q] = Math.sin(ph - w); s2[q] = Math.sin(ph - 2 * w);
      });
      for (let j = 0; j < n; j++) {
        let v = 0;
        for (let q = 0; q < P; q++) {
          const y = c[q] * s1[q] - s2[q];
          s2[q] = s1[q]; s1[q] = y;
          v += env[q] * y;
          env[q] *= fall[q];
        }
        add(out, at + j, vel * v * Math.min(1, j / (0.002 * sr)));
      }
    });
  });
  // gentle body resonance: a soft low-mid boost via a resonant 2-pole filter, mixed in
  const res = resonate(out, sr, 190, 6);
  for (let i = 0; i < out.length; i++) out[i] = out[i] + 0.25 * res[i];
  return out;
}

function bells(sr) {
  const len = 4;
  const out = new Float32Array(len * sr);
  const strikes = [[0, 523.25], [1.5, 659.25], [2.25, 783.99], [3, 587.33]];
  const partials = [[1, 1, 1.1], [2.0, 0.55, 1.7], [2.76, 0.4, 2.3], [5.4, 0.22, 3.4], [8.93, 0.12, 5]];
  for (const [time, f] of strikes) {
    const at = Math.round(time * sr);
    for (let j = 0, n = 3.5 * sr; j < n; j++) {
      const t = j / sr;
      let v = 0;
      for (const [ratio, amp, dec] of partials) v += amp * Math.sin(TAU * f * ratio * t) * Math.exp(-t * dec);
      add(out, at + j, v * Math.min(1, t * 1000));
    }
  }
  return out;
}

function steps(sr) {
  const period = BEAT;
  const out = new Float32Array(Math.round(period * 2 * sr));
  const rand = rng(99);
  for (let k = 0; k < 2; k++) {
    const g = k === 0 ? 1 : 0.8;
    for (const [off, amp] of [[0, 1], [0.06, 0.45]]) {
      const at = Math.round((k * period + off) * sr);
      let lp = 0;
      for (let j = 0, n = 0.2 * sr; j < n; j++) {
        const t = j / sr;
        lp += 0.18 * ((rand() * 2 - 1) - lp);
        const thump = Math.sin(TAU * 75 * t) * Math.exp(-t * 45);
        add(out, at + j, g * amp * (0.6 * thump + 1.3 * lp * Math.exp(-t * 28)));
      }
    }
  }
  return out;
}

function rain(sr) {
  const out = new Float32Array(4 * sr);
  const rand = rng(1234);
  // pink noise bed (Paul Kellet's filter)
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < out.length; i++) {
    const w = rand() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.96900 * b2 + w * 0.1538520; b3 = 0.86650 * b3 + w * 0.3104856;
    b4 = 0.55000 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.0168980;
    out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.05;
    b6 = w * 0.115926;
  }
  // droplets
  for (let d = 0; d < 160; d++) {
    const at = Math.floor(rand() * out.length);
    const f = 1800 + rand() * 3000;
    const amp = 0.05 + rand() * 0.15;
    for (let j = 0, n = 0.03 * sr; j < n; j++) {
      const t = j / sr;
      add(out, at + j, amp * Math.sin(TAU * f * t * (1 + t * 20)) * Math.exp(-t * 180));
    }
  }
  return out;
}

function beep(sr) {
  const out = new Float32Array(Math.round(2 * BEAT * sr));
  const dur = 0.12, fade = 0.005;
  for (const [time, f] of [[0, 1046.5], [BEAT / 2, 1318.5]]) {
    const at = Math.round(time * sr);
    for (let j = 0, n = dur * sr; j < n; j++) {
      const t = j / sr;
      const env = Math.min(1, t / fade, (dur - t) / fade);
      add(out, at + j, Math.sin(TAU * f * t) * env);
    }
  }
  return out;
}

function bass(sr) {
  const eighth = BEAT / 2;
  const out = new Float32Array(Math.round(16 * eighth * sr));
  const roots = [33, 29, 36, 31]; // A1 F1 C2 G1
  const pattern = [0, 12, 0, 7];
  roots.forEach((root, ci) => {
    pattern.forEach((iv, k) => {
      const f = midiHz(root + iv);
      const at = Math.round((ci * 4 + k) * eighth * sr);
      const len = eighth * 0.9;
      let lp = 0;
      for (let j = 0, n = (len + 0.05) * sr; j < n; j++) {
        const t = j / sr;
        const env = Math.min(1, t / 0.004) * Math.exp(-t * 3) * (t < len ? 1 : Math.exp(-(t - len) * 80));
        const cutoff = 0.06 + 0.25 * Math.exp(-t * 18); // filter "pluck"
        lp += cutoff * (saw(f, t, 20) - lp);
        add(out, at + j, env * (0.6 * lp + 0.7 * Math.sin(TAU * f * t)));
      }
    });
  });
  return out;
}

function pad(sr) {
  const out = new Float32Array(Math.round(8 * BEAT * sr));
  const detune = [-0.12, 0, 0.12];
  CHORDS.forEach((ch, ci) => {
    const at = Math.round(ci * 2 * BEAT * sr);
    const len = 2 * BEAT;
    const notes = [ch[0] - 12, ...ch];
    const incs = [];
    for (const m of notes) for (const d of detune) incs.push(midiHz(m + d) * SAW_N / sr);
    const phases = incs.map((_, i) => (i * 0.37 % 1) * SAW_N);
    let lp = 0;
    for (let j = 0, n = (len + 0.6) * sr; j < n; j++) {
      const t = j / sr;
      const env = Math.min(1, t / 0.25) * (t < len ? 1 : Math.exp(-(t - len) * 6));
      let v = 0;
      for (let k = 0; k < incs.length; k++) {
        v += SAW_TABLE[phases[k] | 0];
        phases[k] = (phases[k] + incs[k]) % SAW_N;
      }
      lp += 0.06 * (v - lp);
      add(out, at + j, env * lp);
    }
  });
  return out;
}

function shaker(sr) {
  const out = new Float32Array(Math.round(2 * BEAT * sr)); // 1 s, 16th notes
  const rand = rng(5);
  for (let s = 0; s < 8; s++) {
    const at = Math.round(s * BEAT / 4 * sr);
    const g = s % 2 ? 1 : 0.55;
    let prev = 0;
    for (let j = 0, n = 0.09 * sr; j < n; j++) {
      const t = j / sr;
      const x = rand() * 2 - 1;
      const env = Math.min(1, t / 0.012) * Math.exp(-t * 45);
      add(out, at + j, g * env * (x - prev));
      prev = x;
    }
  }
  return out;
}

function clock(sr) {
  const out = new Float32Array(Math.round(2 * BEAT * sr)); // tick on beat 1, tock on beat 2
  for (const [k, hi, lo] of [[0, 3100, 1500], [1, 2400, 1100]]) {
    const at = Math.round(k * BEAT * sr);
    for (let j = 0, n = 0.05 * sr; j < n; j++) {
      const t = j / sr;
      add(out, at + j, Math.sin(TAU * hi * t) * Math.exp(-t * 320) + 0.6 * Math.sin(TAU * lo * t) * Math.exp(-t * 160));
    }
  }
  return out;
}

function phone(sr) {
  // classic two-bell ring: 1 s of ringing, 1 s of silence
  const out = new Float32Array(Math.round(4 * BEAT * sr));
  for (let j = 0, n = 1.0 * sr; j < n; j++) {
    const t = j / sr;
    const strike = (t * 20) % 1;                         // the clapper hits 20 times a second
    const env = Math.min(1, t / 0.01) * Math.min(1, (1 - t) / 0.03) * (0.6 + 0.4 * Math.exp(-strike * 6));
    const v = Math.sin(TAU * 1250 * t) + 0.8 * Math.sin(TAU * 1450 * t) + 0.3 * Math.sin(TAU * 2900 * t);
    out[j] = env * v;
  }
  return out;
}

function heart(sr) {
  // 60 bpm "lub-dub": one beat per second
  const out = new Float32Array(Math.round(2 * BEAT * sr));
  for (const [time, f, g, dec] of [[0, 52, 1, 22], [0.28, 68, 0.7, 30]]) {
    const at = Math.round(time * sr);
    for (let j = 0, n = 0.25 * sr; j < n; j++) {
      const t = j / sr;
      const env = Math.min(1, t / 0.01) * Math.exp(-t * dec);
      add(out, at + j, g * env * (Math.sin(TAU * f * t) + 0.4 * Math.sin(TAU * 2.1 * f * t)));
    }
  }
  return out;
}

function birds(sr) {
  const out = new Float32Array(Math.round(8 * BEAT * sr));
  const rand = rng(777);
  const chirp = (time, f0, f1, dur, g) => {
    const at = Math.round(time * sr);
    let ph = 0;
    for (let j = 0, n = dur * sr; j < n; j++) {
      const t = j / sr, u = t / dur;
      const f = f0 + (f1 - f0) * u + 250 * Math.sin(TAU * 35 * t);
      ph += TAU * f / sr;
      add(out, at + j, g * Math.sin(Math.PI * u) ** 2 * Math.sin(ph));
    }
  };
  // two birds: one whistles rising phrases, the other trills
  for (const start of [0.1, 2.3]) {
    chirp(start, 2600, 3800, 0.12, 1);
    chirp(start + 0.18, 2700, 4200, 0.1, 0.9);
    chirp(start + 0.34, 4300, 2500, 0.22, 1);
  }
  for (const start of [1.2, 3.3]) {
    for (let k = 0; k < 7; k++) chirp(start + k * 0.06, 5200 + rand() * 300, 4400, 0.045, 0.55);
  }
  return out;
}

function crickets(sr) {
  const out = new Float32Array(Math.round(2 * BEAT * sr));
  const rand = rng(31);
  for (let g = 0; g < 2; g++) {               // a chirp on every beat
    for (let p = 0; p < 3; p++) {             // each chirp = 3 quick pulses
      const at = Math.round((g * BEAT + p * 0.032) * sr);
      const amp = 0.8 + 0.2 * rand();
      for (let j = 0, n = 0.02 * sr; j < n; j++) {
        const t = j / sr, u = t / 0.02;
        add(out, at + j, amp * Math.sin(Math.PI * u) * Math.sin(TAU * 4600 * t));
      }
    }
  }
  return out;
}

function waves(sr) {
  // one swell every 4 s: noise whose loudness and brightness rise and fall together
  const T = 8 * BEAT;
  const out = new Float32Array(Math.round(T * sr));
  const rand = rng(2024);
  let lp = 0, lp2 = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / sr;
    const swell = Math.sin(Math.PI * t / T) ** 2;
    const k = 0.02 + 0.25 * swell * swell;
    lp += k * ((rand() * 2 - 1) - lp);
    lp2 += 0.5 * (lp - lp2);
    out[i] = lp2 * (0.15 + 0.85 * swell);
  }
  return out;
}

function marimba(sr) {
  // wooden mallet melody over Am–F–C–G; a marimba bar's overtones sit near 4× and 10× the fundamental
  const eighth = BEAT / 2;
  const out = new Float32Array(Math.round(16 * eighth * sr));
  const melody = [76, null, 72, 69, 77, 72, null, 69, 76, 79, 72, null, 74, 71, 67, 71];
  const rand = rng(64);
  melody.forEach((m, k) => {
    if (m == null) return;
    const f = midiHz(m);
    const at = Math.round(k * eighth * sr);
    const vel = 0.8 + 0.2 * rand();
    for (let j = 0, n = 1.2 * sr; j < n; j++) {
      const t = j / sr;
      const v = Math.sin(TAU * f * t) * Math.exp(-t * 4.5)
        + 0.35 * Math.sin(TAU * 3.93 * f * t) * Math.exp(-t * 22)
        + 0.12 * Math.sin(TAU * 9.8 * f * t) * Math.exp(-t * 60)
        + (j < 0.002 * sr ? (rand() * 2 - 1) * 0.3 : 0); // mallet click
      add(out, at + j, vel * v * Math.min(1, t / 0.001));
    }
  });
  return out;
}

function clap(sr) {
  // hand claps on beats 2 and 4: a few quick slaps, then a short tail, focused around 1.1 kHz
  const out = new Float32Array(Math.round(4 * BEAT * sr));
  const rand = rng(11);
  for (const beat of [1, 3]) {
    const at = Math.round(beat * BEAT * sr);
    for (let j = 0, n = 0.25 * sr; j < n; j++) {
      const t = j / sr;
      const slaps = t < 0.03 ? Math.exp(-((t % 0.01) * 300)) : 0;
      const tail = Math.min(1, Math.max(0, (t - 0.02) / 0.002)) * Math.exp(-(t - 0.02) * 22);
      add(out, at + j, (rand() * 2 - 1) * (slaps + 0.7 * tail));
    }
  }
  const band = resonate(out, sr, 1100, 1.6);
  const band2 = resonate(out, sr, 2400, 2);
  for (let i = 0; i < out.length; i++) out[i] = band[i] + 0.5 * band2[i] + 0.08 * out[i];
  return out;
}

function chimes(sr) {
  // wind chimes: tubes tuned to A minor pentatonic, struck at random by the wind
  const T = 8 * BEAT;
  const out = new Float32Array(Math.round(T * sr));
  const rand = rng(303);
  const notes = [81, 84, 86, 88, 91, 93];
  const ratios = [[1, 1, 0.9], [2.76, 0.45, 2], [5.4, 0.22, 4], [8.93, 0.1, 7]];
  let time = 0.05;
  while (time < T - 0.05) {
    const f = midiHz(notes[Math.floor(rand() * notes.length)]);
    const g = 0.35 + 0.65 * rand();
    const at = Math.round(time * sr);
    for (let j = 0, n = 3 * sr; j < n; j++) {
      const t = j / sr;
      let v = 0;
      for (const [r, a, d] of ratios) v += a * Math.sin(TAU * f * r * t) * Math.exp(-t * d);
      add(out, at + j, g * v * Math.min(1, t / 0.0015));
    }
    time += rand() < 0.3 ? 0.06 + rand() * 0.1 : 0.25 + rand() * 0.6; // little clusters, then gaps
  }
  return out;
}

function helicopter(sr) {
  // rotor "chop" 6 times a second, a low engine rumble and a turbine whine
  const T = 8 * BEAT;
  const N = Math.round(T * sr);
  const out = new Float32Array(N);
  const rand = rng(4242);
  const chops = 6 * T;
  for (let c = 0; c < chops; c++) {
    const at = Math.round((c / 6) * sr);
    let lp = 0;
    for (let j = 0, n = 0.14 * sr; j < n; j++) {
      const t = j / sr;
      lp += 0.08 * ((rand() * 2 - 1) - lp);
      add(out, at + j, 1.6 * lp * Math.exp(-t * 30) + 0.5 * Math.sin(TAU * 62 * t) * Math.exp(-t * 35));
    }
  }
  let rumble = 0;
  for (let i = 0; i < N; i++) {
    const t = i / sr;
    rumble += 0.01 * ((rand() * 2 - 1) - rumble);
    const whine = 0.035 * Math.sin(TAU * (1400 * t - (6 / (TAU * 0.5)) * Math.cos(TAU * 0.5 * t)));
    out[i] += 1.2 * rumble + whine;
  }
  return out;
}

function campfire(sr) {
  // low roar of the flames plus random crackles and the odd bigger pop
  const T = 8 * BEAT;
  const N = Math.round(T * sr);
  const out = new Float32Array(N);
  const rand = rng(1999);
  let roar = 0, roar2 = 0;
  for (let i = 0; i < N; i++) {
    const t = i / sr;
    roar += 0.03 * ((rand() * 2 - 1) - roar);
    roar2 += 0.2 * (roar - roar2);
    out[i] = roar2 * (0.8 + 0.2 * Math.sin(TAU * 0.5 * t)) * 0.9;
  }
  for (let k = 0; k < 90; k++) {
    const at = Math.floor(rand() * N);
    const big = rand() < 0.12;
    const g = big ? 0.9 : 0.15 + 0.4 * rand() ** 2;
    const dec = big ? 120 : 500 + rand() * 900;
    let prev = 0;
    for (let j = 0, n = (big ? 0.05 : 0.012) * sr; j < n; j++) {
      const t = j / sr;
      const x = rand() * 2 - 1;
      add(out, at + j, g * (x - prev) * Math.exp(-t * dec) + (big ? 0.4 * Math.sin(TAU * 220 * t) * Math.exp(-t * 90) : 0));
      prev = x;
    }
  }
  return out;
}

function typing(sr) {
  // someone typing: each key gives a click going down, a "thock" at the bottom and a softer release
  const T = 4 * BEAT;
  const out = new Float32Array(Math.round(T * sr));
  const rand = rng(1337);
  const key = (time, g, low) => {
    const at = Math.round(time * sr);
    let prev = 0;
    for (let j = 0, n = 0.13 * sr; j < n; j++) {
      const t = j / sr;
      const x = rand() * 2 - 1;
      const click = (x - prev) * Math.exp(-t * 400);
      const thock = t > 0.008 ? Math.sin(TAU * low * (t - 0.008)) * Math.exp(-(t - 0.008) * 70) * 0.8 : 0;
      const release = t > 0.09 ? (x - prev) * Math.exp(-(t - 0.09) * 500) * 0.4 : 0;
      add(out, at + j, g * (click + thock + release));
      prev = x;
    }
  };
  let time = 0.02, count = 0;
  while (time < T - 0.1) {
    const space = ++count % 6 === 0;
    key(time, space ? 1 : 0.55 + 0.35 * rand(), space ? 140 : 230 + rand() * 90);
    time += 0.09 + rand() * 0.12 + (rand() < 0.1 ? 0.25 : 0); // the odd pause to think
  }
  return out;
}

function drip(sr) {
  // water drops in a cave: a rising "plink" with an echo
  const T = 4 * BEAT;
  const out = new Float32Array(Math.round(T * sr));
  for (const [time, f0, g] of [[0, 900, 1], [0.625, 1150, 0.7], [1.25, 820, 0.85], [1.5, 1300, 0.5]]) {
    for (const [delay, eg] of [[0, 1], [0.13, 0.32], [0.29, 0.12]]) {
      const at = Math.round((time + delay) * sr);
      let ph = 0;
      for (let j = 0, n = 0.12 * sr; j < n; j++) {
        const t = j / sr;
        const f = f0 * (1 + 2.2 * Math.min(1, t / 0.035));
        ph += TAU * f / sr;
        add(out, at + j, g * eg * Math.sin(ph) * Math.exp(-t * 55) * Math.min(1, t / 0.001));
      }
    }
  }
  return out;
}

function owl(sr) {
  // tawny-owl style call: "hoo ... hoo-hoo-hooooo", then quiet
  const T = 8 * BEAT;
  const out = new Float32Array(Math.round(T * sr));
  const rand = rng(77);
  const hoot = (time, dur, f0, vib) => {
    const at = Math.round(time * sr);
    let ph = 0, breath = 0;
    for (let j = 0, n = dur * sr; j < n; j++) {
      const t = j / sr, u = t / dur;
      const f = f0 * (1 + 0.06 * Math.sin(Math.PI * u) - 0.05 * u) * (1 + vib * Math.sin(TAU * 7 * t));
      ph += TAU * f / sr;
      const env = Math.sin(Math.PI * Math.min(1, u * 1.15)) ** 1.5;
      breath += 0.1 * ((rand() * 2 - 1) - breath);
      add(out, at + j, env * (Math.sin(ph) + 0.18 * Math.sin(2 * ph) + 0.25 * breath));
    }
  };
  hoot(0.1, 0.45, 390, 0);
  hoot(1.3, 0.16, 400, 0);
  hoot(1.55, 0.16, 400, 0);
  hoot(1.8, 0.9, 405, 0.015);
  return out;
}
