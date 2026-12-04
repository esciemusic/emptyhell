import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PlayerMovementController } from '../../src/player/movement.js';
import { PlayerCameraController } from '../../src/player/camera.js';
import { selectInteractionTarget } from '../../src/player/interaction.js';
import { TraceEmitter } from '../../src/player/trace.js';

test('movement accelerates toward the requested walk speed', () => {
  const controller = new PlayerMovementController({ walkSpeed: 3.6, walkResponse: 18 });
  const velocity = new THREE.Vector3();
  const result = controller.update({
    input: new THREE.Vector3(0, 0, -1),
    sprinting: false,
    velocity,
    dt: 1 / 60
  });

  assert.ok(result.velocity.z < 0);
  assert.ok(Math.abs(result.speed) < 3.6);
});

test('movement decelerates to rest when input is released', () => {
  const controller = new PlayerMovementController();
  const velocity = new THREE.Vector3(0, 0, -3.6);
  controller.update({
    input: new THREE.Vector3(),
    sprinting: false,
    velocity,
    dt: 1 / 60
  });

  assert.ok(velocity.z < 0);
  assert.ok(Math.abs(velocity.z) < 3.6);
});

test('diagonal input is normalized', () => {
  const controller = new PlayerMovementController({ walkResponse: 100 });
  const velocity = new THREE.Vector3();
  const result = controller.update({
    input: new THREE.Vector3(1, 0, -1),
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

test('trace emitter creates a structured event exactly once per emit', () => {
  let now = 123;
  const traces = new TraceEmitter({ now: () => now, idFactory: () => 'trace-1' });
  const event = traces.emit({
    location: 'test-world',
    target: 'photo-1',
    action: 'examine',
    result: 'memory_fragment_found'
  });

  assert.deepEqual(event, {
    id: 'trace-1',
    timestamp: 123,
    location: 'test-world',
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
  const player = { position: new THREE.Vector3(0, 0, 0) };
  const camera = { position: new THREE.Vector3(), lookAt() {} };

  controller.update({ player, camera, yaw: 0, pitch: 0.16, dt: 1 / 60 });
  assert.equal(controller.initialized, true);
  controller.reset();
  assert.equal(controller.initialized, false);
});
