import type { NodeHandle } from '../../../scene/nodeHandle.js';
import type { Scene } from '../../../scene/openScene.js';
import { useSceneRead } from '../TscnPreviewShell/sceneRead.js';

/** Whether the scene supplies its own sun and sky, so Godot disables the preview of each. */
export interface ScenePreviewYield {
  readonly sceneHasSun: boolean;
  readonly sceneHasEnvironment: boolean;
}

/** With no scene open, both previews are on offer. */
export const NOTHING_YIELDED: ScenePreviewYield = { sceneHasSun: false, sceneHasEnvironment: false };

// node_3d_editor_plugin.cpp:9322 counts every node below the scene's viewport, the unowned root too.
async function holdsClass(root: NodeHandle, type: string): Promise<boolean> {
  const found = await root.getParent()?.call('find_children', '', type, true, false);
  return Array.isArray(found) && found.length > 0;
}

async function previewYieldOf(root: NodeHandle): Promise<ScenePreviewYield> {
  const [sceneHasSun, sceneHasEnvironment] = await Promise.all([
    holdsClass(root, 'DirectionalLight3D'),
    holdsClass(root, 'WorldEnvironment'),
  ]);
  return { sceneHasSun, sceneHasEnvironment };
}

/** Asked again on each change of the scene's text or tree. Null until the first answer lands. */
export function useScenePreviewYield(scene: Scene): ScenePreviewYield | null {
  return useSceneRead(scene, previewYieldOf);
}
