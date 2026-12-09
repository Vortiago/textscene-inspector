/**
 * When a view's last frame asks for another frame. SSR and SSIL read the colour of the frame before,
 * as Godot's do (`render_forward_clustered.cpp:2414-2417`), so a frame drawn on a change shows the
 * scene before it. One more frame then shows the scene it draws. The preview draws only on a
 * change, so it asks for that frame itself.
 */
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
