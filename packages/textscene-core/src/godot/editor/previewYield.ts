/** Which of the 3D editor's previews a scene takes away by holding its own sun or sky. */

/** A node that answers `Object::call`, such as a node handle of an open scene. */
interface CallTarget {
  call(method: string, ...args: unknown[]): Promise<unknown>;
}

/** The scene's root node: its parent is the root window. */
interface SceneRoot {
  getParent(): CallTarget | null;
}

/** Whether the scene supplies its own sun and sky, so Godot disables the preview of each. */
export interface ScenePreviewYield {
  readonly sceneHasSun: boolean;
  readonly sceneHasEnvironment: boolean;
}

/** With no scene open, both previews are on offer. */
export const NOTHING_YIELDED: ScenePreviewYield = { sceneHasSun: false, sceneHasEnvironment: false };

// node_3d_editor_plugin.cpp:9322 counts every node below the scene's viewport, the unowned root too.
async function holdsClass(window: CallTarget, className: string): Promise<boolean> {
  const found = await window.call('find_children', '', className, true, false);
  return Array.isArray(found) && found.length > 0;
}

/** One function for every reader, so a reader that shares reads by function reads the tree once. */
export async function previewYieldOf(root: SceneRoot): Promise<ScenePreviewYield> {
  const window = root.getParent();
  if (!window) return NOTHING_YIELDED;
  const [sceneHasSun, sceneHasEnvironment] = await Promise.all([
    holdsClass(window, 'DirectionalLight3D'),
    holdsClass(window, 'WorldEnvironment'),
  ]);
  return { sceneHasSun, sceneHasEnvironment };
}
