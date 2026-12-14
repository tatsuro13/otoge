'use strict';

// A continuous bed, plus four isolated pad strikes in half-second slots.
const banks = new Map();
function loadBank(id, bed, kit) {
  const bank = banks.get(id);
  if (!bank) return;
  function decode(data) {
    let state = bank.seed;
    const bytes = atob(data);
    const buffer = new Uint8Array(bytes.length);
    for (let i = 0; i < bytes.length; i++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      buffer[i] = bytes.charCodeAt(bytes.length - i - 1) ^ (state >>> 24);
    }
    return buffer.buffer;
  }
  try {
    bank.resolve([decode(bed), decode(kit)]);
  } catch (error) {
    bank.reject(error);
  }
}

const sampleBank = typeof module !== 'undefined' ? require('./music/voices.js') : instrumentSamples;

// Unpack only the nearest recorded note. Do the rate conversion once, off
// the input path, so each live press starts at the pick or hammer transient.
function makeTone(ctx, instrument, pitch) {
  const bank = sampleBank[instrument];
  const root = Object.keys(bank).reduce((a, b) =>
    Math.abs(a - pitch) <= Math.abs(b - pitch) ? a : b,
  );
  const bytes = atob(bank[root]);
  const pcm = new Int16Array(bytes.length / 2);
  for (let i = 0; i < pcm.length; i++) {
    pcm[i] = bytes.charCodeAt(i * 2) | (bytes.charCodeAt(i * 2 + 1) << 8);
  }
  const step = (sampleBank.rate / ctx.sampleRate) * 2 ** ((pitch - root) / 12);
  const length = Math.floor((pcm.length / 2 - 2) / step);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const out = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      const pos = i * step;
      const frame = Math.floor(pos);
      const t = pos - frame;
      const j = frame * 2 + ch;
      // Cubic interpolation between adjacent stereo frames.
      const a = frame ? pcm[j - 2] : 0,
        b = pcm[j],
        c = pcm[j + 2],
        d = pcm[j + 4];
      const slope = c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a));
      out[i] = (b + 0.5 * t * slope) / 32768;
    }
  }
  return buffer;
}

// Give passing notes a short release. Let a phrase ending breathe, including
// when the lead moves to the automatic accompaniment in a drum section.
function envelope(note) {
  const gap = Math.min(0.65, note.gap ?? 0.55);
  const hold = note.length || Math.min(0.11, gap * 0.3);
  const decay = note.length ? 0.17 : Math.max(0.075, gap * 0.39);
  return { hold, decay, end: hold + decay * 6 };
}

// Mix only the non-player parts into the decoded bed, once before playback.
// They follow its clock exactly, including on resume, without timers.
function addSupport(bed, kit, tones, support) {
  const rate = bed.sampleRate;
  for (const n of support) {
    const sample = n.drum ? kit : tones.get(n.pitch);
    const offset = n.drum ? Math.round(n.lane * 0.5 * rate) : 0;
    const start = Math.round(n.time * rate);
    const env = n.drum ? null : envelope(n);
    const sustain = env ? Math.round(env.hold * rate) : 0;
    const frames = Math.min(
      bed.length - start,
      sample.length - offset,
      Math.round(rate * (env ? env.end : 0.48)),
    );
    const decay = env ? Math.exp(-1 / (env.decay * rate)) : 1;
    for (let c = 0; c < bed.numberOfChannels; c++) {
      const src = sample.getChannelData(c),
        dest = bed.getChannelData(c);
      let gain = n.velocity;
      for (let i = 0; i < frames; i++) {
        dest[start + i] += gain * src[offset + i];
        if (!n.drum && i >= sustain) gain *= decay;
      }
    }
  }
}

class Player {
  voices = new Set();
  tones = new Map();

  async unlock() {
    if (!this.ctx) {
      const ctx = (this.ctx = new AudioContext({ latencyHint: 'interactive' }));
      this.out = ctx.createGain();
      this.out.connect(ctx.destination);
      this.keys = ctx.createGain();
      this.keys.connect(this.out);
    }
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }
  setLevels(volume, melody) {
    if (!this.ctx) return;
    // Reserve headroom for the kick and a melody note landing together.
    this.out.gain.setTargetAtTime((0.87 * volume) / 100, this.ctx.currentTime, 0.008);
    this.keys.gain.setTargetAtTime(melody / 100, this.ctx.currentTime, 0.008);
  }
  async readBank({ id, source }) {
    const script = document.createElement('script');
    script.src = 'music/' + id + '.js';
    try {
      const data = await new Promise((resolve, reject) => {
        banks.set(id, { seed: source, resolve, reject });
        script.onerror = reject;
        document.head.append(script);
      });
      return await Promise.all(data.map((bytes) => this.ctx.decodeAudioData(bytes)));
    } finally {
      banks.delete(id);
      script.remove();
    }
  }
  tone(id, pitch) {
    if (this.instrument !== id) {
      this.tones.clear();
      this.instrument = id;
    }
    if (!this.tones.has(pitch)) this.tones.set(pitch, makeTone(this.ctx, id, pitch));
    return this.tones.get(pitch);
  }
  async prepare(track, { notes, support, difficulty }, instrument = track.instrument) {
    this.stop();
    for (const n of [...notes, ...support]) {
      if (!n.drum) this.tone(instrument, n.pitch);
    }
    const arrangement = track.id + '-' + difficulty + '-' + instrument;
    if (this.current !== arrangement) {
      const [bed, kit] = await this.readBank(track);
      addSupport(bed, kit, this.tones, support);
      this.backing = bed;
      this.kit = kit;
      this.current = arrangement;
    }
  }
  schedule(position, wait) {
    this.stop();
    const ctx = this.ctx;
    const src = (this.source = ctx.createBufferSource());
    src.buffer = this.backing;
    this.music = ctx.createGain();
    this.music.gain.value = 0.85;
    src.connect(this.music).connect(this.out);
    this.epoch = ctx.currentTime + wait - position;
    src.start(this.epoch + position, position);
  }
  clock() {
    const ctx = this.ctx;
    const stamp = ctx.getOutputTimestamp?.();
    if (stamp?.performanceTime && stamp.contextTime > 0 && ctx.state === 'running') {
      const age = (performance.now() - stamp.performanceTime) / 1000;
      if (Math.abs(age) < 0.1)
        return Math.min(ctx.currentTime, stamp.contextTime + age) - this.epoch;
    }
    return ctx.currentTime - (ctx.outputLatency || 0) - this.epoch;
  }
  stop() {
    if (this.source) {
      const now = this.ctx.currentTime;
      this.music.gain.setTargetAtTime(0, now, 0.004);
      this.source.stop(now + 0.022);
      this.source = null;
    }
    for (const voice of this.voices) this.fade(voice, 0.008);
    if (this.clicks) this.clicks.forEach((o) => o.stop());
    this.clicks = [];
  }
  count(period) {
    const ctx = this.ctx;
    for (let i = 0; i < 3; i++) {
      const o = ctx.createOscillator(),
        g = ctx.createGain();
      const t = ctx.currentTime + i * period;
      o.frequency.value = i === 2 ? 1320 : 880;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.1, t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      o.connect(g).connect(this.out);
      o.start(t);
      o.stop(t + 0.095);
      this.clicks.push(o);
    }
  }

  // A new press always starts one voice at its own attack. Even repeated notes
  // on the same lane ring out independently, under the same accompaniment.
  hit(note, accent = false, resumeAt = null) {
    const elapsed = resumeAt === null ? 0 : Math.max(0, resumeAt - note.time);
    if (resumeAt !== null && elapsed >= note.length) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource(),
      gain = ctx.createGain();
    src.buffer = note.drum ? this.kit : this.tones.get(note.pitch);
    const now = ctx.currentTime;
    const level = note.velocity * (accent ? 1.065 : 1);
    const volume = gain.gain;
    volume.setValueAtTime(elapsed ? 0 : level, now);
    let duration = 0.48;
    if (!note.drum) {
      const { hold, decay, end } = envelope(note);
      duration = Math.min(end, src.buffer.duration) - elapsed;
      if (elapsed) volume.linearRampToValueAtTime(level, now + 0.009);
      volume.setTargetAtTime(0, now + Math.max(0.009, hold - elapsed), decay);
    }
    src.connect(gain).connect(this.keys);
    const voice = { src, gain, note };
    this.voices.add(voice);
    src.onended = () => this.voices.delete(voice);
    src.start(now, note.drum ? note.lane * 0.5 : elapsed, duration);
  }
  fade(voice, seconds) {
    const now = this.ctx.currentTime;
    const volume = voice.gain.gain;
    const current = volume.value;
    volume.cancelScheduledValues(now);
    volume.setValueAtTime(current, now);
    volume.linearRampToValueAtTime(0, now + seconds);
    voice.src.stop(now + seconds + 0.001);
    this.voices.delete(voice);
  }
  release(note) {
    for (const voice of this.voices) {
      if (voice.note === note) this.fade(voice, 0.065);
    }
  }
  audition(instrument, note) {
    this.tone(instrument, note.pitch);
    this.hit(note);
  }
}

if (typeof module !== 'undefined') module.exports = { Player, makeTone, addSupport };
