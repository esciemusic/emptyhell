export const EVERYBODY_AESTHETIC = Object.freeze({
  palette: Object.freeze({
    void: 0x08090b,
    atmosphere: 0x171b20,
    paper: 0xe7e1d5,
    street: 0x343638,
    skin: 0x765b4c,
    clothing: 0x171b20,
    accent: 0x6f86a8
  }),
  camera: Object.freeze({
    distance: 4.45,
    height: 1.18,
    fov: 60
  }),
  movement: Object.freeze({
    walkSpeed: 3.4,
    runSpeed: 6.5
  })
});

export function getEverybodyAesthetic({ reducedMotion = false } = {}) {
  return {
    ...EVERYBODY_AESTHETIC,
    camera: {
      ...EVERYBODY_AESTHETIC.camera,
      fov: reducedMotion ? 60 : 60
    },
    movement: { ...EVERYBODY_AESTHETIC.movement }
  };
}
