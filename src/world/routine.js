const MINUTES_PER_DAY = 24 * 60;

function normalize(minutes) {
  const value = Number(minutes);
  if (!Number.isFinite(value)) return 0;
  return ((value % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
}

function inRange(time, start, end) {
  const t = normalize(time);
  const a = normalize(start);
  const b = normalize(end);
  if (a === b) return true;
  return a < b ? t >= a && t < b : t >= a || t < b;
}

export function getRoutineSegment(routine, minutes) {
  if (!Array.isArray(routine) || routine.length === 0) return null;
  return routine.find(segment => inRange(minutes, segment.start, segment.end)) || null;
}

export function getMinutesUntilTransition(routine, minutes) {
  const active = getRoutineSegment(routine, minutes);
  if (!active) return null;
  const now = normalize(minutes);
  const end = normalize(active.end);
  return normalize(end - now);
}
