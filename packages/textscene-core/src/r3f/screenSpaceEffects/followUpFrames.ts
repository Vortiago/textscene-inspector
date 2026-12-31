import * as THREE from 'three';

/** A frame drawn on a change shows the last frame's scene (`render_forward_clustered.cpp:2414-2417`). */
export class FollowUpFrames {
  /** Whether the next frame is the one the last asked for. Written only by `copied`. */
  private isNextAsked = false;

  /** Counts a frame whose colour was kept, and is true when it asks for one more. */
  copied(): boolean {
    const asks = !this.isNextAsked;
    this.isNextAsked = asks;
    return asks;
  }
}

// Each gather bounces the last frame's light again. Bound the redraws even for a playing scene.
const INDIRECT_LIGHT_FRAMES = 4;

/** A new view, a scene edit or a load reaching the scene restarts the light's history. */
export class IndirectLightFrames {
  private readonly world = new THREE.Matrix4();
  private readonly projection = new THREE.Matrix4();
  private revision: number | null = null;
  private hadWork = false;
  private remaining = 0;

  /** @perFrame */
  begin(camera: THREE.Camera, revision: number, hasWork: boolean): void {
    if (
      this.revision === revision &&
      this.hadWork === hasWork &&
      this.world.equals(camera.matrixWorld) &&
      this.projection.equals(camera.projectionMatrix)
    )
      return;
    this.world.copy(camera.matrixWorld);
    this.projection.copy(camera.projectionMatrix);
    this.revision = revision;
    this.hadWork = hasWork;
    this.remaining = INDIRECT_LIGHT_FRAMES;
  }

  /** How many draws this copy still needs, counting the next one. @perFrame */
  copied(): number {
    const left = this.remaining;
    if (left > 0) this.remaining--;
    return left;
  }
}
