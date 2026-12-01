import type * as THREE from 'three';
import { drawsAddedPasses } from '../../shaders/spatial/compatibility/directionalPasses.js';
import { setNodeObject } from '../../shaders/pipeline/nodeObject.js';
import type { TranspiledSpatial } from '../../shaders/spatial/transpileSpatial.js';

type AfterRender = THREE.Object3D['onAfterRender'];

/** The hooks `followWithAddedPasses` installs, so a second call on one object installs none. */
const installed = new WeakSet<AfterRender>();

/** Draws the added pass after each colour draw of `spatial` (rasterizer_scene_gles3.cpp:3183). */
export function followWithAddedPasses(object: THREE.Object3D, spatial: TranspiledSpatial): void {
  const added = spatial.addedPassMaterial;
  if (!added || installed.has(object.onAfterRender)) return;
  const own = object.onAfterRender;
  const after: AfterRender = function (
    this: THREE.Object3D,
    renderer,
    scene,
    camera,
    geometry,
    material,
    group
  ) {
    own.call(this, renderer, scene, camera, geometry, material, group);
    if (material !== spatial.material || !drawsAddedPasses(spatial.specialisations)) return;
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
  };
  installed.add(after);
  object.onAfterRender = after;
}
