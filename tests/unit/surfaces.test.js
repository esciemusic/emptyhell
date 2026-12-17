import test from 'node:test';
import assert from 'node:assert/strict';
import { getSurfaceTreatment } from '../../src/world/surfaces.js';

test('winter surfaces keep a tactile, restrained material profile', () => {
  const s = getSurfaceTreatment();
  assert.equal(s.asphalt.roughness, 0.9);
  assert.equal(s.concrete.roughness, 0.96);
  assert.equal(s.snow.roughness, 1);
  assert.equal(s.metal.roughness, 0.62);
  assert.equal(s.glass.roughness, 0.38);
});
