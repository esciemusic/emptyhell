import test from 'node:test';
import assert from 'node:assert/strict';
import { getInputCapabilities, shouldEnableTouchLook } from '../../src/player/input.js';

test('mobile viewport enables touch controls even when pointer capability is ambiguous', () => {
  const capabilities = getInputCapabilities({ width: 390, coarsePointer: false, maxTouchPoints: 0 });
  assert.equal(capabilities.controlsEnabled, true);
  assert.equal(shouldEnableTouchLook(capabilities), true);
});

test('coarse pointer enables touch controls on a wider touchscreen viewport', () => {
  const capabilities = getInputCapabilities({ width: 1024, coarsePointer: true, maxTouchPoints: 5 });
  assert.equal(capabilities.controlsEnabled, true);
  assert.equal(shouldEnableTouchLook(capabilities), true);
});

test('coarse pointer without touch capability keeps desktop mouse controls active', () => {
  const capabilities = getInputCapabilities({ width: 1440, coarsePointer: true, maxTouchPoints: 0 });
  assert.equal(capabilities.controlsEnabled, false);
  assert.equal(shouldEnableTouchLook(capabilities), false);
});

test('desktop mouse keeps touch look disabled', () => {
  const capabilities = getInputCapabilities({ width: 1440, coarsePointer: false, maxTouchPoints: 0 });
  assert.equal(capabilities.controlsEnabled, false);
  assert.equal(shouldEnableTouchLook(capabilities), false);
});
