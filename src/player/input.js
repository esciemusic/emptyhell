export function getInputCapabilities({ width, coarsePointer, maxTouchPoints = 0 }) {
  const mobileViewportControls = width <= 600;
  const touchCapable = Number(maxTouchPoints) > 0;
  return {
    mobileViewportControls,
    coarsePointer: Boolean(coarsePointer),
    maxTouchPoints: Number(maxTouchPoints) || 0,
    touchCapable,
    controlsEnabled: mobileViewportControls || (Boolean(coarsePointer) && touchCapable)
  };
}

export function shouldEnableTouchLook(capabilities) {
  return Boolean(capabilities?.controlsEnabled);
}

export function shouldAutoPauseOnPointerLockLoss({
  controlsEnabled,
  locked,
  pauseOpen,
  mapOpen = false,
  interactionOpen = false
} = {}) {
  // Opening the map or an interaction panel exits pointer lock on purpose so
  // the player can use the modal. Only an unexpected loss (Escape handled by
  // the browser, alt-tab, browser UI) should auto-pause; pausing for a modal
  // stacks the pause screen underneath it, and closing the modal then lands
  // on pause instead of returning to the game. Touch play has no pointer-lock
  // lifecycle at all.
  return !controlsEnabled && !locked && !pauseOpen && !mapOpen && !interactionOpen;
}
