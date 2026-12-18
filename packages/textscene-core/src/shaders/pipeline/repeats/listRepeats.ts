import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { RepeatedDraws } from './repeatedDraw.js';
import { mergeRepeats, type RepeatableDraw } from './repeatRuns.js';
import { fillSurfaceRepeat, SurfaceRepeat, type RepeatView } from './surfaceRepeat.js';
import { repeatMaterialOf } from './repeatSources.js';

/** three's list as its JavaScript has it: `push` takes the camera (r187 `WebGLRenderLists.js:122`). */
interface RenderList {
  readonly opaque: RepeatableDraw[];
  readonly transparent: RepeatableDraw[];
  push(
    object: THREE.Object3D,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    groupOrder: number,
    z: number,
    group: THREE.GeometryGroup | null,
    camera: THREE.Camera
  ): void;
  sort(opaqueSort?: unknown, transparentSort?: unknown): void;
}

/** A list's own state: the scene and camera its items were pushed for, and its repeated draws. */
interface ListRepeats {
  readonly view: RepeatView;
  readonly repeated: RepeatedDraws;
}

const installed = new WeakSet<THREE.WebGLRenderer>();

/** Each draw's repeat fields, kept with the item three reuses from render to render. */
const repeatOf = perObject((_draw: RepeatableDraw) => new SurfaceRepeat());

/** Godot repeats in its colour and alpha lists (render_forward_clustered.cpp:1887-1889). */
export function installListRepeats(renderer: THREE.WebGLRenderer): void {
  if (installed.has(renderer)) return;
  installed.add(renderer);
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
  view: {
    scene: null as unknown as THREE.Scene,
    camera: null as unknown as THREE.Camera,
    pass: 'colour',
    width: 0,
  },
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
    state.view.camera = camera;
    push(object, geometry, material, groupOrder, z, group, camera);
  };
  const sort = list.sort.bind(list);
  list.sort = (opaqueSort, transparentSort) => {
    state.view.width = renderer.domElement.width;
    fillRepeats(list.opaque, state.view);
    fillRepeats(list.transparent, state.view);
    sort(opaqueSort, transparentSort);
    state.repeated.reset();
    mergeRepeats(list.opaque, state.repeated);
    mergeRepeats(list.transparent, state.repeated);
  };
}

/** @perFrame */
function fillRepeats(draws: readonly RepeatableDraw[], view: RepeatView): void {
  if (draws.length === 0 || !view.camera || !view.scene) return;
  for (let index = 0; index < draws.length; index++) {
    const draw = draws[index]!;
    // Most draws of a scene never repeat: they take no repeat fields.
    draw.repeat =
      draw.geometry &&
      repeatMaterialOf(draw.material) &&
      fillSurfaceRepeat(repeatOf(draw), draw, draw.geometry, view)
        ? repeatOf(draw)
        : null;
  }
}
