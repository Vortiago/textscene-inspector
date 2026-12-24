import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { drawSortDepth, measurePosedInstances } from '../drawDepth.js';
import { fillTransparentKeys, type TransparentDraw } from '../transparentOrder.js';
import { RepeatedDraws } from './repeatedDraw.js';
import { mergeRepeats, type RepeatableDraw } from './repeatRuns.js';
import { repeatMaterialOf } from './repeatSources.js';
import { fillSurfaceRepeat, RepeatView, SurfaceRepeat } from './surfaceRepeat.js';

/** three's list as its JavaScript has it: `push` takes the camera (r187 `WebGLRenderLists.js:122`). */
interface RenderList {
  readonly opaque: ListedDraw[];
  readonly transparent: ListedDraw[];
  readonly transmissive: ListedDraw[];
  push(
    object: THREE.Object3D,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    groupOrder: number,
    z: number,
    group: THREE.GeometryGroup | null,
    camera: THREE.Camera
  ): void;
  // Two orders, not the three the types declare (r187 `WebGLRenderLists.js:166`).
  sort(opaqueSort?: unknown, transparentSort?: unknown): void;
}

type ListedDraw = RepeatableDraw & TransparentDraw;

/** A list's own state: the scene its items were pushed for, and its repeated draws. */
interface ListRepeats {
  readonly view: RepeatView;
  /** Written by `push` and cleared by `sort`. */
  camera: THREE.Camera | null;
  readonly repeated: RepeatedDraws;
}

/** Written only by `installListRepeats`. An entry goes with its renderer. */
const installed = new WeakSet<THREE.WebGLRenderer>();

/** Each draw's repeat fields, kept with the item three reuses from render to render. */
const repeatOf = perObject((_draw: RepeatableDraw) => new SurfaceRepeat());

/**
 * Godot repeats in its colour and alpha lists (render_forward_clustered.cpp:1887-1889).
 * @canonical Repeat equal draws of a renderer's render lists
 */
export function installListRepeats(renderer: THREE.WebGLRenderer): void {
  if (installed.has(renderer)) return;
  installed.add(renderer);
  repeatLists(renderer);
  // A restore makes new lists after three's own listener ran. A headless renderer has no canvas.
  renderer.domElement?.addEventListener('webglcontextrestored', () => repeatLists(renderer));
}

/** @notPerFrame once per set of lists three makes */
function repeatLists(renderer: THREE.WebGLRenderer): void {
  const lists = renderer.renderLists;
  const get = lists.get.bind(lists);
  const patched = new WeakSet<RenderList>();
  lists.get = (scene, depth) => {
    const list = get(scene, depth) as unknown as RenderList;
    if (!patched.has(list)) {
      patched.add(list);
      repeatList(renderer, list);
    }
    listRepeatsOf(list).view.scene = scene;
    return list as never;
  };
}

const listRepeatsOf = perObject((_list: RenderList): ListRepeats => ({
  view: new RepeatView(),
  camera: null,
  repeated: new RepeatedDraws(),
}));

/**
 * Notes each item's camera at the push, fills the alpha keys and repeats before the sort, merges after.
 * @notPerFrame it patches a list once
 */
function repeatList(renderer: THREE.WebGLRenderer, list: RenderList): void {
  const state = listRepeatsOf(list);
  const push = list.push.bind(list);
  list.push = (object, geometry, material, groupOrder, z, group, camera) => {
    state.camera = camera;
    push(object, geometry, material, groupOrder, z, group, camera);
  };
  const sort = list.sort.bind(list);
  list.sort = (opaqueSort, transparentSort) => {
    const { view, camera } = state;
    leaveUnrepeated(list.transmissive);
    if (camera) {
      view.width = renderer.domElement?.width ?? 0;
      view.lookThrough(camera);
      measurePosedInstances(list);
      // three sorts both with the one transparent order (r187 `WebGLRenderLists.js:169-170`).
      fillTransparentKeys(list.transparent, view);
      fillTransparentKeys(list.transmissive, view);
    }
    if (camera && drawsOwnMaterials(view.scene)) {
      fillRepeats(list.opaque, view, measuredDepth);
      fillRepeats(list.transparent, view, keyedDepth);
    } else {
      leaveUnrepeated(list.opaque);
      leaveUnrepeated(list.transparent);
    }
    // A list that nothing pushed to since its last sort has no keys, so three's own order sorts it.
    sort(opaqueSort, camera ? transparentSort : undefined);
    state.repeated.reset();
    mergeRepeats(list.opaque, state.repeated);
    mergeRepeats(list.transparent, state.repeated);
    // The next render pushes its own, and a nested list may never sort again.
    state.camera = null;
  };
}

/**
 * An override material reads the drawn object's matrix alone, so a member would draw at the first's place.
 * @perFrame
 */
function drawsOwnMaterials(scene: THREE.Scene | null): scene is THREE.Scene {
  return scene !== null && !scene.overrideMaterial;
}

/**
 * Clears the repeat fields a reused item kept from an earlier render.
 * @perFrame
 */
function leaveUnrepeated(draws: readonly RepeatableDraw[]): void {
  for (let index = 0; index < draws.length; index++) draws[index]!.repeat = null;
}

/** @perFrame */
function fillRepeats(
  draws: readonly ListedDraw[],
  view: RepeatView,
  depthOf: (draw: ListedDraw, geometry: THREE.BufferGeometry, view: RepeatView) => number
): void {
  for (let index = 0; index < draws.length; index++) {
    const draw = draws[index]!;
    const rule = repeatMaterialOf(draw.material);
    if (!rule || !draw.geometry) {
      draw.repeat = null;
      continue;
    }
    draw.repeat = repeatOf(draw);
    fillSurfaceRepeat(draw.repeat, rule, draw, draw.geometry, view, depthOf(draw, draw.geometry, view));
  }
}

/** @perFrame */
function measuredDepth(draw: ListedDraw, geometry: THREE.BufferGeometry, view: RepeatView): number {
  return drawSortDepth(draw.object, geometry, view);
}

/**
 * The depth `fillTransparentKeys` measured for the render.
 * @perFrame
 */
function keyedDepth(draw: ListedDraw): number {
  return draw.transparentKey!.depth;
}
