import { useCallback, useMemo, useRef, useSyncExternalStore } from 'react';
import type { Scene } from '../scene/openScene.js';
import type { CameraState } from '../scene/viewportCameras.js';
import { useOptionalHierarchy } from './contexts/HierarchyContext.js';
import { ROOT_VIEWPORT_PATH } from './contexts/EnclosingViewportContext.js';
// The scene reads its cameras off the Live scene tree that this binds.
import './sceneLiveTree.js';

type CurrentCamera = (scene: Scene, viewport: string | null) => string | null;

/** A load can enter a node and a call can move a camera, so a reader of the tree hears both. */
function subscribeToSceneTree(scene: Scene | undefined, listener: () => void): () => void {
  if (!scene) return () => {};
  const stopViews = scene.subscribe(listener);
  const stopTree = scene.observe(null, listener);
  return () => {
    stopViews();
    stopTree();
  };
}

/** The In-game view's root viewport is the scene's root window. */
function sceneViewportOf(viewportPath: string | null): string | null {
  return viewportPath === ROOT_VIEWPORT_PATH ? null : viewportPath;
}

/** A `useSyncExternalStore` subscription to `subscribeToSceneTree`, stable while the scene is. */
export function useSceneTreeSubscription(scene: Scene | undefined): (listener: () => void) => () => void {
  return useCallback((listener: () => void) => subscribeToSceneTree(scene, listener), [scene]);
}

/** `read` of the scene, kept until its tree changes. A stable `read`, as its identity keys the answer. */
export function useTreeSnapshot<S extends Scene | undefined, T>(scene: S, read: (scene: S) => T): T {
  const observeTree = useSceneTreeSubscription(scene);
  const kept = useRef<{ scene: S; read: (scene: S) => T; value: T } | null>(null);
  const subscribe = useCallback(
    (onChange: () => void) => {
      // The tree may change between the render and the subscription, which React reads again after.
      kept.current = null;
      return observeTree(() => {
        kept.current = null;
        onChange();
      });
    },
    [observeTree]
  );
  return useSyncExternalStore(subscribe, () => {
    const hit = kept.current;
    if (hit && hit.scene === scene && hit.read === read) return hit.value;
    const value = read(scene);
    kept.current = { scene, read, value };
    return value;
  });
}

function useCameraSubscription(): {
  scene: Scene | undefined;
  subscribe: (listener: () => void) => () => void;
} {
  const scene = useOptionalHierarchy()?.scene;
  return { scene, subscribe: useSceneTreeSubscription(scene) };
}

function useCurrentCamera(read: CurrentCamera, viewportPath: string | null): string | null {
  const { scene, subscribe } = useCameraSubscription();
  return useSyncExternalStore(subscribe, () => (scene ? read(scene, sceneViewportOf(viewportPath)) : null));
}

/** No node name is empty, so no path holds two slashes in a row and several paths join on them. */
const SNAPSHOT_SEPARATOR = '//';
const NO_CAMERA = '';

/** The current Camera3D of each viewport at `viewportPaths`, null for none, in their order. */
export function useCurrentCameras3D(viewportPaths: readonly string[]): readonly (string | null)[] {
  const { scene, subscribe } = useCameraSubscription();
  const snapshot = useSyncExternalStore(subscribe, () =>
    viewportPaths
      .map((path) => (scene ? scene.currentCamera3D(sceneViewportOf(path)) : null) ?? NO_CAMERA)
      .join(SNAPSHOT_SEPARATOR)
  );
  return useMemo(
    () =>
      viewportPaths.length === 0
        ? []
        : snapshot.split(SNAPSHOT_SEPARATOR).map((path) => (path === NO_CAMERA ? null : path)),
    [snapshot, viewportPaths.length]
  );
}

const camerasText = (scene: Scene): string => JSON.stringify([...scene.cameras().values()]);

/** Each camera of the scene by live path: its viewport, whether it is current, and whether it can be. */
export function useSceneCameras(scene: Scene): ReadonlyMap<string, CameraState> {
  // A string snapshot, since the scene builds a new map on each read.
  const snapshot = useTreeSnapshot(scene, camerasText);
  return useMemo(
    () => new Map((JSON.parse(snapshot) as CameraState[]).map((camera) => [camera.path, camera])),
    [snapshot]
  );
}

/**
 * The path of the Camera3D the viewport at `viewportPath` draws through, null for none or with no scene.
 *
 * @canonical The camera a viewport renders through
 */
export function useCurrentCamera3D(viewportPath: string | null): string | null {
  return useCurrentCamera((scene, viewport) => scene.currentCamera3D(viewport), viewportPath);
}

/** The path of the viewport's current Camera2D, null for none or with no scene. */
export function useCurrentCamera2D(viewportPath: string | null): string | null {
  return useCurrentCamera((scene, viewport) => scene.currentCamera2D(viewport), viewportPath);
}
