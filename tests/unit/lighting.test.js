import test from 'node:test';
import assert from 'node:assert/strict';
import { getWorldLighting } from '../../src/world/lighting.js';

test('morning light is cool but readable', () => {
  const light = getWorldLighting(8 * 60);
  assert.ok(light.sunIntensity > 0);
  assert.ok(light.fogDensity > 0);
  assert.equal(light.sunColor, 0xc9dcf4);
});

test('midday light opens the scene without becoming bright white', () => {
  const light = getWorldLighting(12 * 60);
  assert.ok(light.sunIntensity > 1);
  assert.ok(light.hemiIntensity > 0.6);
  assert.equal(light.fogColor, 0x6f7880);
  assert.equal(light.skyHorizonColor, 0xb2b8b9);
});

test('evening transitions toward the warm EVERYBODY tone', () => {
  const light = getWorldLighting(19 * 60);
  assert.equal(light.sunColor, 0xd6a477);
  assert.ok(light.warmIntensity > 8);
  assert.equal(light.skyHorizonColor, 0xa07868);
});

test('late night is dark blue and still playable', () => {
  const light = getWorldLighting(2 * 60);
  assert.ok(light.sunIntensity < 0.8);
  assert.ok(light.fogDensity > 0.004);
});
