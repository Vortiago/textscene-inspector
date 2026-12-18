import * as THREE from 'three';
import {
  HzBuffer,
  type OcclusionTimeout,
  type OcclusionView,
} from '../../godot/rendering/occlusion/hzBuffer';
import { castOcclusionBuffer, occlusionBufferSize } from '../../godot/rendering/occlusion/raycastBuffer';
import { isOrthogonalProjection, projectionZNear } from '../../godot/rendering/cameraProjection';
import { renderUnderWay } from '../viewportRender/worldRender';
import { sceneOccluders } from './sceneOccluders';

/** What the occlusion cull reads and writes of a geometry instance. */
export interface OccludedInstance extends OcclusionTimeout {
  /** `ignore_occlusion_culling` */
  readonly ignoresOcclusionCulling: boolean;
  /** Written by the cull before each render; the colour pass draws no occluded instance. */
  isOccluded: boolean;
  readonly isPlaced: boolean;
  readonly isIndexed: boolean;
  worldBox(target: THREE.Box3): void;
}

/** A viewport's depth buffer, and the frames it has cast, which the jitter and the timeouts count. */
interface ViewBuffer {
  readonly buffer: HzBuffer;
  frame: number;
  /** The viewport size and ray budget the buffer was sized for (renderer_viewport.cpp:303). */
  sizedFor: [width: number, height: number, raysPerThread: number];
}

/** Written only by `castViewBuffer`. One buffer per camera, as Godot keeps one per viewport. */
// eslint-disable-next-line no-restricted-syntax -- a camera drops its buffer when it is collected
const viewBuffers = new WeakMap<THREE.Camera, ViewBuffer>();

/** Scratch of one cull: three renders one view at a time. */
const view = {
  position: new THREE.Vector3(),
  inverseTransform: new Float64Array(16) as ArrayLike<number>,
  projection: new Float64Array(16) as ArrayLike<number>,
  near: 0,
  isOrthogonal: false as boolean,
} satisfies OcclusionView;
const box = new THREE.Box3();
const bounds = new Float64Array(6);
let castBuffer: HzBuffer | null = null;

/**
 * Writes `isOccluded` of each instance for the render of `scene` through `camera` under way.
 * @perFrame
 */
export function occludeInstances(
  scene: THREE.Scene,
  instances: Map<OccludedInstance, unknown>,
  camera: THREE.Camera,
  target: THREE.WebGLRenderTarget | null,
  renderer: THREE.WebGLRenderer
): void {
  castBuffer = castViewBuffer(scene, camera, target, renderer);
  if (castBuffer) {
    view.position.setFromMatrixPosition(camera.matrixWorld);
    view.inverseTransform = camera.matrixWorldInverse.elements;
    view.projection = camera.projectionMatrix.elements;
    view.near = projectionZNear(view.projection);
    view.isOrthogonal = isOrthogonalProjection(view.projection);
  }
  instances.forEach(occludeInstance);
}

/** @perFrame */
function occludeInstance(_state: unknown, instance: OccludedInstance): void {
  instance.isOccluded = false;
  if (!castBuffer || instance.ignoresOcclusionCulling || !instance.isPlaced || !instance.isIndexed) return;
  instance.worldBox(box);
  box.min.toArray(bounds, 0);
  box.max.toArray(bounds, 3);
  instance.isOccluded = castBuffer.isOccludedAfterTimeout(bounds, view, instance);
}

/**
 * Null for a viewport without occlusion culling, a probe capture, or a scene with no occluder.
 * @perFrame
 */
function castViewBuffer(
  scene: THREE.Scene,
  camera: THREE.Camera,
  target: THREE.WebGLRenderTarget | null,
  renderer: THREE.WebGLRenderer
): HzBuffer | null {
  const settings = renderUnderWay()?.viewport.occlusionCulling;
  const occluders = sceneOccluders(scene);
  if (!settings?.isEnabled || !occluders) return null;
  const viewBuffer = viewBuffers.get(camera) ?? newViewBuffer(camera);
  const { buffer } = viewBuffer;
  resizeViewBuffer(
    viewBuffer,
    target?.width ?? renderer.domElement.width,
    target?.height ?? renderer.domElement.height,
    settings.raysPerThread
  );
  buffer.isJittered = settings.isJittered;
  occluders.update();
  castOcclusionBuffer(
    buffer,
    occluders,
    camera.matrixWorld.elements,
    camera.projectionMatrix.elements,
    ++viewBuffer.frame
  );
  return buffer;
}

/**
 * Godot's worker threads are the device's cores (os.h:335).
 * @perFrame
 */
function resizeViewBuffer(
  viewBuffer: ViewBuffer,
  width: number,
  height: number,
  raysPerThread: number
): void {
  const { sizedFor } = viewBuffer;
  if (sizedFor[0] === width && sizedFor[1] === height && sizedFor[2] === raysPerThread) return;
  sizedFor[0] = width;
  sizedFor[1] = height;
  sizedFor[2] = raysPerThread;
  const threads = globalThis.navigator?.hardwareConcurrency || 1;
  const size = occlusionBufferSize(width, height, raysPerThread, threads);
  viewBuffer.buffer.resize(size[0], size[1]);
}

/** @notPerFrame a camera builds its buffer once */
function newViewBuffer(camera: THREE.Camera): ViewBuffer {
  const viewBuffer: ViewBuffer = { buffer: new HzBuffer(), frame: 0, sizedFor: [0, 0, 0] };
  viewBuffers.set(camera, viewBuffer);
  return viewBuffer;
}
