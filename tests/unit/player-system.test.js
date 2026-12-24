import test from 'node:test';
import assert from 'node:assert/strict';
import { PlayerMovementController } from '../../src/player/movement.js';
import { PlayerCameraController } from '../../src/player/camera.js';
import { selectInteractionTarget } from '../../src/player/interaction.js';
import { TraceEmitter } from '../../src/player/trace.js';

test('movement accelerates toward the requested walk speed', () => {
  const controller = new PlayerMovementController({ walkSpeed: 3.6, walkResponse: 18 });
  const velocity = { x: 0, z: 0 };
  const result = controller.update({
    input: { x: 0, z: -1 },
    sprinting: false,
    velocity,
    dt: 1 / 60
  });
  assert.ok(result.velocity.z < 0);
  assert.ok(Math.abs(result.speed) < 3.6);
});

test('movement decelerates when input is released', () => {
  const controller = new PlayerMovementController();
  const velocity = { x: 0, z: -3.6 };
  controller.update({
    input: { x: 0, z: 0 },
    sprinting: false,
    velocity,
    dt: 1 / 60
  });
  assert.ok(velocity.z < 0);
  assert.ok(Math.abs(velocity.z) < 3.6);
});

test('diagonal input is normalized', () => {
  const controller = new PlayerMovementController({ walkResponse: 100 });
  const velocity = { x: 0, z: 0 };
  const result = controller.update({
    input: { x: 1, z: -1 },
    sprinting: false,
    velocity,
    dt: 1
  });
  assert.ok(Math.abs(result.velocity.x) <= 3.6);
  assert.ok(Math.abs(result.velocity.z) <= 3.6);
});

test('interaction rejects targets beyond the interaction distance', () => {
  const target = { userData: { interaction: { title: 'Door' } } };
  assert.equal(selectInteractionTarget([{ object: target, distance: 5.51 }]), null);
});

test('interaction accepts the nearest valid target', () => {
  const target = { userData: { interaction: { title: 'Door' } } };
  assert.equal(selectInteractionTarget([{ object: target, distance: 2 }]), target);
});

test('trace emitter creates one structured event per emit', () => {
  const traces = new TraceEmitter({ now: () => 123, idFactory: () => 'trace-1' });
  const event = traces.emit({
    location: { x: 1, z: 2 },
    target: 'photo-1',
    action: 'examine',
    result: 'memory_fragment_found'
  });
  assert.deepEqual(event, {
    id: 'trace-1',
    timestamp: 123,
    location: { x: 1, z: 2 },
    actor: 'player',
    target: 'photo-1',
    action: 'examine',
    result: 'memory_fragment_found',
    worldStateChange: null
  });
  assert.equal(traces.getAll().length, 1);
});

test('camera reset forces a fresh initial placement', () => {
  const controller = new PlayerCameraController();
  const player = { position: { x: 0, y: 0, z: 0 } };
  const camera = {
    position: { x: 0, y: 0, z: 0, set(x, y, z) { this.x=x; this.y=y; this.z=z; } },
    lookAt() {}
  };
  controller.update({ player, camera, yaw: 0, pitch: 0.16, dt: 1 / 60 });
  assert.equal(controller.initialized, true);
  controller.reset();
  assert.equal(controller.initialized, false);
});

test('interaction skips invisible locked targets', () => {
  const hidden = { visible: false, userData: { interaction: { title: 'Locked' } } };
  const visible = { visible: true, userData: { interaction: { title: 'Door' } } };
  assert.equal(selectInteractionTarget([
    { object: hidden, distance: 1 },
    { object: visible, distance: 2 }
  ]), visible);
  assert.equal(selectInteractionTarget([{ object: hidden, distance: 1 }]), null);
});

test('interaction skips targets hidden by an invisible parent', () => {
  const child = { visible: true, parent: { visible: false }, userData: { interaction: { title: 'Nested' } } };
  assert.equal(selectInteractionTarget([{ object: child, distance: 1 }]), null);
});

test('interaction rejects non-finite distances', () => {
  const target = { visible: true, userData: { interaction: { title: 'Door' } } };
  assert.equal(selectInteractionTarget([{ object: target, distance: NaN }]), null);
});
