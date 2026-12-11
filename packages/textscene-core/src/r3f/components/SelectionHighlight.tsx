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

/** One material for every selection box, never disposed: a box per hover would build a program each. */
const HIGHLIGHT_LINES = new THREE.LineBasicMaterial({ color: HIGHLIGHT_COLOR, toneMapped: false });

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
      const helper = new WorldBoxHelper(target, HIGHLIGHT_LINES);
      helper.name = 'tscn-selection-highlight';
      return helper;
    },
    [selectedNodePath, nodeObjectMap, resourceVersion],
    { tickUpdate }
  );

  return null;
}
