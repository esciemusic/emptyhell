/**
 * Third-person camera controller.
 * Collision is supplied by the integration layer so this controller stays engine-agnostic.
 */
export class PlayerCameraController {
  constructor({
    distance = 5.05,
    height = 1.28,
    minDistance = 0.8,
    collisionMargin = 0.18
  } = {}) {
    this.distance = distance;
    this.height = height;
    this.minDistance = minDistance;
    this.collisionMargin = collisionMargin;
    this.initialized = false;
  }

  reset() {
    this.initialized = false;
  }

  update({ player, camera, yaw, pitch, dt, speedRatio = 0, reducedMotion = false, collisionDistance = null }) {
    const turnLead = reducedMotion ? 0 : speedRatio * 0.035;
    const targetX = player.position.x + Math.sin(yaw) * turnLead;
    const targetY = player.position.y + this.height;
    const targetZ = player.position.z + Math.cos(yaw) * turnLead;

    const horizontal = Math.cos(pitch) * this.distance;
    const desiredX = targetX - Math.sin(yaw) * horizontal;
    const desiredY = targetY + Math.sin(pitch) * this.distance;
    const desiredZ = targetZ - Math.cos(yaw) * horizontal;

    const rayX = desiredX - targetX;
    const rayY = desiredY - targetY;
    const rayZ = desiredZ - targetZ;
    const length = Math.hypot(rayX, rayY, rayZ) || this.distance;
    const nx = rayX / length;
    const ny = rayY / length;
    const nz = rayZ / length;

    const safeDistance = collisionDistance == null
      ? length
      : Math.max(this.minDistance, Math.min(length, collisionDistance - this.collisionMargin));

    const desiredCamera = {
      x: targetX + nx * safeDistance,
      y: targetY + ny * safeDistance,
      z: targetZ + nz * safeDistance
    };

    const follow = reducedMotion
      ? 1 - Math.pow(0.00001, dt)
      : 1 - Math.pow(0.000000001, dt);

    if (!this.initialized) {
      camera.position.set(desiredCamera.x, desiredCamera.y, desiredCamera.z);
      this.initialized = true;
    } else {
      camera.position.x += (desiredCamera.x - camera.position.x) * follow;
      camera.position.y += (desiredCamera.y - camera.position.y) * follow;
      camera.position.z += (desiredCamera.z - camera.position.z) * follow;
    }

    const walkBob = reducedMotion ? 0 : Math.sin(performance.now() * 0.0095) * 0.006 * speedRatio;
    const lookAhead = reducedMotion ? 0 : speedRatio * 0.025;
    camera.lookAt(
      targetX + Math.sin(yaw) * lookAhead,
      targetY + walkBob,
      targetZ + Math.cos(yaw) * lookAhead
    );

    return {
      distance: safeDistance,
      position: { ...camera.position }
    };
  }
}
