/** renderer_scene_cull.h:59 */
export const MAX_UPDATE_SHADOWS = 512;

/** renderer_scene_cull.h:724-735 */
const MULTIPLE_CAMERA_FRAMES = 60;

/** renderer_scene_cull.h:711-756, renderer_scene_cull.cpp:3477-3515 */
export class ShadowUpdates {
  version = 0;
  private remaining = 1;
  private lastFrame = -1;
  private multipleUntil = -1;

  get pending(): boolean {
    return this.remaining !== 0;
  }

  /** A second camera needs a complete map, even if the first one drew only part of it. */
  visit(frame: number): void {
    if (this.lastFrame === frame) this.multipleUntil = frame + MULTIPLE_CAMERA_FRAMES;
    this.lastFrame = frame;
  }

  invalidate(): void {
    this.remaining = this.lastFrame < this.multipleUntil ? 1 : 2;
  }

  /** Consume a visible update. A true result limits this draw to casters that can affect this camera. */
  advance(): boolean {
    if (!this.pending) return false;
    this.version++;
    this.remaining--;
    return this.pending;
  }
}
