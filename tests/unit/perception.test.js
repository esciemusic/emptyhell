import test from 'node:test';
import assert from 'node:assert/strict';
import { canPerceive, buildAwareness } from '../../src/world/perception.js';

test('NPC cannot perceive a player outside its awareness radius', () => {
  assert.equal(canPerceive({ distance: 12, radius: 8, lineOfSight: true }), false);
});

test('NPC cannot perceive a player blocked from line of sight', () => {
  assert.equal(canPerceive({ distance: 4, radius: 8, lineOfSight: false }), false);
});

test('NPC perceives a nearby visible player without becoming omniscient', () => {
  assert.equal(canPerceive({ distance: 4, radius: 8, lineOfSight: true }), true);
});

test('awareness records observation without granting knowledge automatically', () => {
  const awareness = buildAwareness({
    canSeePlayer: true,
    distance: 4,
    playerAction: 'interact'
  });
  assert.equal(awareness.seen, true);
  assert.equal(awareness.lastDistance, 4);
  assert.equal(awareness.observedAction, 'interact');
  assert.deepEqual(awareness.knowledge, []);
});
