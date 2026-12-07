export function getInputCapabilities({ width, coarsePointer }) {
  const mobileViewportControls = width <= 600;
  return {
    mobileViewportControls,
    coarsePointer: Boolean(coarsePointer),
    controlsEnabled: mobileViewportControls || Boolean(coarsePointer)
  };
}

export function shouldEnableTouchLook(capabilities) {
  return Boolean(capabilities?.controlsEnabled);
}
