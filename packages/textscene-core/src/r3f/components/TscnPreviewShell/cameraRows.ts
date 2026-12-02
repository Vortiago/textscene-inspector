import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useSceneCameras, useSceneTreeSubscription } from '../../currentCamera.js';
import type { CameraState } from '../../../scene/viewportCameras.js';
import type { NodeHandle } from '../../../scene/nodeHandle.js';
import type { Scene } from '../../../scene/openScene.js';
import * as logger from '../../../logger.js';
import { nodeAtLivePath } from '../../../scene/rootWindow.js';

/** A camera of the scene as the panel lists it: its state, its node and its kind. */
export interface CameraRow extends CameraState {
  readonly node: NodeHandle;
  readonly dimension: '3D' | '2D';
}

type CameraKind = Pick<CameraRow, 'node' | 'dimension'>;

/** The cameras in the order they enter the tree, kinds read with `is_class`. Null until the reads land. */
export function useCameraRows(scene: Scene): readonly CameraRow[] | null {
  const states = useSceneCameras(scene);
  const kinds = useCameraKinds(scene, [...states.keys()].join('\n'));
  if (!kinds) return null;
  return [...states.values()].flatMap((state) => {
    const kind = kinds.get(state.path);
    const node = kind && currentNodeOf(scene, kind.node, state.path);
    return kind && node ? [{ ...state, ...kind, node }] : [];
  });
}

/** A new text frees the handle a read holds before the next read lands, so a click finds the new node. */
function currentNodeOf(scene: Scene, read: NodeHandle, path: string): NodeHandle | null {
  return read.isInsideTree() ? read : nodeAtLivePath(scene, path);
}

/** Read again only for a new text or a camera that enters or leaves, so a current switch reads nothing. */
function useCameraKinds(scene: Scene, pathList: string): ReadonlyMap<string, CameraKind> | null {
  const paths = useMemo(() => (pathList ? pathList.split('\n') : []), [pathList]);
  const parse = useSyncExternalStore(useSceneTreeSubscription(scene), () => scene.parse());
  const [kinds, setKinds] = useState<ReadonlyMap<string, CameraKind> | null>(null);
  useEffect(() => {
    let isLatest = true;
    Promise.all(paths.map((path) => kindOf(scene, path)))
      .then((next) => {
        if (isLatest)
          setKinds(new Map(paths.flatMap((path, index) => (next[index] ? [[path, next[index]]] : []))));
      })
      .catch((error: unknown) =>
        logger.error(`expected the cameras of the scene to read, got ${String(error)}`)
      );
    return () => {
      isLatest = false;
    };
  }, [scene, paths, parse]);
  return kinds;
}

/** Null for a camera a new text frees before or during its read. */
async function kindOf(scene: Scene, path: string): Promise<CameraKind | null> {
  const camera = nodeAtLivePath(scene, path);
  if (!camera) return null;
  try {
    const is3D = (await camera.call('is_class', 'Camera3D')) === true;
    return { node: camera, dimension: is3D ? '3D' : '2D' };
  } catch (error) {
    // A new text frees the camera during the read, and the rows read again over the new cameras.
    if (!camera.isInsideTree()) return null;
    throw error;
  }
}
