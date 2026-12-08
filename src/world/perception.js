export function canPerceive({ distance, radius, lineOfSight }) {
  const d = Number(distance);
  const r = Number(radius);
  return Number.isFinite(d) && Number.isFinite(r) && d >= 0 && r >= 0 && d <= r && Boolean(lineOfSight);
}

export function buildAwareness({ canSeePlayer, distance, playerAction = null }) {
  if (!canSeePlayer) {
    return {
      seen: false,
      lastDistance: null,
      observedAction: null,
      knowledge: []
    };
  }

  return {
    seen: true,
    lastDistance: Number(distance),
    observedAction: playerAction,
    knowledge: []
  };
}
