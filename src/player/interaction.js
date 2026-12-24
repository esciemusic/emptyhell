/**
 * Choose the interaction target from raycast candidates.
 * Candidates must already be ordered by the raycaster from nearest to farthest.
 * THREE.Raycaster reports hits on invisible objects, so locked/hidden
 * interactables (visible=false until progression unlocks them) must be
 * skipped here or the player gets prompts for objects that are not there.
 */
function isVisibleInWorld(object) {
  for (let node = object; node; node = node.parent) {
    if (node.visible === false) return false;
  }
  return true;
}

export function selectInteractionTarget(hits, { maxDistance = 5.5 } = {}) {
  if (!Array.isArray(hits) || hits.length === 0) return null;
  for (const hit of hits) {
    if (!hit?.object?.userData?.interaction) continue;
    if (!Number.isFinite(hit.distance) || hit.distance > maxDistance) continue;
    if (!isVisibleInWorld(hit.object)) continue;
    return hit.object;
  }
  return null;
}
