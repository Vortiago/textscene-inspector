import { COMMIT_FRAMES_AFTER_SETTLE } from '../../resources/ResourceLoaderContext.js';
import type { ViewWork } from '../../resources/viewWork.js';
import { isViewWorking } from '../sceneWork.js';

/** Godot instantiates a scene only once it has loaded (editor_node.cpp:4745-4792): no half-loaded frame. */
export class FirstLoadGate {
  /** Written only by `isHeld`: the frames since the view last had work in flight. */
  private settledFrames = 0;
  /** Written only by `isHeld`. Once open, a later load draws as it arrives. */
  private isOpen: boolean;

  constructor(private readonly work: ViewWork | null) {
    this.isOpen = work === null;
  }

  /**
   * Call it once a frame.
   * @perFrame
   */
  isHeld(): boolean {
    if (this.isOpen) return false;
    this.settledFrames = isViewWorking(this.work) ? 0 : this.settledFrames + 1;
    this.isOpen = this.settledFrames > COMMIT_FRAMES_AFTER_SETTLE;
    return !this.isOpen;
  }
}
