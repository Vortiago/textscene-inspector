import * as THREE from 'three';
import {
  HzBuffer,
  type OcclusionTimeout,
  type OcclusionView,
} from '../../godot/rendering/occlusion/hzBuffer';
import { castOcclusionBuffer, occlusionBufferSize } from '../../godot/rendering/occlusion/raycastBuffer';
import { isOrthogonalProjection, projectionZNear } from '../../godot/rendering/cameraProjection';
import type { InstanceBounds } from '../sceneCull/instanceBounds';
import { renderUnderWay } from '../viewportRender/worldRender';
import { sceneOccluders, type SceneOccluders } from './sceneOccluders';
import type { OcclusionCullingSettings } from '../../parser/projectSettingsParser';
import { withFrameStep } from '../frameProfile/frameProfile';
import { cameraFrustum } from '../../shaders/pipeline/cameraFrustum';

/** What the occlusion cull reads and writes of a geometry instance. */
export interface OccludedInstance extends OcclusionTimeout {
  readonly bounds?: InstanceBounds;
  /** `ignore_occlusion_culling` */
  readonly ignoresOcclusionCulling: boolean;
  /** Written by the cull before each render; the colour pass draws no occluded instance. */
  isOccluded: boolean;
  /** The visibility cull's result for the render, which runs first. */
  readonly isVisible: boolean;
  readonly isPlaced: boolean;
  readonly isIndexed: boolean;
  worldBox(target: THREE.Box3): void;
}

/** A viewport's depth buffer. */
interface ViewBuffer {
  readonly buffer: HzBuffer;
  /** The viewport size and ray budget the buffer was sized for (renderer_viewport.cpp:303). */
  sizedFor: [width: number, height: number, raysPerThread: number];
}

/** Written only by `castViewBuffer`. One buffer per camera, as Godot keeps one per viewport. */
// eslint-disable-next-line no-restricted-syntax -- a camera drops its buffer when it is collected
const viewBuffers = new WeakMap<THREE.Camera, ViewBuffer>();

/** Written only by `castViewBuffer`. One count for all cameras, as each instance holds one timeout. */
let castFrame = 0;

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
const frustum = new THREE.Frustum();
let castBuffer: HzBuffer | null = null;

/** Scratch of one cull's arguments, so the profile step takes no closure. Cleared after each cull. */
const cull = {
  occluders: null as SceneOccluders | null,
  settings: null as OcclusionCullingSettings | null,
  instances: null as Map<OccludedInstance, unknown> | null,
  camera: null as THREE.Camera | null,
  target: null as THREE.WebGLRenderTarget | null,
  renderer: null as THREE.WebGLRenderer | null,
};

/**
 * A viewport without occlusion culling, a probe capture, or a scene with no occluder occludes nothing.
 * @perFrame
 */
export function occludeInstances(
  scene: THREE.Scene,
  instances: Map<OccludedInstance, unknown>,
  camera: THREE.Camera,
  target: THREE.WebGLRenderTarget | null,
  renderer: THREE.WebGLRenderer
): void {
  const settings = renderUnderWay()?.viewport.occlusionCulling;
  const occluders = sceneOccluders(scene);
  if (!settings?.isEnabled || !occluders) {
    castBuffer = null;
    instances.forEach(occludeInstance);
    return;
  }
  cull.occluders = occluders;
  cull.settings = settings;
  cull.instances = instances;
  cull.camera = camera;
  cull.target = target;
  cull.renderer = renderer;
  withFrameStep(renderer, 'Occlusion culling', runCull, cull);
  cull.occluders = cull.settings = cull.instances = cull.camera = cull.target = cull.renderer = null;
}

/** @perFrame */
function runCull(args: typeof cull): void {
  const camera = args.camera!;
  castBuffer = castViewBuffer(args.occluders!, args.settings!, camera, args.target, args.renderer!);
  view.position.setFromMatrixPosition(camera.matrixWorld);
  view.inverseTransform = camera.matrixWorldInverse.elements;
  view.projection = camera.projectionMatrix.elements;
  view.near = projectionZNear(view.projection);
  view.isOrthogonal = isOrthogonalProjection(view.projection);
  cameraFrustum(camera, frustum);
  args.instances!.forEach(occludeInstance);
}

/** @perFrame */
function occludeInstance(_state: unknown, instance: OccludedInstance): void {
  instance.isOccluded = false;
  if (!castBuffer || !instance.isVisible || instance.ignoresOcclusionCulling) return;
  // A box outside the frustum keeps its occlusion timeout (renderer_scene_cull.cpp:2853).
  if (instance.bounds?.isInView === false || !instance.isPlaced || !instance.isIndexed) return;
  if (instance.bounds?.isInView) box.copy(instance.bounds.world);
  else {
    instance.worldBox(box);
    if (!frustum.intersectsBox(box)) return;
  }
  box.min.toArray(bounds, 0);
  box.max.toArray(bounds, 3);
  instance.isOccluded = castBuffer.isOccludedAfterTimeout(bounds, view, instance);
}

/** @perFrame */
function castViewBuffer(
  occluders: SceneOccluders,
  settings: OcclusionCullingSettings,
  camera: THREE.Camera,
  target: THREE.WebGLRenderTarget | null,
  renderer: THREE.WebGLRenderer
): HzBuffer {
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
    ++castFrame
  );
  return buffer;
}

/** @perFrame */
function resizeViewBuffer(
  viewBuffer: ViewBuffer,
  width: number,
  height: number,
  raysPerThread: number
): void {
  const { sizedFor } = viewBuffer;
  if (sizedFor[0] === width && sizedFor[1] === height && sizedFor[2] === raysPerThread) return;
  sizeViewBuffer(viewBuffer, width, height, raysPerThread);
}

/**
 * Godot's worker threads are the device's cores (os.h:335).
 * @notPerFrame it runs only when the viewport size or the ray budget changes
 */
function sizeViewBuffer(viewBuffer: ViewBuffer, width: number, height: number, raysPerThread: number): void {
  const { sizedFor } = viewBuffer;
  sizedFor[0] = width;
  sizedFor[1] = height;
  sizedFor[2] = raysPerThread;
  const threads = globalThis.navigator?.hardwareConcurrency || 1;
  const size = occlusionBufferSize(width, height, raysPerThread, threads);
  viewBuffer.buffer.resize(size[0], size[1]);
}

/** @notPerFrame a camera builds its buffer once */
function newViewBuffer(camera: THREE.Camera): ViewBuffer {
  const viewBuffer: ViewBuffer = { buffer: new HzBuffer(), sizedFor: [0, 0, 0] };
  viewBuffers.set(camera, viewBuffer);
  return viewBuffer;
}
