/**
 * Puts a green `THREE.BoxHelper` around the selected node's object. It mounts
 * inside `<Canvas>` beside `<NodeDispatcher>`, renders no DOM, and does
 * nothing outside a SelectionProvider. `useSceneHelper` owns the lifecycle.
 */
import * as THREE from 'three';
import { useOptionalSelection, useSelectedNodePath } from '../contexts/SelectionContext.js';
import { useHelperTickUpdate, useSceneHelper } from '../hooks/useTHREEHelper.js';
import { useResourceLoader } from '../../resources/ResourceLoaderContext.js';
import { useDrawnContentVersion } from '../../resources/useCacheVersion';
import { WorldBoxHelper } from './WorldBoxHelper.js';

// The selection colour of the imperative `HelperManager.highlightNode`.
const HIGHLIGHT_COLOR = 0x00ff00;

/** Written once, by the first box. Never disposed: a material per box would build a program each. */
let highlightLines: THREE.LineBasicMaterial | undefined;

/** Built at the first selection, so its id sorts after the scene's materials, as a box's own did. */
function sharedHighlightLines(): THREE.LineBasicMaterial {
  return (highlightLines ??= new THREE.LineBasicMaterial({ color: HIGHLIGHT_COLOR, toneMapped: false }));
}

export function SelectionHighlight() {
  const selectedNodePath = useSelectedNodePath();
  const nodeObjectMap = useOptionalSelection()?.nodeObjectMap ?? null;
  const tickUpdate = useHelperTickUpdate();
  // With the tick gate closed, bounds still change when a GLB, a sub-scene or a resource file
  // replaces its placeholder inside the selection. Recreate the helper then.
  const resourceVersion = useDrawnContentVersion(useResourceLoader());

  useSceneHelper<THREE.BoxHelper>(
    () => {
      const target = selectedNodePath && nodeObjectMap ? (nodeObjectMap.get(selectedNodePath) ?? null) : null;
      if (!target) return null;
      const helper = new WorldBoxHelper(target, sharedHighlightLines());
      helper.name = 'tscn-selection-highlight';
      return helper;
    },
    [selectedNodePath, nodeObjectMap, resourceVersion],
    { tickUpdate }
  );

  return null;
}
