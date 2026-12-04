function damp(current, target, smoothing, dt) {
  const t = 1 - Math.exp(-smoothing * dt);
  return current + (target - current) * t;
}

/**
 * Pure player locomotion controller.
 * Physics/collision remain owned by the game integration layer.
 */
export class PlayerMovementController {
  constructor({ walkSpeed = 3.6, runSpeed = 7, walkResponse = 18, runResponse = 16, stopResponse = 24 } = {}) {
    this.walkSpeed = walkSpeed;
    this.runSpeed = runSpeed;
    this.walkResponse = walkResponse;
    this.runResponse = runResponse;
    this.stopResponse = stopResponse;
  }

  update({ input, sprinting, velocity, dt }) {
    const length = Math.hypot(input.x, input.z);
    const nx = length > 1 ? input.x / length : input.x;
    const nz = length > 1 ? input.z / length : input.z;
    const hasInput = Math.hypot(nx, nz) > 0;

    const speed = sprinting ? this.runSpeed : this.walkSpeed;
    const response = sprinting ? this.runResponse : this.walkResponse;

    if (hasInput) {
      velocity.x = damp(velocity.x, nx * speed, response, dt);
      velocity.z = damp(velocity.z, nz * speed, response, dt);
    } else {
      velocity.x = damp(velocity.x, 0, this.stopResponse, dt);
      velocity.z = damp(velocity.z, 0, this.stopResponse, dt);
    }

    return {
      direction: { x: nx, z: nz },
      velocity,
      speed: Math.hypot(velocity.x, velocity.z),
      sprinting
    };
  }
}
