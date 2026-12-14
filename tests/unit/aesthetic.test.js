import test from 'node:test';
import assert from 'node:assert/strict';
import { getEverybodyAesthetic } from '../../src/world/aesthetic.js';

test('EVERYBODY aesthetic keeps EMPTYHELL intimate and grounded', () => {
  const aesthetic = getEverybodyAesthetic();
  assert.equal(aesthetic.camera.distance, 4.45);
  assert.equal(aesthetic.camera.height, 1.18);
  assert.equal(aesthetic.camera.fov, 60);
  assert.equal(aesthetic.movement.walkSpeed, 3.4);
  assert.equal(aesthetic.movement.runSpeed, 6.5);
});

test('EVERYBODY aesthetic exposes a restrained lived-in palette', () => {
  const aesthetic = getEverybodyAesthetic();
  assert.equal(aesthetic.palette.paper, 0xe7e1d5);
  assert.equal(aesthetic.palette.atmosphere, 0x171b20);
  assert.equal(aesthetic.palette.accent, 0x6f86a8);
});
