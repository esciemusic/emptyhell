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
