import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { currentObjective, missionProgressCount, parseMissionProgress, serializeMissionProgress } from '../../src/world/missions.js';

const done = { signalsFound:3, signalsTotal:3, route:true, transmission:true, encounter:true, door:true, fragment:true, trail:true, power:true, access:true, chamber:true, sublevel:true, lowerSignal:true, stairwellHeard:true, meterRestored:true, rooftopOpen:true };

test('objective starts at signals and walks the whole chain in order', () => {
  assert.equal(currentObjective({ signalsFound:1, signalsTotal:3 }).id, 'signals');
  assert.match(currentObjective({ signalsFound:1, signalsTotal:3 }).detail, /1 \/ 3/);
  const keys = ['route','transmission','encounter','door','fragment','trail','power','access','chamber','sublevel','lowerSignal','stairwellHeard','meterRestored','rooftopOpen'];
  const state = { signalsFound:3, signalsTotal:3 };
  const seen = [];
  for (const k of keys) { seen.push(currentObjective(state).id); state[k] = true; }
  assert.deepEqual(seen, ['route','transmission','encounter','door','fragment','trail','power','access','chamber','descent','lower-signal','stairwell','meter','rooftop']);
  const end = currentObjective(done);
  assert.equal(end.complete, true);
  assert.equal(end.title, 'EVERYBODY GOES HOME');
});

test('progress count covers signals plus every beat', () => {
  assert.deepEqual(missionProgressCount({ signalsFound:0, signalsTotal:3 }), { done:0, total:15 });
  assert.deepEqual(missionProgressCount(done), { done:15, total:15 });
});

test('saved progress parses, enforces chain order, survives garbage', () => {
  assert.deepEqual(parseMissionProgress(null), { stairwellHeard:false, meterRestored:false, rooftopOpen:false });
  assert.deepEqual(parseMissionProgress('not json'), { stairwellHeard:false, meterRestored:false, rooftopOpen:false });
  assert.deepEqual(parseMissionProgress('{"rooftopOpen":true}'), { stairwellHeard:false, meterRestored:false, rooftopOpen:false });
  const round = parseMissionProgress(serializeMissionProgress({ stairwellHeard:true, meterRestored:true, rooftopOpen:false }));
  assert.deepEqual(round, { stairwellHeard:true, meterRestored:true, rooftopOpen:false });
});

test('HUD and new beats are wired in the shell and world', () => {
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  const main = readFileSync(new URL('../../src/main.js', import.meta.url), 'utf8');
  assert.match(html, /id="objective-hud"/);
  assert.match(main, /completeStairwell/);
  assert.match(main, /restoreMeter/);
  assert.match(main, /openRooftop/);
  assert.match(main, /saveMissionProgress/);
});
