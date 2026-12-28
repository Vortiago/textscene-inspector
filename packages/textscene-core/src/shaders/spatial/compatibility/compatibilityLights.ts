import * as THREE from 'three';
import { GODOT_DEFAULT_VISUAL_LAYERS } from '../../../godot/scene/visualLayers.js';
import { readsLight } from '../../pipeline/unlitMaterials.js';
import { defineWhile, type Specialisation } from '../../template/specialisation.js';
import type { TemplateUniforms } from '../../template/templateUniforms.js';
import { writeBindings, type Binding } from '../../uniforms/bindingTable.js';
import type { SpecialisedRender } from '../packedSpecialisation.js';
import { EVERYWHERE, type PositionalLight } from '../positionalLights.js';
import type { PairedObject, SpatialScene } from '../spatialBindings.js';
import type { SceneTargets } from '../spatialTemplate.js';
import type { TranspiledSpatial } from '../transpileSpatial.js';
import { RenderedLights } from './compatibilityPairing.js';

const DISABLE_OMNI = 'disable_light_omni';
const DISABLE_SPOT = 'disable_light_spot';

/** Declares which light types a program leaves out, both until a frame sets it. Call it before the emit. */
export function declareHeldLights(uniforms: TemplateUniforms): void {
  uniforms.specialisation(DISABLE_OMNI, 'bool', true);
  uniforms.specialisation(DISABLE_SPOT, 'bool', true);
}

/** Per scene, where Godot folds per object: one material's objects share a program here. */
export const HELD_LIGHTS_SPECIALISATIONS: readonly Binding<SpecialisedRender>[] = [
  {
    uniform: DISABLE_OMNI,
    godot: 'rasterizer_scene_gles3.cpp:3407-3409',
    /** @perFrame */
    value: ({ heldLights }) => heldLights?.omni === false,
  },
  {
    uniform: DISABLE_SPOT,
    godot: 'rasterizer_scene_gles3.cpp:3411-3413',
    /** @perFrame */
    value: ({ heldLights }) => heldLights?.spot === false,
  },
];

/** The base pass's defines for the light types the scene holds none of. */
export function heldLightDefines(specialisations: ReadonlyMap<string, Specialisation>): string {
  return (
    defineWhile(specialisations, DISABLE_OMNI, 'DISABLE_LIGHT_OMNI') +
    defineWhile(specialisations, DISABLE_SPOT, 'DISABLE_LIGHT_SPOT')
  );
}

const NO_LIGHTS: readonly PositionalLight[] = [];
const ANY_OBJECT: PairedObject = { box: EVERYWHERE, layers: GODOT_DEFAULT_VISUAL_LAYERS, lightsBefore: 0 };

/** Written only by `showLights`: the lights of the last colour draw's render, and what it was built from. */
const omni = new RenderedLights((light) => !light.isSpot && !light.area);
const spot = new RenderedLights((light) => light.isSpot);
const shown = {
  lights: null as readonly PositionalLight[] | null,
  view: new THREE.Matrix4(),
  projection: new THREE.Matrix4(),
};

// rasterizer_scene_gles3.cpp:3608-3617
const DRAWN_LIGHT_BINDINGS: readonly Binding<undefined>[] = [
  /** @perFrame */
  { uniform: 'omni_light_count', godot: 'rasterizer_scene_gles3.cpp:3610', value: () => omni.count },
  /** @perFrame */
  { uniform: 'omni_light_indices', godot: 'rasterizer_scene_gles3.cpp:3614', value: () => omni.indices },
  /** @perFrame */
  { uniform: 'spot_light_count', godot: 'rasterizer_scene_gles3.cpp:3611', value: () => spot.count },
  /** @perFrame */
  { uniform: 'spot_light_indices', godot: 'rasterizer_scene_gles3.cpp:3618', value: () => spot.indices },
];

/**
 * Points `spatial` at the lights of the render, and at the ones the drawn object pairs with.
 * @perFrame
 */
export function bindPositionalLights(
  spatial: TranspiledSpatial,
  scene: SpatialScene,
  targets: SceneTargets = spatial
): void {
  if (scene.drawsColour === false || !readsLight(spatial.material)) return;
  const omniRows = spatial.blocks.get('OmniLightData');
  const spotRows = spatial.blocks.get('SpotLightData');
  if (!(omniRows || spotRows)) return;
  const lights = scene.positionalLights ?? NO_LIGHTS;
  // Read before `showLights`, which sorts by the ranks the scene writes as it counts `lightsBefore`.
  const { box, layers, lightsBefore } = (lights.length > 0 && scene.pairedObject) || ANY_OBJECT;
  showLights(lights, scene.camera);
  if (omniRows) omni.pairWith(box, layers, lightsBefore);
  if (spotRows) spot.pairWith(box, layers, lightsBefore);
  targets.blocks.get('OmniLightData')?.readEachDraw(omni.wordsOf);
  targets.blocks.get('SpotLightData')?.readEachDraw(spot.wordsOf);
  writeBindings(DRAWN_LIGHT_BINDINGS, targets.uniforms, undefined);
}

/** @perFrame */
function showLights(lights: readonly PositionalLight[], camera: THREE.Camera): void {
  const { view, projection } = shown;
  if (
    shown.lights === lights &&
    view.equals(camera.matrixWorldInverse) &&
    projection.equals(camera.projectionMatrix)
  )
    return;
  shown.lights = lights;
  view.copy(camera.matrixWorldInverse);
  projection.copy(camera.projectionMatrix);
  omni.show(lights, camera);
  spot.show(lights, camera);
}
