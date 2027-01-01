import * as THREE from 'three';
import type { ViewQuality } from '@textscene/utils/viewShow';
import type { ViewWork } from '../../resources/viewWork.js';
import { isViewWorking, WorkBetweenFrames } from '../sceneWork.js';

// Two more gathers still changed indirect light by 5/255. Allow two further bounces before going idle.
const INDIRECT_LIGHT_FRAMES = 4;

/** Inputs that change what a still view draws into its last frame. */
export interface FrameInputs {
  readonly revision: number;
  readonly transforms: number;
  /** The view provider keeps this object while the settings have the same values. */
  readonly quality: ViewQuality;
  readonly work: ViewWork | null;
}

/** A changed view needs the next frame's trace, or several gathers with indirect light. */
export class FollowUpFrames {
  private readonly world = new THREE.Matrix4();
  private readonly projection = new THREE.Matrix4();
  private inputFrame = -1;
  private transforms = -1;
  private revision: number | null = null;
  private quality: ViewQuality | null = null;
  private between: WorkBetweenFrames | null = null;
  private work: ViewWork | null = null;
  private hadWork = false;
  private remaining = 0;

  constructor(private readonly readsLight: boolean) {}

  /** @perFrame */
  begin(
    camera: THREE.Camera,
    { revision, transforms, quality, work }: FrameInputs,
    inputFrame: number
  ): void {
    const hasWork = isViewWorking(work);
    if (
      this.work === work &&
      !this.between?.takeBegun() &&
      this.inputFrame === inputFrame &&
      this.transforms === transforms &&
      this.revision === revision &&
      this.quality === quality &&
      this.hadWork === hasWork &&
      this.world.equals(camera.matrixWorld) &&
      this.projection.equals(camera.projectionMatrix)
    )
      return;
    if (this.work !== work) {
      this.work = work;
      this.between = work && new WorkBetweenFrames(work);
    }
    this.world.copy(camera.matrixWorld);
    this.projection.copy(camera.projectionMatrix);
    this.quality = quality;
    this.inputFrame = inputFrame;
    this.transforms = transforms;
    this.revision = revision;
    this.hadWork = hasWork;
    this.remaining = this.readsLight ? INDIRECT_LIGHT_FRAMES : 1;
  }

  /** How many draws this copy still needs, counting the next one. @perFrame */
  copied(): number {
    this.between?.endFrame();
    const left = this.remaining;
    if (left > 0) this.remaining--;
    return left;
  }
}
