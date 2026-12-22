import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { drawsAddedPasses } from './directionalPasses.js';
import { setNodeObject } from '../../pipeline/nodeObject.js';
import type { TranspiledSpatial } from '../transpileSpatial.js';

type AfterRender = THREE.Object3D['onAfterRender'];

/** Written only by `followWithAddedPasses`. Keyed weakly, so a disposed shader's material drops out. */
// eslint-disable-next-line no-restricted-syntax -- a registry the transpile writes, not a value built from the key
const spatialOfMaterial = new WeakMap<THREE.Material, TranspiledSpatial>();

/** The hooks `installAddedPassHook` made, so a prop that replaces one is wrapped again. */
const installed = new WeakSet<AfterRender>();

/** Written only by `followWithAddedPasses`: the hook that draws. An app's wrap can call an older one too. */
const drawingHookOf = perObject((_object: THREE.Object3D) => ({ hook: null as AfterRender | null }));

/**
 * Draws the added pass after each colour draw of `spatial` (rasterizer_scene_gles3.cpp:3183).
 * @perFrame
 */
export function followWithAddedPasses(object: THREE.Object3D, spatial: TranspiledSpatial): void {
  if (!spatial.addedPassMaterial) return;
  spatialOfMaterial.set(spatial.material, spatial);
  if (!installed.has(object.onAfterRender)) installAddedPassHook(object);
  drawingHookOf(object).hook = object.onAfterRender;
}

/**
 * Wraps the object's after-render hook with the added pass.
 * @notPerFrame an object installs its hook once
 */
function installAddedPassHook(object: THREE.Object3D): void {
  const own = object.onAfterRender;
  /** @perFrame */
  const after: AfterRender = function (
    this: THREE.Object3D,
    renderer,
    scene,
    camera,
    geometry,
    material,
    group
  ) {
    if (drawingHookOf(object).hook === after)
      drawAddedPass(object, renderer, scene, camera, geometry, material, group);
    // Last, as it ends the LOD and the skip that the added pass draws with.
    own.call(this, renderer, scene, camera, geometry, material, group);
  };
  installed.add(after);
  object.onAfterRender = after;
}

/** @perFrame */
function drawAddedPass(
  object: THREE.Object3D,
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  group: Parameters<AfterRender>[5]
): void {
  const drawn = spatialOfMaterial.get(material);
  const added = drawn?.addedPassMaterial;
  if (!added || !drawsAddedPasses(drawn.specialisations)) return;
  setNodeObject(renderer, object, added);
  added.onBeforeRender(renderer, scene, camera, geometry, object, group);
  renderer.renderBufferDirect(
    camera,
    scene,
    geometry,
    added,
    object,
    group as unknown as THREE.GeometryGroup
  );
}
