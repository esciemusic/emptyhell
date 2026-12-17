export function getSurfaceTreatment() {
  return Object.freeze({
    asphalt: Object.freeze({ roughness: 0.9, metalness: 0.02 }),
    concrete: Object.freeze({ roughness: 0.96, metalness: 0.01 }),
    snow: Object.freeze({ roughness: 1, metalness: 0 }),
    brick: Object.freeze({ roughness: 0.91, metalness: 0 }),
    metal: Object.freeze({ roughness: 0.62, metalness: 0.32 }),
    glass: Object.freeze({ roughness: 0.38, metalness: 0.12 })
  });
}
