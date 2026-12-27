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

export function getRenderBudget({ mobile = false, devicePixelRatio = 1, width = 0, height = 0, software = false } = {}) {
  const dpr = Number(devicePixelRatio);
  const safeDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  // Quality first, guarded by total pixels: phones report DPR 2.6-3, and
  // the old 1.25 cap rendered at ~42% linear resolution (491px wide on a
  // 393 CSS px phone) — the main reason the game looked blurry. Cap at
  // DPR 2 and at a total-pixel budget so large/high-DPR screens stay fast.
  // Software rasterizers (headless CI) pay per pixel on CPU: keep them at
  // the old budget so tests stay fast; real phone/desktop GPUs get DPR 2.
  const cap = software ? 1 : 2;
  const maxPixels = software ? 600000 : (mobile ? 2400000 : 4200000);
  let pixelRatio = Math.min(safeDpr, cap);
  const w = Number(width), h = Number(height);
  if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
    const pixels = w * h * pixelRatio * pixelRatio;
    if (pixels > maxPixels) pixelRatio *= Math.sqrt(maxPixels / pixels);
  }
  return {
    pixelRatio: Math.max(1, Math.round(pixelRatio * 100) / 100),
    shadowMapSize: software ? 768 : (mobile ? 1024 : 2048)
  };
}
