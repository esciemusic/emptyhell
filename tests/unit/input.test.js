import test from 'node:test';
import assert from 'node:assert/strict';
import { getInputCapabilities, shouldEnableTouchLook, shouldAutoPauseOnPointerLockLoss } from '../../src/player/input.js';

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

test('unexpected desktop pointer-lock loss auto-pauses', () => {
  assert.equal(shouldAutoPauseOnPointerLockLoss({
    controlsEnabled: false, locked: false, pauseOpen: false
  }), true);
});

test('pointer-lock release for map or interaction does not auto-pause', () => {
  const base = { controlsEnabled: false, locked: false, pauseOpen: false };
  assert.equal(shouldAutoPauseOnPointerLockLoss({ ...base, mapOpen: true }), false);
  assert.equal(shouldAutoPauseOnPointerLockLoss({ ...base, interactionOpen: true }), false);
});

test('pointer-lock gain, touch controls, and an open pause never auto-pause', () => {
  assert.equal(shouldAutoPauseOnPointerLockLoss({
    controlsEnabled: false, locked: true, pauseOpen: false
  }), false);
  assert.equal(shouldAutoPauseOnPointerLockLoss({
    controlsEnabled: true, locked: false, pauseOpen: false
  }), false);
  assert.equal(shouldAutoPauseOnPointerLockLoss({
    controlsEnabled: false, locked: false, pauseOpen: true
  }), false);
});
