import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldRunExpensiveUpdate, getRenderBudget, isSoftwareRenderer, getShadowRefreshIntervalFrames } from '../../src/world/performance.js';

test('expensive world updates are throttled independently from render frames', () => {
  assert.equal(shouldRunExpensiveUpdate(0, 0.25), false);
  assert.equal(shouldRunExpensiveUpdate(0.24, 0.25), false);
  assert.equal(shouldRunExpensiveUpdate(0.25, 0.25), true);
});

test('performance budget keeps phone resolution sharp within a pixel guard', () => {
  // 393x727 phone at DPR 2.75: render at DPR 2, not the old blurry 1.25.
  assert.deepEqual(getRenderBudget({ mobile: true, devicePixelRatio: 2.75, width: 393, height: 727 }), {
    pixelRatio: 2,
    shadowMapSize: 1024
  });
  assert.deepEqual(getRenderBudget({ mobile: false, devicePixelRatio: 1 }), {
    pixelRatio: 1,
    shadowMapSize: 2048
  });
  // Huge viewport: total-pixel guard pulls the ratio down instead of
  // letting fill-rate explode.
  const big = getRenderBudget({ mobile: true, devicePixelRatio: 3, width: 1600, height: 1200 });
  assert.ok(big.pixelRatio < 2 && big.pixelRatio >= 1);
  assert.ok(1600 * 1200 * big.pixelRatio * big.pixelRatio <= 2400000 * 1.02);
  // Software renderer guard: CI stays at the old cheap budget.
  assert.deepEqual(getRenderBudget({ mobile: true, devicePixelRatio: 2.75, width: 393, height: 727, software: true }), {
    pixelRatio: 1,
    shadowMapSize: 768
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
