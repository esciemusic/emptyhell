const MINUTES_PER_DAY = 24 * 60;

export function normalizeWorldMinutes(minutes) {
  const value = Number(minutes);
  if (!Number.isFinite(value)) return 0;
  return ((value % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
}

export function parseSavedWorldMinutes(raw, fallback = 8 * 60) {
  // localStorage.getItem returns null on first visit and Number(null) is 0,
  // which used to start a brand-new player at midnight instead of 08:00.
  if (raw === null || raw === undefined || String(raw).trim() === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? normalizeWorldMinutes(value) : fallback;
}

export function formatWorldTime(minutes) {
  const normalized = Math.floor(normalizeWorldMinutes(minutes));
  const hours = Math.floor(normalized / 60);
  const mins = normalized % 60;
  return String(hours).padStart(2, '0') + ':' + String(mins).padStart(2, '0');
}

export class WorldClock {
  constructor({ minutes = 8 * 60, minutesPerRealSecond = 1 } = {}) {
    this.minutesPerRealSecond = Number(minutesPerRealSecond);
    if (!Number.isFinite(this.minutesPerRealSecond) || this.minutesPerRealSecond <= 0) {
      throw new RangeError('minutesPerRealSecond must be greater than zero');
    }
    this.minutes = normalizeWorldMinutes(minutes);
  }

  update(realSeconds) {
    const seconds = Number(realSeconds);
    if (!Number.isFinite(seconds) || seconds < 0) return this.minutes;
    this.minutes = normalizeWorldMinutes(this.minutes + seconds * this.minutesPerRealSecond);
    return this.minutes;
  }

  set(minutes) {
    this.minutes = normalizeWorldMinutes(minutes);
    return this.minutes;
  }

  get hour() {
    return Math.floor(this.minutes / 60);
  }

  get minute() {
    return Math.floor(this.minutes % 60);
  }

  get display() {
    return formatWorldTime(this.minutes);
  }
}
