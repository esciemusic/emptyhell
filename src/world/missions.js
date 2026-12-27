// Mission chain: one grounded objective at a time, derived from world flags.
// EVERYBODY-grounded: ordinary building life, no likenesses, no exposition dump.
export const MISSION_STORAGE_KEY = 'emptyhell.missions.v1';

export const NEW_MISSION_FLAGS = ['stairwellHeard', 'meterRestored', 'rooftopOpen'];

export function parseMissionProgress(raw) {
  const progress = { stairwellHeard: false, meterRestored: false, rooftopOpen: false };
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== 'object') return progress;
    for (const flag of NEW_MISSION_FLAGS) progress[flag] = parsed[flag] === true;
    // Chain integrity: later beats cannot be done before earlier ones.
    if (!progress.stairwellHeard) { progress.meterRestored = false; progress.rooftopOpen = false; }
    if (!progress.meterRestored) progress.rooftopOpen = false;
    return progress;
  } catch { return progress; }
}

export function serializeMissionProgress(progress) {
  return JSON.stringify({
    stairwellHeard: progress?.stairwellHeard === true,
    meterRestored: progress?.stairwellHeard === true && progress?.meterRestored === true,
    rooftopOpen: progress?.meterRestored === true && progress?.rooftopOpen === true
  });
}

// state: { signalsFound, signalsTotal, route, transmission, encounter, door,
// fragment, trail, power, access, chamber, sublevel, lowerSignal,
// stairwellHeard, meterRestored, rooftopOpen }
export function currentObjective(state = {}) {
  const s = state;
  const step = (id, title, detail) => ({ id, title, detail, complete: false });
  if ((s.signalsFound ?? 0) < (s.signalsTotal ?? 3))
    return step('signals', 'FIND THE SIGNALS', `${s.signalsFound ?? 0} / ${s.signalsTotal ?? 3} found in Parc-Extension`);
  if (!s.route) return step('route', 'FOLLOW THE SIGNAL', 'The railway corridor is open');
  if (!s.transmission) return step('transmission', 'ANSWER THE TRANSMISSION', 'A second receiver is waiting');
  if (!s.encounter) return step('encounter', 'STAY WITH THE ENCOUNTER', 'No message plays until you stay');
  if (!s.door) return step('door', 'OPEN THE PATH', 'The door beyond the encounter');
  if (!s.fragment) return step('fragment', 'FIND THE FRAGMENT', 'What the signal left behind');
  if (!s.trail) return step('trail', 'REACH THE TERMINAL', 'Follow the trail to its end');
  if (!s.power) return step('power', 'RESTORE POWER', 'The block is still dark');
  if (!s.access) return step('access', 'ENTER THE ENCLOSURE', 'Power reached the structure');
  if (!s.chamber) return step('chamber', 'LISTEN IN THE CHAMBER', 'The receiver is close enough to hear');
  if (!s.sublevel) return step('descent', 'GO BELOW', 'A second vibration under the chamber');
  if (!s.lowerSignal) return step('lower-signal', 'ANSWER THE LOWER SIGNAL', 'The gate ahead carries it');
  if (!s.stairwellHeard) return step('stairwell', 'THROUGH THE GATE — LISTEN', 'Everybody is somebody’s main character. Hear the building');
  if (!s.meterRestored) return step('meter', 'RESTORE THE HALLWAY LIGHT', 'The meter room breaker is dead');
  if (!s.rooftopOpen) return step('rooftop', 'OPEN THE ROOFTOP DOOR', 'Cold air above the block');
  return { id: 'complete', title: 'EVERYBODY GOES HOME', detail: 'The building is lit. The slice is complete — for now', complete: true };
}

export function missionProgressCount(state = {}) {
  const flags = ['route','transmission','encounter','door','fragment','trail','power','access','chamber','sublevel','lowerSignal','stairwellHeard','meterRestored','rooftopOpen'];
  const signalsDone = (state.signalsFound ?? 0) >= (state.signalsTotal ?? 3) ? 1 : 0;
  return { done: signalsDone + flags.filter(f => state[f] === true).length, total: flags.length + 1 };
}
