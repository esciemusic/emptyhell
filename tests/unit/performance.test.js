import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldRunExpensiveUpdate, getRenderBudget } from '../../src/world/performance.js';

test('expensive world updates are throttled independently from render frames', () => {
  assert.equal(shouldRunExpensiveUpdate(0, 0.25), false);
  assert.equal(shouldRunExpensiveUpdate(0.24, 0.25), false);
  assert.equal(shouldRunExpensiveUpdate(0.25, 0.25), true);
});

test('performance budget lowers pixel ratio and shadow quality for mobile', () => {
  assert.deepEqual(getRenderBudget({ mobile: true, devicePixelRatio: 3 }), {
    pixelRatio: 1.25,
    shadowMapSize: 768
  });
  assert.deepEqual(getRenderBudget({ mobile: false, devicePixelRatio: 1 }), {
    pixelRatio: 1,
    shadowMapSize: 1536
  });
});
