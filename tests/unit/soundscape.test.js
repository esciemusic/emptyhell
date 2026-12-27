import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUDIO_STORAGE_KEY,
  ambienceProfile,
  clampVolume,
  createSoundscape,
  footstepInterval,
  parseAudioSettings
} from '../../src/audio/soundscape.js';

function param(value = 0) {
  return {
    value,
    setValueAtTime(v) { this.value = v; },
    setTargetAtTime(v) { this.value = v; },
    linearRampToValueAtTime(v) { this.value = v; },
    exponentialRampToValueAtTime(v) { this.value = v; }
  };
}

class FakeNode {
  constructor(kind) {
    this.kind = kind;
    this.gain = param(1);
    this.frequency = param(440);
    this.Q = param(1);
    this.pan = param(0);
    this.threshold = param(0);
    this.ratio = param(1);
    this.playbackRate = param(1);
    this.started = 0;
    this.stopped = 0;
  }
  connect(next) { return next; }
  start() { this.started += 1; }
  stop() { this.stopped += 1; }
}

class FakeAudioContext {
  static instances = [];
  constructor() {
    this.currentTime = 0;
    this.sampleRate = 8000;
    this.state = 'running';
    this.destination = new FakeNode('destination');
    this.nodes = [];
    FakeAudioContext.instances.push(this);
  }
  make(kind) { const node = new FakeNode(kind); this.nodes.push(node); return node; }
  createGain() { return this.make('gain'); }
  createDynamicsCompressor() { return this.make('compressor'); }
  createBiquadFilter() { return this.make('filter'); }
  createBufferSource() { return this.make('bufferSource'); }
  createOscillator() { return this.make('oscillator'); }
  createStereoPanner() { return this.make('panner'); }
  createBuffer(channels, length) {
    return { getChannelData: () => new Float32Array(length) };
  }
  resume() { this.state = 'running'; }
  suspend() { this.state = 'suspended'; }
  close() { this.state = 'closed'; }
}

function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: key => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, value),
    map
  };
}

function makeSound(storage = fakeStorage()) {
  FakeAudioContext.instances = [];
  let seed = 0.42;
  const random = () => { seed = (seed * 9301 + 49297) % 233280 / 233280; return seed; };
  const sound = createSoundscape({ AudioContextClass: FakeAudioContext, storage, random });
  return { sound, storage };
}

test('volume and settings parsing fail safe', () => {
  assert.equal(clampVolume(2), 1);
  assert.equal(clampVolume(-1), 0);
  assert.equal(clampVolume('nope'), 0.7);
  assert.deepEqual(parseAudioSettings('{"volume":0.3,"muted":true}'), { volume: 0.3, muted: true });
  assert.deepEqual(parseAudioSettings('broken'), { volume: 0.7, muted: false });
  assert.deepEqual(parseAudioSettings(null), { volume: 0.7, muted: false });
});

test('footstep cadence follows ground speed', () => {
  assert.equal(footstepInterval(0), Infinity);
  assert.ok(Math.abs(footstepInterval(3.2) - 0.421875) < 1e-9);
  assert.ok(footstepInterval(6.5) < footstepInterval(3.2));
  assert.equal(footstepInterval(100), 0.27);
});

test('ambience profile thins overnight and swells at rush hour', () => {
  assert.ok(ambienceProfile(3).traffic < ambienceProfile(8).traffic);
  assert.ok(ambienceProfile(17).traffic > ambienceProfile(13).traffic);
  assert.ok(ambienceProfile(23).wind > ambienceProfile(13).wind);
});

test('engine stays silent until a gesture unlocks it, then builds ambience', () => {
  const { sound } = makeSound();
  assert.equal(sound.started, false);
  assert.equal(sound.ui('open'), false);
  assert.equal(sound.footstep(), false);
  assert.equal(sound.unlock(), true);
  assert.equal(sound.started, true);
  const ctx = FakeAudioContext.instances[0];
  const sources = ctx.nodes.filter(n => n.kind === 'bufferSource' && n.started > 0);
  assert.ok(sources.length >= 3, 'wind/hush/traffic loops started');
  assert.equal(sound.unlock(), true, 'repeat unlock is harmless');
  assert.equal(FakeAudioContext.instances.length, 1);
});

test('mute and volume persist and drive the master gain', () => {
  const storage = fakeStorage();
  const { sound } = makeSound(storage);
  sound.unlock();
  sound.setVolume(0.4);
  assert.deepEqual(JSON.parse(storage.map.get(AUDIO_STORAGE_KEY)), { volume: 0.4, muted: false });
  sound.toggleMute();
  assert.equal(sound.settings.muted, true);
  assert.equal(sound.ui('signal'), false, 'muted UI is silent');
  assert.equal(sound.footstep(), false, 'muted footsteps are silent');
  sound.setVolume(0.5);
  assert.equal(sound.settings.muted, false, 'raising volume unmutes');
});

test('saved settings are restored on boot', () => {
  const storage = fakeStorage({ [AUDIO_STORAGE_KEY]: '{"volume":0.25,"muted":true}' });
  const { sound } = makeSound(storage);
  assert.deepEqual(sound.settings, { volume: 0.25, muted: true });
});

test('UI tones and footsteps synthesize nodes without assets', () => {
  const { sound } = makeSound();
  sound.unlock();
  const ctx = FakeAudioContext.instances[0];
  const before = ctx.nodes.length;
  assert.equal(sound.ui('signal'), true);
  assert.equal(sound.ui('objective'), true);
  assert.equal(sound.footstep(0.8), true);
  const created = ctx.nodes.slice(before);
  assert.ok(created.some(n => n.kind === 'oscillator' && n.started > 0));
  assert.ok(created.some(n => n.kind === 'bufferSource' && n.started > 0));
  assert.ok(created.some(n => n.kind === 'panner'), 'footsteps alternate stereo side');
});

test('update paces footsteps by speed and ducks under modals', () => {
  const { sound } = makeSound();
  sound.unlock();
  const ctx = FakeAudioContext.instances[0];
  const countSteps = () => ctx.nodes.filter(n => n.kind === 'panner').length;
  for (let i = 0; i < 120; i++) sound.update(1 / 60, { speed: 3.2, hour: 8 });
  assert.ok(countSteps() >= 4, `expected several steps in 2s, got ${countSteps()}`);
  const afterWalk = countSteps();
  for (let i = 0; i < 120; i++) sound.update(1 / 60, { speed: 0, hour: 8 });
  assert.equal(countSteps(), afterWalk, 'standing still makes no steps');
  sound.setDucked(true);
  assert.equal(sound.ducked, true);
  sound.setDucked(false);
  assert.equal(sound.ducked, false);
});

test('missing WebAudio degrades to silence, never a crash', () => {
  const sound = createSoundscape({ AudioContextClass: undefined, storage: fakeStorage() });
  assert.equal(sound.unlock(), false);
  assert.equal(sound.ui('open'), false);
  sound.update(0.016, { speed: 3 });
  sound.dispose();
});
