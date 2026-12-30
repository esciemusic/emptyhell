// EMPTYHELL procedural soundscape.
//
// Everything is synthesized with WebAudio at runtime: no audio files, no
// external assets, no music. The palette is a Montréal winter in
// Parc-Extension heard from inside the EVERYBODY grade — black/concrete
// low end, blue wind, purple distance, amber signal/UI accents:
//   - wind through brick streets + snow hush (filtered noise, slow LFOs)
//   - low city hum and distant traffic swells on the avenues
//   - an occasional far train rumble past the rail line
//   - snow-crunch footsteps paced by actual movement speed
//   - hard-edge UI ticks, observe/signal/objective tones
//
// The engine only starts after a user gesture (autoplay policy), ducks
// under pause/map/interaction modals, suspends when the tab hides, and
// persists mute/volume. AudioContext and storage are injectable so the
// whole graph is unit-testable without a browser.

export const AUDIO_STORAGE_KEY = 'emptyhell.audio.v1';
export const DEFAULT_VOLUME = 0.7;

export function clampVolume(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_VOLUME;
  return Math.min(1, Math.max(0, n));
}

export function parseAudioSettings(raw) {
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== 'object') throw new Error('bad settings');
    return { volume: clampVolume(parsed.volume), muted: parsed.muted === true };
  } catch {
    return { volume: DEFAULT_VOLUME, muted: false };
  }
}

// Seconds between steps at a given ground speed (m/s). Walking ~3.2 m/s
// lands near a natural 0.42s stride; sprinting tightens, creeping slows.
export function footstepInterval(speed) {
  if (!Number.isFinite(speed) || speed <= 0.15) return Infinity;
  return Math.min(0.85, Math.max(0.27, 1.35 / speed));
}

// Ambience intensity by world-clock hour: the city thins out overnight,
// traffic returns for the morning/evening routine hours.
export function ambienceProfile(hour) {
  const h = ((Number(hour) % 24) + 24) % 24;
  const night = h < 5.5 || h >= 22;
  const rush = (h >= 7 && h < 9.5) || (h >= 16 && h < 19);
  return {
    wind: night ? 0.5 : 0.38,
    hum: night ? 0.35 : 0.55,
    traffic: rush ? 1 : night ? 0.25 : 0.55,
    trainChance: night ? 0.35 : 0.6
  };
}

const UI_TONES = {
  // Hard-edge graphic-novel ticks: short, dry, no glossy reverb tails.
  tick: [{ freq: 1180, type: 'square', at: 0, dur: 0.035, gain: 0.05 }],
  open: [
    { freq: 392, type: 'triangle', at: 0, dur: 0.09, gain: 0.09 },
    { freq: 587, type: 'triangle', at: 0.055, dur: 0.11, gain: 0.07 }
  ],
  close: [
    { freq: 587, type: 'triangle', at: 0, dur: 0.07, gain: 0.06 },
    { freq: 392, type: 'triangle', at: 0.05, dur: 0.09, gain: 0.05 }
  ],
  observe: [
    { freq: 523, type: 'sine', at: 0, dur: 0.16, gain: 0.08 },
    { freq: 784, type: 'sine', at: 0.07, dur: 0.2, gain: 0.05 }
  ],
  // Amber signal answering through concrete: minor, distant, unresolved.
  signal: [
    { freq: 440, type: 'sine', at: 0, dur: 0.5, gain: 0.1 },
    { freq: 466, type: 'sine', at: 0.02, dur: 0.5, gain: 0.035 },
    { freq: 659, type: 'sine', at: 0.28, dur: 0.65, gain: 0.07 },
    { freq: 220, type: 'triangle', at: 0, dur: 0.8, gain: 0.06 }
  ],
  objective: [
    { freq: 330, type: 'triangle', at: 0, dur: 0.22, gain: 0.09 },
    { freq: 494, type: 'triangle', at: 0.14, dur: 0.22, gain: 0.09 },
    { freq: 659, type: 'triangle', at: 0.28, dur: 0.4, gain: 0.08 }
  ],
  denied: [{ freq: 147, type: 'square', at: 0, dur: 0.12, gain: 0.045 }]
};

export function createSoundscape(options = {}) {
  const AudioContextClass = options.AudioContextClass
    ?? (typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : undefined);
  const storage = options.storage
    ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  const random = options.random ?? Math.random;

  let settings = parseAudioSettings(storage?.getItem?.(AUDIO_STORAGE_KEY));
  let ctx = null;
  let master = null;
  let ambienceBus = null;
  let sfxBus = null;
  let noiseBuffer = null;
  let started = false;
  let ducked = false;
  let disposed = false;
  let stepTimer = 0;
  let stepSide = 1;
  let eventTimer = 6 + random() * 8;
  let profile = ambienceProfile(8);
  let lastProfileHour = null;
  const layers = {};

  function persist() {
    try { storage?.setItem?.(AUDIO_STORAGE_KEY, JSON.stringify(settings)); } catch { /* private mode */ }
  }

  function applyMaster() {
    if (!master || !ctx) return;
    const target = settings.muted ? 0 : settings.volume * 0.9;
    master.gain.setTargetAtTime(target, ctx.currentTime, 0.03);
  }

  function applyDuck() {
    if (!ambienceBus || !ctx) return;
    ambienceBus.gain.setTargetAtTime(ducked ? 0.16 : 1, ctx.currentTime, 0.12);
  }

  function makeNoiseBuffer() {
    const length = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Pinkish noise: white noise through a one-pole lowpass reads as wind
    // and city wash instead of television static.
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = random() * 2 - 1;
      last = last * 0.94 + white * 0.06;
      data[i] = last * 3.2;
    }
    return buffer;
  }

  function noiseLoop({ type, frequency, q = 0.6, gain }) {
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const node = ctx.createGain();
    node.gain.value = gain;
    source.connect(filter).connect(node).connect(ambienceBus);
    source.start();
    return { source, filter, gain: node };
  }

  function lfo({ rate, depth, target, base }) {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = rate;
    const amount = ctx.createGain();
    amount.gain.value = depth;
    osc.connect(amount).connect(target);
    if (base !== undefined) target.value = base;
    osc.start();
    return osc;
  }

  function startAmbience() {
    // Blue wind between brick blocks: band-passed noise breathing slowly.
    layers.wind = noiseLoop({ type: 'bandpass', frequency: 480, q: 0.45, gain: 0.055 * profile.wind });
    lfo({ rate: 0.07, depth: 190, target: layers.wind.filter.frequency, base: 480 });
    lfo({ rate: 0.045, depth: 0.02, target: layers.wind.gain.gain });

    // Snow hush: the high, soft edge of falling snow on coats and roofs.
    layers.hush = noiseLoop({ type: 'highpass', frequency: 5200, q: 0.4, gain: 0.006 });
    lfo({ rate: 0.11, depth: 0.0025, target: layers.hush.gain.gain });

    // Concrete city hum: mains-adjacent low oscillators under everything.
    const humGain = ctx.createGain();
    humGain.gain.value = 0.016 * profile.hum;
    humGain.connect(ambienceBus);
    for (const freq of [55, 110.5]) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = freq < 100 ? 1 : 0.35;
      osc.connect(g).connect(humGain);
      osc.start();
    }
    layers.hum = { gain: humGain };

    // Distant avenue wash, lowpassed hard so it stays geography, not cars.
    layers.traffic = noiseLoop({ type: 'lowpass', frequency: 240, q: 0.3, gain: 0.03 * profile.traffic });
    lfo({ rate: 0.03, depth: 70, target: layers.traffic.filter.frequency, base: 240 });
  }

  function swell({ duration, peak, frequency, type = 'lowpass' }) {
    if (!ctx || settings.muted) return;
    const t = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(peak, t + duration * 0.45);
    gain.gain.linearRampToValueAtTime(0, t + duration);
    source.connect(filter).connect(gain).connect(ambienceBus);
    source.start(t);
    source.stop(t + duration + 0.05);
  }

  function trainPass() {
    // Far freight on the Parc-Ex rail line: sub rumble + slow clack pairs.
    swell({ duration: 11, peak: 0.05, frequency: 110 });
    if (!ctx) return;
    const t = ctx.currentTime;
    for (let i = 0; i < 7; i++) {
      for (const offset of [0, 0.16]) {
        const at = t + 1.2 + i * 1.15 + offset;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(74, at);
        osc.frequency.exponentialRampToValueAtTime(48, at + 0.09);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(0.028, at + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.11);
        osc.connect(gain).connect(ambienceBus);
        osc.start(at);
        osc.stop(at + 0.14);
      }
    }
  }

  function burst({ duration, frequency, q, peak, pan = 0, type = 'bandpass' }) {
    const t = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    source.playbackRate.value = 0.85 + random() * 0.4;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(peak, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    let tail = gain;
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      gain.connect(panner);
      tail = panner;
    }
    source.connect(filter).connect(gain);
    tail.connect(sfxBus);
    source.start(t, random() * 1.2, duration + 0.05);
  }

  function footstep(speedRatio = 0.5) {
    if (!started || settings.muted || disposed) return false;
    stepSide *= -1;
    const pan = stepSide * 0.16;
    const weight = 0.5 + Math.min(1, Math.max(0, speedRatio)) * 0.7;
    // Snow crunch: bright granular bite over a soft boot thump.
    burst({ duration: 0.16, frequency: 1900 + random() * 700, q: 0.8, peak: 0.11 * weight, pan });
    burst({ duration: 0.09, frequency: 320, q: 0.6, peak: 0.07 * weight, pan, type: 'lowpass' });
    return true;
  }

  function ui(name) {
    if (!started || settings.muted || disposed) return false;
    const tones = UI_TONES[name] ?? UI_TONES.tick;
    const t = ctx.currentTime;
    for (const tone of tones) {
      const osc = ctx.createOscillator();
      osc.type = tone.type;
      osc.frequency.value = tone.freq;
      const gain = ctx.createGain();
      const at = t + tone.at;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(tone.gain, at + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + tone.dur);
      osc.connect(gain).connect(sfxBus);
      osc.start(at);
      osc.stop(at + tone.dur + 0.03);
    }
    return true;
  }

  return {
    get settings() { return { ...settings }; },
    get started() { return started; },
    get ducked() { return ducked; },

    // Must be called from a user gesture. Safe to call repeatedly.
    unlock() {
      if (disposed || !AudioContextClass) return false;
      if (!ctx) {
        ctx = new AudioContextClass();
        master = ctx.createGain();
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -18;
        compressor.ratio.value = 6;
        master.connect(compressor).connect(ctx.destination);
        ambienceBus = ctx.createGain();
        ambienceBus.connect(master);
        sfxBus = ctx.createGain();
        sfxBus.gain.value = 0.9;
        sfxBus.connect(master);
        noiseBuffer = makeNoiseBuffer();
        applyMaster();
        applyDuck();
        startAmbience();
        started = true;
      }
      if (ctx.state === 'suspended') ctx.resume?.();
      return true;
    },

    suspend() { if (ctx?.state === 'running') ctx.suspend?.(); },
    resume() { if (ctx?.state === 'suspended' && !disposed) ctx.resume?.(); },

    setVolume(value) {
      settings = { ...settings, volume: clampVolume(value) };
      if (settings.volume > 0) settings.muted = false;
      persist();
      applyMaster();
      return { ...settings };
    },

    setMuted(muted) {
      settings = { ...settings, muted: muted === true };
      persist();
      applyMaster();
      return { ...settings };
    },

    toggleMute() { return this.setMuted(!settings.muted); },

    setDucked(value) {
      ducked = value === true;
      applyDuck();
    },

    setHour(hour) {
      profile = ambienceProfile(hour);
      if (!started || !ctx) return;
      const t = ctx.currentTime;
      layers.wind?.gain.gain.setTargetAtTime(0.055 * profile.wind, t, 1.2);
      layers.hum?.gain.gain.setTargetAtTime(0.016 * profile.hum, t, 1.2);
      layers.traffic?.gain.gain.setTargetAtTime(0.03 * profile.traffic, t, 1.2);
    },

    ui,
    footstep,

    // Per-frame driver: footstep cadence from real speed + sparse
    // environmental events. Frozen/ducked states call with speed 0.
    update(dt, { speed = 0, hour } = {}) {
      if (!started || disposed || !(dt > 0)) return;
      if (hour !== undefined && (lastProfileHour === null || Math.abs(hour - lastProfileHour) >= 0.02)) {
        lastProfileHour = hour;
        this.setHour(hour);
      }
      const interval = footstepInterval(speed);
      if (Number.isFinite(interval)) {
        stepTimer -= dt;
        if (stepTimer <= 0) {
          footstep(speed / 6.5);
          stepTimer = interval;
        }
      } else {
        stepTimer = Math.min(stepTimer, 0.08);
      }
      if (!ducked && !settings.muted) {
        eventTimer -= dt;
        if (eventTimer <= 0) {
          const roll = random();
          if (roll < 0.3 * profile.trainChance) trainPass();
          else swell({ duration: 4.5 + random() * 3, peak: 0.028 * profile.traffic, frequency: 190 + random() * 140 });
          eventTimer = 9 + random() * 16;
        }
      }
    },

    dispose() {
      disposed = true;
      started = false;
      ctx?.close?.();
      ctx = null;
    }
  };
}
