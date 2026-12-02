import { useMemo } from 'react';
import { ROOT_VIEWPORT_PATH } from '../contexts/EnclosingViewportContext.js';
import { useCurrentCamera2D, useCurrentCamera3D } from '../currentCamera.js';
import { liveTreeOf } from '../liveSceneTree.js';
import { useLiveTreeSelection, type SharedLiveTree } from '../useLiveSceneTree.js';
import { holdsResource } from '../../godot/scene/resourceLiteral.js';
import { LOAD_OUTCOMES } from '../../resources/fileKinds.js';
import { nodeReference, type ResourceSnapshot } from '../../resources/reading/index.js';
import { SCRIPT_FILE } from '../../resources/script/kind.js';
import type { SceneScope } from '../../parser/types.js';
import type { ViewSettled } from '../viewStatus/viewStatus.js';

/** Whether Godot readies the script `script` names: not when its file fails to load. */
function readiesScript(script: string, scope: SceneScope, snapshot: ResourceSnapshot): boolean {
  const { value } = snapshot.read(nodeReference(script, scope), SCRIPT_FILE);
  if (!value?.address) return true;
  return snapshot.loaded(LOAD_OUTCOMES, value.address).value?.isFailed !== true;
}

/** The live nodes whose script Godot readies, each script read in the scope of the file that wrote it. */
function scriptedNodesOf({ roots, ctx }: SharedLiveTree, snapshot: ResourceSnapshot): number {
  let scripted = 0;
  liveTreeOf(roots, ctx).fold<void, void>(undefined, ({ raw, step }, _, descendInto) => {
    if (raw.isUnowned) return;
    const script = step.node.rawProperties.script;
    if (holdsResource(script) && readiesScript(script!, step.scope, snapshot)) scripted++;
    descendInto();
  });
  return scripted;
}

/** What the In-game view cannot show of the game's first frame. A script inside a SubViewport runs too. */
export function useGameStartFacts(): ViewSettled {
  const scriptedNodeCount = useLiveTreeSelection(scriptedNodesOf, Object.is) ?? 0;
  const currentCamera3D = useCurrentCamera3D(ROOT_VIEWPORT_PATH);
  const currentCamera2D = useCurrentCamera2D(ROOT_VIEWPORT_PATH);
  return useMemo(
    () => ({
      scriptedNodeCount,
      hasCurrentCamera: currentCamera3D !== null || currentCamera2D !== null,
    }),
    [scriptedNodeCount, currentCamera3D, currentCamera2D]
  );
}
