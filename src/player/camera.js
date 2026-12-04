import * as THREE from 'three';

/**
 * Third-person camera controller.
 * Collision is supplied by the integration layer so this controller stays engine-agnostic.
 */
export class PlayerCameraController {
  constructor({
    distance = 5.05,
    height = 1.28,
    minDistance = 0.8,
    collisionMargin = 0.18,
    followSharpness = 1 - Math.pow(0.000000001, 1 / 60)
  } = {}) {
    this.distance = distance;
    this.height = height;
    this.minDistance = minDistance;
    this.collisionMargin = collisionMargin;
    this.followSharpness = followSharpness;
    this.initialized = false;
    this.position = new THREE.Vector3();
    this.target = new THREE.Vector3();
    this.desired = new THREE.Vector3();
    this.ray = new THREE.Vector3();
    this.lookTarget = new THREE.Vector3();
  }

  reset() {
    this.initialized = false;
  }

  update({ player, camera, yaw, pitch, dt, speedRatio = 0, reducedMotion = false, collisionDistance = null }) {
    const turnLead = reducedMotion ? 0 : THREE.MathUtils.clamp(speedRatio * 0.035, -0.05, 0.05);
    this.target.set(
      player.position.x + Math.sin(yaw) * turnLead,
      player.position.y + this.height,
      player.position.z + Math.cos(yaw) * turnLead
    );

    const horizontal = Math.cos(pitch) * this.distance;
    this.desired.set(
      this.target.x - Math.sin(yaw) * horizontal,
      this.target.y + Math.sin(pitch) * this.distance,
      this.target.z - Math.cos(yaw) * horizontal
    );

    this.ray.copy(this.desired).sub(this.target);
    const length = this.ray.length();
    if (length > 0) this.ray.multiplyScalar(1 / length);

    const safeDistance = collisionDistance == null
      ? length
      : Math.max(this.minDistance, Math.min(length, collisionDistance - this.collisionMargin));

    const cameraTarget = this.target.clone().addScaledVector(this.ray, safeDistance);
    const follow = reducedMotion
      ? 1 - Math.pow(0.00001, dt)
      : 1 - Math.pow(0.000000001, dt);

    this.position.copy(cameraTarget);
    if (!this.initialized) {
      camera.position.copy(this.position);
      this.initialized = true;
    } else {
      camera.position.lerp(this.position, follow);
    }

    const walkBob = reducedMotion ? 0 : Math.sin(performance.now() * 0.0095) * 0.006 * speedRatio;
    const lookAhead = reducedMotion ? 0 : speedRatio * 0.025;
    this.lookTarget.set(
      this.target.x + Math.sin(yaw) * lookAhead,
      this.target.y + walkBob,
      this.target.z + Math.cos(yaw) * lookAhead
    );
    camera.lookAt(this.lookTarget);

    return {
      distance: safeDistance,
      position: camera.position.clone(),
      target: this.target.clone()
    };
  }
}
