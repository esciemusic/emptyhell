/**
 * Choose the interaction target from raycast candidates.
 * Candidates must already be ordered by the raycaster from nearest to farthest.
 */
export function selectInteractionTarget(hits, { maxDistance = 5.5 } = {}) {
  if (!Array.isArray(hits) || hits.length === 0) return null;
  const first = hits[0];
  if (!first?.object?.userData?.interaction) return null;
  if (typeof first.distance !== 'number' || first.distance > maxDistance) return null;
  return first.object;
}
