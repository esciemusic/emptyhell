import test from 'node:test';
import assert from 'node:assert/strict';
import { getInputCapabilities, shouldEnableTouchLook } from '../../src/player/input.js';

test('mobile viewport enables touch controls even when pointer capability is ambiguous', () => {
  const capabilities = getInputCapabilities({ width: 390, coarsePointer: false });
  assert.equal(capabilities.controlsEnabled, true);
  assert.equal(shouldEnableTouchLook(capabilities), true);
});

test('coarse pointer enables touch controls on a wider viewport', () => {
  const capabilities = getInputCapabilities({ width: 1024, coarsePointer: true });
  assert.equal(capabilities.controlsEnabled, true);
  assert.equal(shouldEnableTouchLook(capabilities), true);
});

test('desktop mouse keeps touch look disabled', () => {
  const capabilities = getInputCapabilities({ width: 1440, coarsePointer: false });
  assert.equal(capabilities.controlsEnabled, false);
  assert.equal(shouldEnableTouchLook(capabilities), false);
});
