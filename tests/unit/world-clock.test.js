import test from 'node:test';
import assert from 'node:assert/strict';
import { WorldClock, formatWorldTime, parseSavedWorldMinutes } from '../../src/world/clock.js';

test('world clock advances game time at the configured real-time rate', () => {
  const clock = new WorldClock({ minutes: 0, minutesPerRealSecond: 1 });
  clock.update(90);
  assert.equal(clock.minutes, 90);
});

test('world clock wraps cleanly across midnight', () => {
  const clock = new WorldClock({ minutes: 1430, minutesPerRealSecond: 1 });
  clock.update(20);
  assert.equal(clock.minutes, 10);
});

test('world clock exposes a stable hour/minute display', () => {
  assert.equal(formatWorldTime(0), '00:00');
  assert.equal(formatWorldTime(75), '01:15');
  assert.equal(formatWorldTime(1439), '23:59');
});

test('saved world minutes default to 08:00 on first visit', () => {
  assert.equal(parseSavedWorldMinutes(null), 480);
  assert.equal(parseSavedWorldMinutes(undefined), 480);
  assert.equal(parseSavedWorldMinutes(''), 480);
  assert.equal(parseSavedWorldMinutes('not-a-number'), 480);
});

test('saved world minutes restore and normalize stored values', () => {
  assert.equal(parseSavedWorldMinutes('0'), 0);
  assert.equal(parseSavedWorldMinutes('75'), 75);
  assert.equal(parseSavedWorldMinutes('1500'), 60);
});
