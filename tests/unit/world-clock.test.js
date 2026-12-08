import test from 'node:test';
import assert from 'node:assert/strict';
import { WorldClock, formatWorldTime } from '../../src/world/clock.js';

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
