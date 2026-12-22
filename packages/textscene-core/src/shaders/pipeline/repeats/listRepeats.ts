import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { RepeatedDraws } from './repeatedDraw.js';
import { mergeRepeats, type RepeatableDraw } from './repeatRuns.js';
import { repeatMaterialOf } from './repeatSources.js';
import { fillSurfaceRepeat, RepeatView, SurfaceRepeat } from './surfaceRepeat.js';

/** three's list as its JavaScript has it: `push` takes the camera (r187 `WebGLRenderLists.js:122`). */
interface RenderList {
  readonly opaque: RepeatableDraw[];
  readonly transparent: RepeatableDraw[];
  readonly transmissive: RepeatableDraw[];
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
 * Notes each item's camera as three pushes it, fills the repeat fields before three sorts, and merges after.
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
    if (camera && drawsOwnMaterials(view.scene)) {
      view.width = renderer.domElement?.width ?? 0;
      view.lookThrough(camera);
      fillRepeats(list.opaque, view);
      fillRepeats(list.transparent, view);
    } else {
      leaveUnrepeated(list.opaque);
      leaveUnrepeated(list.transparent);
    }
    sort(opaqueSort, transparentSort);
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
function fillRepeats(draws: readonly RepeatableDraw[], view: RepeatView): void {
  for (let index = 0; index < draws.length; index++) {
    const draw = draws[index]!;
    const rule = repeatMaterialOf(draw.material);
    if (!rule || !draw.geometry) {
      draw.repeat = null;
      continue;
    }
    draw.repeat = repeatOf(draw);
    fillSurfaceRepeat(draw.repeat, rule, draw, draw.geometry, view);
  }
}
