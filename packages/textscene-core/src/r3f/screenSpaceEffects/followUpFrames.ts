/** A frame drawn on a change shows the last frame's scene, so one more frame shows its own (`:2414-2417`). */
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
