/**
 * Reports the camera and the target each render of a scene uses, and the end of each render. A
 * sub-viewport's pass camera never enters the R3F store, so only the render sees it, and
 * `scene.onBeforeRender` runs before the render list, so content moves that frame. A poser writes
 * before every observer, so an observer reads the transforms it wrote. The exposure runs after
 * every observer, so it scales each light energy an observer wrote for the render. A cull runs
 * last, so it reads the content and the shadow fit that render places.
 */

import * as THREE from 'three';
import { truncate } from '@textscene/utils/truncate';

/** `target` is the render target the render draws into, null for the canvas. */
type SceneCameraObserver = (
  camera: THREE.Camera,
  target: THREE.WebGLRenderTarget | null,
  renderer: THREE.WebGLRenderer
) => void;

/**
 * Typed as `Object3D`'s hook, where the field lives. The arguments pass through
 * untouched, so their shape never matters here.
 */
type BeforeRender = THREE.Object3D['onBeforeRender'];
type AfterRender = THREE.Object3D['onAfterRender'];

/** Writes the transforms a render draws, and takes them back once the render has drawn. */
export interface ScenePoser {
  /** Runs with the world matrices of the scene current. */
  write(): void;
  restore(): void;
}

interface SceneHook {
  /** Write before every observer, and restore before every finisher, the last written first. */
  posers: Set<ScenePoser>;
  /** Written only by `withScenePose`: true while its draw holds the pose over the renders inside it. */
  isPoseHeld: boolean;
  observers: Set<SceneCameraObserver>;
  /** Run after every observer. */
  exposers: Set<SceneCameraObserver>;
  /** Run after every exposer. */
  cullers: Set<SceneCameraObserver>;
  /** Run once the render has drawn the scene. */
  finishers: Set<() => void>;
  /** Whatever `onBeforeRender` was before we chained onto it. */
  previous: BeforeRender;
  /** Whatever `onAfterRender` was before we chained onto it. */
  previousAfter: AfterRender;
}

// eslint-disable-next-line no-restricted-syntax -- the last observer's release deletes the scene's hook
const hooks = new WeakMap<THREE.Scene, SceneHook>();

/** Scratch for one measurement, overwritten by each: the render hooks never interleave. */
const objectOrigin = new THREE.Vector3();
const cameraOrigin = new THREE.Vector3();

/** The distance from `camera` to `object`'s origin, off the world matrices a render has just updated. */
export function cameraDistance(object: THREE.Object3D, camera: THREE.Camera): number {
  objectOrigin.setFromMatrixPosition(object.matrixWorld);
  return cameraOrigin.setFromMatrixPosition(camera.matrixWorld).distanceTo(objectOrigin);
}

/**
 * Call `observer` with the camera and target each render of `scene` uses, until the
 * returned disposer runs. Removing the last observer restores the scene's
 * original `onBeforeRender` so nothing is left installed on a shared object.
 * @notPerFrame an observer registers when its node mounts
 */
export function observeSceneCamera(scene: THREE.Scene, observer: SceneCameraObserver): () => void {
  return observeIn(scene, observer, (hook) => hook.observers);
}

/**
 * Pose each render of `scene` with `poser`, such as the bones of a Skeleton2D, until the returned
 * disposer runs.
 */
export function observeScenePose(scene: THREE.Scene, poser: ScenePoser): () => void {
  return observeIn(scene, poser, (hook) => hook.posers);
}

/**
 * Holds the pose of `scene` over `draw` on `arg`, which fires no hook of the scene. True when it held one.
 * @perFrame
 */
export function withScenePose<A>(scene: THREE.Object3D, draw: (arg: A) => void, arg?: A): boolean {
  const hook = hooks.get(scene as THREE.Scene);
  if (!hook || hook.isPoseHeld || hook.posers.size === 0) {
    draw(arg as A);
    return false;
  }
  hook.isPoseHeld = true;
  try {
    hook.posers.forEach(writePose);
    draw(arg as A);
  } finally {
    restorePosers(hook.posers);
    hook.isPoseHeld = false;
  }
  return true;
}

const writePose = (poser: ScenePoser) => poser.write();

/** Written only by `restorePosers`, from 0 up to `restoreCount`: a restore never nests. */
const restoreOrder: ScenePoser[] = [];
let restoreCount = 0;
const queueRestore = (poser: ScenePoser) => {
  restoreOrder[restoreCount++] = poser;
};

/**
 * Last written, first restored: where two posers write one object, the later one holds what the
 * earlier one wrote, and a restore in the write order would leave that on the object.
 * @perFrame
 */
function restorePosers(posers: ReadonlySet<ScenePoser>): void {
  restoreCount = 0;
  posers.forEach(queueRestore);
  for (let i = restoreCount - 1; i >= 0; i--) restoreOrder[i]!.restore();
  truncate(restoreOrder, restoreCount);
}

interface RenderArgs {
  camera: THREE.Camera;
  target: THREE.WebGLRenderTarget | null;
  renderer: THREE.WebGLRenderer;
}

/** Written only by `chainedOnBeforeRender`: an observer may render another scene, so one entry a depth. */
const renderArgs: RenderArgs[] = [];
let renderDepth = 0;

/** Calls `observer` with the camera, target and renderer of the render `this` holds. */
function callObserver(this: RenderArgs, observer: SceneCameraObserver): void {
  observer(this.camera, this.target, this.renderer);
}

const callFinisher = (finisher: () => void) => finisher();

/**
 * {@link observeSceneCamera}, for the exposure, which runs after every observer and before the cull.
 * @notPerFrame an observer registers when its node mounts
 */
export function observeSceneExposure(scene: THREE.Scene, exposer: SceneCameraObserver): () => void {
  return observeIn(scene, exposer, (hook) => hook.exposers);
}

/**
 * {@link observeSceneCamera}, for an observer that runs after every other one.
 * @notPerFrame an observer registers when its node mounts
 */
export function observeSceneCull(scene: THREE.Scene, culler: SceneCameraObserver): () => void {
  return observeIn(scene, culler, (hook) => hook.cullers);
}

/**
 * Call `finisher` once each render of `scene` has drawn it, until the returned disposer runs.
 * @notPerFrame an observer registers when its node mounts
 */
export function observeSceneRenderEnd(scene: THREE.Scene, finisher: () => void): () => void {
  return observeIn(scene, finisher, (hook) => hook.finishers);
}

function observeIn<Observer>(
  scene: THREE.Scene,
  observer: Observer,
  listOf: (hook: SceneHook) => Set<Observer>
): () => void {
  const hook = hooks.get(scene) ?? installHook(scene);
  listOf(hook).add(observer);
  return () => {
    const current = hooks.get(scene);
    if (!current) return;
    listOf(current).delete(observer);
    const lists = [current.posers, current.observers, current.exposers, current.cullers, current.finishers];
    if (lists.some((list) => list.size > 0)) return;
    scene.onBeforeRender = current.previous;
    scene.onAfterRender = current.previousAfter;
    hooks.delete(scene);
  };
}

/** @notPerFrame a scene's hook installs when its first observer registers */
function installHook(scene: THREE.Scene): SceneHook {
  const hook: SceneHook = {
    posers: new Set(),
    isPoseHeld: false,
    observers: new Set(),
    exposers: new Set(),
    cullers: new Set(),
    finishers: new Set(),
    previous: scene.onBeforeRender,
    previousAfter: scene.onAfterRender,
  };
  hooks.set(scene, hook);
  const chained: BeforeRender = function chainedOnBeforeRender(this: THREE.Object3D, ...args) {
    hook.previous.apply(this, args);
    // `WebGLRenderer.render` passes the target where `Object3D`'s signature names a geometry.
    const render = (renderArgs[renderDepth++] ??= { camera: args[2], target: null, renderer: args[0] });
    render.camera = args[2];
    render.renderer = args[0];
    render.target = (args[3] as unknown as THREE.WebGLRenderTarget | null) ?? null;
    try {
      if (!hook.isPoseHeld) hook.posers.forEach(writePose);
      hook.observers.forEach(callObserver, render);
      hook.exposers.forEach(callObserver, render);
      hook.cullers.forEach(callObserver, render);
    } finally {
      renderDepth--;
    }
  };
  const chainedAfter: AfterRender = function chainedOnAfterRender(this: THREE.Object3D, ...args) {
    hook.previousAfter.apply(this, args);
    if (!hook.isPoseHeld) restorePosers(hook.posers);
    hook.finishers.forEach(callFinisher);
  };
  // Chained, not replaced: several ParallaxBackgrounds and the shadow fitter share one scene.
  scene.onBeforeRender = chained;
  scene.onAfterRender = chainedAfter;
  return hook;
}
