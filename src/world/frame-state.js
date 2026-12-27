// Pure frame-state helpers, kept out of main.js so the pause/modal rules
// and DOM-write caching are unit-testable without a browser.

export function isSimulationFrozen({ pauseOpen = false, mapOpen = false, interactionOpen = false } = {}) {
  return Boolean(pauseOpen || mapOpen || interactionOpen);
}

export function simulationDelta(dt, frozen) {
  if (!Number.isFinite(dt) || dt <= 0 || frozen) return 0;
  return dt;
}

// Returns true only when a cached DOM value actually changes, so per-frame
// style/text writes can be skipped while nothing moved.
export function valueChanged(previous, next) {
  return previous !== next;
}

export function createCollider(x, z, w, d) {
  return { minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 };
}

// Remove exactly the collider object that was added. Searching by a mesh
// (or any other object) must not remove an unrelated bounds entry.
export function removeCollider(colliders, collider) {
  const index = colliders.indexOf(collider);
  if (index < 0) return false;
  colliders.splice(index, 1);
  return true;
}
