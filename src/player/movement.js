import * as THREE from 'three';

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
    const direction = input.clone();
    if (direction.lengthSq() > 1) direction.normalize();

    const speed = sprinting ? this.runSpeed : this.walkSpeed;
    const response = sprinting ? this.runResponse : this.walkResponse;

    if (direction.lengthSq() > 0) {
      velocity.x = THREE.MathUtils.damp(velocity.x, direction.x * speed, response, dt);
      velocity.z = THREE.MathUtils.damp(velocity.z, direction.z * speed, response, dt);
    } else {
      velocity.x = THREE.MathUtils.damp(velocity.x, 0, this.stopResponse, dt);
      velocity.z = THREE.MathUtils.damp(velocity.z, 0, this.stopResponse, dt);
    }

    return {
      direction,
      velocity,
      speed: Math.hypot(velocity.x, velocity.z),
      sprinting
    };
  }
}
