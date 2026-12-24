export function shouldRunExpensiveUpdate(elapsed, interval) {
  const e = Number(elapsed);
  const i = Number(interval);
  return Number.isFinite(e) && Number.isFinite(i) && i > 0 && e >= i;
}

export function isSoftwareRenderer(rendererName) {
  // Headless CI (SwiftShader) and CPU rasterizers (llvmpipe, Basic Render)
  // pay seconds for a full shadow pass over this scene; real GPUs do not.
  return /swiftshader|llvmpipe|software|basic render/i.test(String(rendererName ?? ''));
}

export function getShadowRefreshIntervalFrames(rendererName) {
  return isSoftwareRenderer(rendererName) ? 240 : 15;
}

export function getRenderBudget({ mobile = false, devicePixelRatio = 1 } = {}) {
  const dpr = Number(devicePixelRatio);
  const safeDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  return {
    pixelRatio: Math.min(safeDpr, mobile ? 1.25 : 1.8),
    shadowMapSize: mobile ? 768 : 1536
  };
}
