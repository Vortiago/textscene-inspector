/** Written only by `drawInSharedView`: the view whose draws share one scene, or null outside such a view. */
let sharedView: number | null = null;

/**
 * Marks the next draws as one view's, whose scene holds until `null` (render_forward_clustered.cpp:2843).
 * @perFrame
 */
export function drawInSharedView(view: number | null): void {
  sharedView = view;
}

/**
 * The shared view under way, or null for a draw that writes its own scene.
 * @perFrame
 */
export function sharedDrawView(): number | null {
  return sharedView;
}
