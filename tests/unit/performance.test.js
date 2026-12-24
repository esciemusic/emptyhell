import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldRunExpensiveUpdate, getRenderBudget, isSoftwareRenderer, getShadowRefreshIntervalFrames } from '../../src/world/performance.js';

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

test('software renderers refresh shadows rarely, hardware keeps live shadows', () => {
  assert.equal(isSoftwareRenderer('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader driver)'), true);
  assert.equal(isSoftwareRenderer('llvmpipe (LLVM 17.0.6, 256 bits)'), true);
  assert.equal(isSoftwareRenderer('ANGLE (Apple, ANGLE Metal Renderer: Apple M1)'), false);
  assert.equal(isSoftwareRenderer(''), false);
  assert.equal(isSoftwareRenderer(null), false);
  assert.equal(getShadowRefreshIntervalFrames('SwiftShader'), 240);
  assert.equal(getShadowRefreshIntervalFrames('NVIDIA GeForce RTX 4070'), 15);
});
