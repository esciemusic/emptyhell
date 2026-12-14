export function shouldRunExpensiveUpdate(elapsed, interval) {
  const e = Number(elapsed);
  const i = Number(interval);
  return Number.isFinite(e) && Number.isFinite(i) && i > 0 && e >= i;
}

export function getRenderBudget({ mobile = false, devicePixelRatio = 1 } = {}) {
  const dpr = Number(devicePixelRatio);
  const safeDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  return {
    pixelRatio: Math.min(safeDpr, mobile ? 1.25 : 1.8),
    shadowMapSize: mobile ? 768 : 1536
  };
}
