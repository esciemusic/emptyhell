const MORNING = Object.freeze({
  sunColor: 0xc9dcf4,
  fogColor: 0x59636c,
  sunIntensity: 1.15,
  hemiIntensity: 0.68,
  warmIntensity: 5.5,
  fogDensity: 0.0068,
  skyTopColor: 0x202a35,
  skyHorizonColor: 0x77808a
});

const DAY = Object.freeze({
  sunColor: 0xd9e0e5,
  fogColor: 0x6f7880,
  sunIntensity: 1.62,
  hemiIntensity: 0.86,
  warmIntensity: 6.5,
  fogDensity: 0.0052,
  skyTopColor: 0x5d7182,
  skyHorizonColor: 0xb2b8b9
});

const EVENING = Object.freeze({
  sunColor: 0xd6a477,
  fogColor: 0x51464a,
  sunIntensity: 0.92,
  hemiIntensity: 0.62,
  warmIntensity: 11.5,
  fogDensity: 0.0072,
  skyTopColor: 0x302d35,
  skyHorizonColor: 0xa07868
});

const NIGHT = Object.freeze({
  sunColor: 0x7189ad,
  fogColor: 0x171b20,
  sunIntensity: 0.42,
  hemiIntensity: 0.48,
  warmIntensity: 8.5,
  fogDensity: 0.0082,
  skyTopColor: 0x090f18,
  skyHorizonColor: 0x252e3a
});

function normalize(minutes) {
  const value = Number(minutes);
  if (!Number.isFinite(value)) return 480;
  return ((value % 1440) + 1440) % 1440;
}

function blend(a, b, t) {
  return {
    sunColor: t < 0.5 ? a.sunColor : b.sunColor,
    fogColor: t < 0.5 ? a.fogColor : b.fogColor,
    sunIntensity: a.sunIntensity + (b.sunIntensity - a.sunIntensity) * t,
    hemiIntensity: a.hemiIntensity + (b.hemiIntensity - a.hemiIntensity) * t,
    warmIntensity: a.warmIntensity + (b.warmIntensity - a.warmIntensity) * t,
    fogDensity: a.fogDensity + (b.fogDensity - a.fogDensity) * t,
    skyTopColor: t < 0.5 ? a.skyTopColor : b.skyTopColor,
    skyHorizonColor: t < 0.5 ? a.skyHorizonColor : b.skyHorizonColor
  };
}

export function getWorldLighting(minutes) {
  const m = normalize(minutes);

  if (m < 5 * 60) return NIGHT;
  if (m < 7 * 60) return blend(NIGHT, MORNING, (m - 300) / 120);
  if (m < 10 * 60) return blend(MORNING, DAY, (m - 420) / 180);
  if (m < 17 * 60) return DAY;
  if (m < 20 * 60) return blend(DAY, EVENING, (m - 1020) / 180);
  if (m < 22 * 60) return blend(EVENING, NIGHT, (m - 1200) / 120);
  return NIGHT;
}
