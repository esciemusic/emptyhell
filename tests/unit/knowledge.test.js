import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createMemory,
  rememberObservation,
  learnFact,
  hasFact,
  getKnownFacts
} from '../../src/world/knowledge.js';

test('memory records observations separately from knowledge', () => {
  const memory = createMemory();
  rememberObservation(memory, {
    type: 'player-seen',
    value: 'near-library',
    at: 600
  });
  assert.equal(memory.observations.length, 1);
  assert.equal(memory.facts.length, 0);
});

test('knowledge requires an explicit learned fact', () => {
  const memory = createMemory();
  rememberObservation(memory, { type: 'player-seen', value: 'near-library', at: 600 });
  assert.equal(hasFact(memory, 'player-near-library'), false);
  learnFact(memory, {
    id: 'player-near-library',
    type: 'player-location',
    value: 'library',
    confidence: 0.6,
    source: 'observed'
  });
  assert.equal(hasFact(memory, 'player-near-library'), true);
});

test('memory keeps strongest confidence for duplicate facts', () => {
  const memory = createMemory();
  learnFact(memory, { id: 'routine-library', type: 'routine', value: 'library', confidence: 0.4, source: 'observed' });
  learnFact(memory, { id: 'routine-library', type: 'routine', value: 'library', confidence: 0.8, source: 'observed' });
  assert.equal(getKnownFacts(memory)[0].confidence, 0.8);
});

test('memory rejects malformed facts without corrupting state', () => {
  const memory = createMemory();
  assert.equal(learnFact(memory, { id: '', type: 'routine', value: 'library' }), false);
  assert.equal(memory.facts.length, 0);
});
