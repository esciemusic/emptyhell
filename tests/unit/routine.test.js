import test from 'node:test';
import assert from 'node:assert/strict';
import { getRoutineSegment, getMinutesUntilTransition } from '../../src/world/routine.js';

const routine = [
  { id: 'home', start: 0, end: 480 },
  { id: 'library', start: 480, end: 720 },
  { id: 'street', start: 720, end: 1020 },
  { id: 'home', start: 1020, end: 1440 }
];

test('routine selects the active location without requiring player input', () => {
  assert.equal(getRoutineSegment(routine, 90).id, 'home');
  assert.equal(getRoutineSegment(routine, 600).id, 'library');
  assert.equal(getRoutineSegment(routine, 900).id, 'street');
});

test('routine wraps cleanly across midnight', () => {
  assert.equal(getRoutineSegment(routine, 30).id, 'home');
  assert.equal(getRoutineSegment(routine, 1430).id, 'home');
});

test('routine reports time remaining until the next transition', () => {
  assert.equal(getMinutesUntilTransition(routine, 600), 120);
  assert.equal(getMinutesUntilTransition(routine, 1430), 10);
});
