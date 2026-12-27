import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isSimulationFrozen,
  simulationDelta,
  valueChanged,
  createCollider,
  removeCollider
} from '../../src/world/frame-state.js';

test('simulation freezes for pause, map, and interaction modals', () => {
  assert.equal(isSimulationFrozen({}), false);
  assert.equal(isSimulationFrozen({ pauseOpen: true }), true);
  assert.equal(isSimulationFrozen({ mapOpen: true }), true);
  assert.equal(isSimulationFrozen({ interactionOpen: true }), true);
});

test('frozen frames advance zero simulation time', () => {
  assert.equal(simulationDelta(0.016, false), 0.016);
  assert.equal(simulationDelta(0.016, true), 0);
  assert.equal(simulationDelta(Number.NaN, false), 0);
  assert.equal(simulationDelta(-1, false), 0);
});

test('DOM writes are skipped while a cached value is unchanged', () => {
  assert.equal(valueChanged('08:00', '08:00'), false);
  assert.equal(valueChanged('08:00', '08:01'), true);
  assert.equal(valueChanged(null, '08:00'), true);
});

test('gate collider removal removes the bounds object, not the mesh', () => {
  const gateMesh = { name: 'lowerGate' };
  const gateCollider = createCollider(382, -243, 6, 0.22);
  const other = createCollider(0, 0, 2, 2);
  const colliders = [other, gateCollider];

  // Regression: completeSublevelSignal searched colliders for the mesh,
  // which is never in the list, so the invisible bounds blocked forever.
  assert.equal(removeCollider(colliders, gateMesh), false);
  assert.equal(colliders.length, 2);

  assert.equal(removeCollider(colliders, gateCollider), true);
  assert.deepEqual(colliders, [other]);
  assert.deepEqual(gateCollider, { minX: 379, maxX: 385, minZ: -243.11, maxZ: -242.89 });
});

import { readFileSync } from 'node:fs';
test('main.js removes the lower gate by its collider handle and freezes on modal', () => {
  const main = readFileSync(new URL('../../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /removeCollider\(colliders, lowerGateCollider\)/);
  assert.doesNotMatch(main, /colliders\.indexOf\(lowerGate\)/);
  assert.match(main, /isSimulationFrozen\(\{/);
  assert.match(main, /simulationDelta\(Math\.min\(clock\.getDelta\(\), \.05\), frozen\)/);
});
