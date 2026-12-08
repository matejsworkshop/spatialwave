// Web Audio engine: one PannerNode per sound, a shared reverb and a limiter.
// Coordinates match three.js: listener at the origin, facing -Z, +Y is up, 1 unit = 1 metre.

export class AudioEngine {
  constructor() {
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = (this.ctx = new AC({ latencyHint: 'interactive' }));
    this.panningModel = 'HRTF';
    this.voices = new Set();
    // Shared transport clock: context time at which "beat 0" happened, or null when stopped.
    // Every voice derives its loop position from it, so sounds added or changed mid-play stay in sync.
    this.transportStart = null;

    this.bus = ctx.createGain();
    this.dry = ctx.createGain();
    this.convolver = ctx.createConvolver();
    this.convolver.buffer = makeImpulse(ctx, 2.4);
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.15;
    this.master = ctx.createGain();
    this.master.gain.value = 0.8;

    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -6;
    this.limiter.knee.value = 6;
    this.limiter.ratio.value = 12;
    this.limiter.attack.value = 0.003;
    this.limiter.release.value = 0.25;

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.meterData = new Float32Array(this.analyser.fftSize);

    this.bus.connect(this.dry).connect(this.master);
    this.bus.connect(this.convolver).connect(this.wet).connect(this.master);
    this.master.connect(this.limiter).connect(this.analyser).connect(ctx.destination);

    if (ctx.createMediaStreamDestination) {
      this.recordDest = ctx.createMediaStreamDestination();
      this.limiter.connect(this.recordDest);
    }

    this.setListenerYaw(0);
  }

  /** True when the browser lets a page pick its audio output (Chrome / Edge 110+). */
  get canSelectOutput() {
    return typeof this.ctx.setSinkId === 'function' && !!navigator.mediaDevices?.enumerateDevices;
  }

  /** Audio output devices. Labels are empty until the page has had microphone permission. */
  async listOutputs() {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === 'audiooutput');
  }

  /** Sends all sound to a device; 'default' or '' = the system default output. */
  async setOutputDevice(deviceId) {
    await this.ctx.setSinkId(deviceId === 'default' ? '' : deviceId);
  }

  resume() {
    return this.ctx.state === 'running' ? Promise.resolve() : this.ctx.resume();
  }

  createVoice() {
    const v = new Voice(this);
    this.voices.add(v);
    return v;
  }

  /** Mono Float32Array -> AudioBuffer */
  bufferFromSamples(data) {
    const buf = this.ctx.createBuffer(1, data.length, this.ctx.sampleRate);
    buf.copyToChannel(data, 0);
    return buf;
  }

  /** Decodes an audio file and downmixes it to mono, since each sound is a point source. */
  async decodeFile(file) {
    const decoded = await this.ctx.decodeAudioData(await file.arrayBuffer());
    if (decoded.numberOfChannels === 1) return decoded;
    const mono = new Float32Array(decoded.length);
    for (let c = 0; c < decoded.numberOfChannels; c++) {
      const ch = decoded.getChannelData(c);
      for (let i = 0; i < ch.length; i++) mono[i] += ch[i] / decoded.numberOfChannels;
    }
    return this.bufferFromSamples(mono);
  }

  setPanningModel(model) {
    this.panningModel = model;
    for (const v of this.voices) v.panner.panningModel = model;
  }

  setMasterVolume(v) { this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03); }
  setReverb(v) {
    const t = this.ctx.currentTime;
    this.wet.gain.setTargetAtTime(v * 0.9, t, 0.03);
    this.dry.gain.setTargetAtTime(1 - v * 0.35, t, 0.03);
  }

  /** Turns the listener. Positive degrees = turn right. */
  setListenerYaw(deg) {
    const a = (deg * Math.PI) / 180;
    const fx = Math.sin(a), fz = -Math.cos(a);
    const l = this.ctx.listener;
    if (l.forwardX) {
      const t = this.ctx.currentTime;
      l.positionX.value = 0; l.positionY.value = 0; l.positionZ.value = 0;
      l.forwardX.setTargetAtTime(fx, t, 0.02);
      l.forwardY.setTargetAtTime(0, t, 0.02);
      l.forwardZ.setTargetAtTime(fz, t, 0.02);
      l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
    } else {
      l.setPosition(0, 0, 0);
      l.setOrientation(fx, 0, fz, 0, 1, 0);
    }
  }

  /** RMS level of the final mix, 0..~1 */
  level() {
    this.analyser.getFloatTimeDomainData(this.meterData);
    return rms(this.meterData);
  }
}

/** Fade time (s) when a sound starts or stops: short enough to be inaudible, long enough to avoid pops. */
const FADE = 0.015;

class Voice {
  constructor(engine) {
    const ctx = engine.ctx;
    this.engine = engine;
    this.ctx = ctx;
    this.buffer = null;
    this.src = null;
    this.rate = 1;
    this.pos = null;

    this.gain = ctx.createGain();
    this.panner = ctx.createPanner();
    this.panner.panningModel = engine.panningModel;
    this.panner.distanceModel = 'inverse';
    this.panner.refDistance = 1;
    this.panner.maxDistance = 100;
    this.panner.rolloffFactor = 1;

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 512;
    this.data = new Float32Array(this.analyser.fftSize);

    this.gain.connect(this.panner).connect(engine.bus);
    this.gain.connect(this.analyser);
  }

  setBuffer(buffer) {
    const wasPlaying = !!this.src;
    this.stop();
    this.buffer = buffer;
    if (wasPlaying) this.start();
  }

  start(when = this.ctx.currentTime + 0.02) {
    if (!this.buffer || this.src) return;
    const s = this.ctx.createBufferSource();
    s.buffer = this.buffer;
    s.loop = true;
    s.playbackRate.value = this.rate;

    // Each playback gets its own short fade-in. Joining a loop mid-waveform (or a loop whose
    // first sample isn't zero) would otherwise jump straight from silence and make a pop.
    const fade = this.ctx.createGain();
    fade.gain.setValueAtTime(0, when);
    fade.gain.linearRampToValueAtTime(1, when + FADE);
    s.connect(fade).connect(this.gain);

    // Join the transport at the right point in the loop instead of starting from the top.
    const t0 = this.engine.transportStart;
    const elapsed = t0 == null ? 0 : Math.max(0, when - t0);
    const offset = (elapsed * this.rate) % this.buffer.duration;
    s.start(when, offset);
    this.src = s;
    this.fade = fade;
  }

  /** Restarts the loop aligned to the transport (e.g. after a pitch change drifted it). */
  resync() {
    if (!this.src) return;
    this.stop();
    this.start();
  }

  stop() {
    if (!this.src) return;
    // Fade out before stopping, for the same reason as the fade-in: no hard cut, no pop.
    const s = this.src, fade = this.fade;
    const t = this.ctx.currentTime;
    fade.gain.cancelScheduledValues(t);
    fade.gain.setValueAtTime(fade.gain.value, t);
    fade.gain.linearRampToValueAtTime(0, t + FADE);
    try { s.stop(t + FADE + 0.005); } catch { /* already stopped */ }
    s.onended = () => { s.disconnect(); fade.disconnect(); };
    this.src = null;
    this.fade = null;
  }

  setGain(v) { this.gain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02); }

  setRate(r) {
    this.rate = r;
    if (this.src) this.src.playbackRate.setTargetAtTime(r, this.ctx.currentTime, 0.02);
  }

  setRolloff(r) { this.panner.rolloffFactor = r; }

  setPosition(p) {
    const prev = this.pos;
    if (prev && prev.x === p.x && prev.y === p.y && prev.z === p.z) return;
    this.pos = { x: p.x, y: p.y, z: p.z };
    const pn = this.panner;
    if (pn.positionX) {
      if (!prev) {
        pn.positionX.value = p.x; pn.positionY.value = p.y; pn.positionZ.value = p.z;
      } else {
        const t = this.ctx.currentTime;
        pn.positionX.setTargetAtTime(p.x, t, 0.015);
        pn.positionY.setTargetAtTime(p.y, t, 0.015);
        pn.positionZ.setTargetAtTime(p.z, t, 0.015);
      }
    } else {
      pn.setPosition(p.x, p.y, p.z);
    }
  }

  level() {
    if (!this.src) return 0;
    this.analyser.getFloatTimeDomainData(this.data);
    return rms(this.data);
  }

  dispose() {
    this.stop();
    this.engine.voices.delete(this);
    // Disconnect only after the fade-out has finished, otherwise the cut itself pops.
    setTimeout(() => {
      this.gain.disconnect();
      this.panner.disconnect();
    }, (FADE + 0.05) * 1000);
  }
}

function rms(data) {
  let sum = 0;
  for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
  return Math.sqrt(sum / data.length);
}

/** Synthetic stereo room impulse response: decaying noise that gets darker over time. */
function makeImpulse(ctx, seconds) {
  const sr = ctx.sampleRate;
  const len = Math.floor(seconds * sr);
  const ir = ctx.createBuffer(2, len, sr);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const x = Math.random() * 2 - 1;
      const k = 0.9 - 0.75 * t; // lowpass closes as the tail decays
      lp += k * (x - lp);
      d[i] = i < sr * 0.012 ? 0 : lp * Math.pow(1 - t, 3.5);
    }
  }
  return ir;
}
