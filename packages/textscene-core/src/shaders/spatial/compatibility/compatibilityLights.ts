import { perObject } from '@textscene/utils/perObject';
import type { TemplateBlock } from '../../template/templateBlock.js';
import { GODOT_DEFAULT_VISUAL_LAYERS } from '../../../godot/scene/visualLayers.js';
import { readsLight } from '../../pipeline/unlitMaterials.js';
import { StatePerRender } from '../../pipeline/statePerRender.js';
import { defineWhile, type Specialisation } from '../../template/specialisation.js';
import type { TemplateUniforms } from '../../template/templateUniforms.js';
import { writeBindings, type Binding } from '../../uniforms/bindingTable.js';
import type { SpecialisedRender } from '../packedSpecialisation.js';
import { EVERYWHERE, type PositionalLight } from '../positionalLights.js';
import type { PairedObject, SpatialScene } from '../spatialBindings.js';
import type { SceneTargets, SceneWrite } from '../spatialTemplate.js';
import type { TranspiledSpatial } from '../transpileSpatial.js';
import { RenderedLights } from './compatibilityPairing.js';
import { lightRowsOf, ViewInputs } from './lightRows.js';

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

function makeRows() {
  return {
    shown: new WeakSet<SceneWrite>(),
    inputs: new ViewInputs(),
    isReady: false,
    omni: new RenderedLights((light) => !light.isSpot && !light.area),
    spot: new RenderedLights((light) => light.isSpot),
  };
}

// A light getter can bind another material for the same camera while the outer write is in progress.
const rowsOf = perObject((_slot: object) => new StatePerRender(makeRows));

// rasterizer_scene_gles3.cpp:3608-3617
const DRAWN_LIGHT_BINDINGS: readonly Binding<ReturnType<typeof makeRows>>[] = [
  /** @perFrame */
  { uniform: 'omni_light_count', godot: 'rasterizer_scene_gles3.cpp:3610', value: ({ omni }) => omni.count },
  /** @perFrame */
  {
    uniform: 'omni_light_indices',
    godot: 'rasterizer_scene_gles3.cpp:3614',
    value: ({ omni }) => omni.indices,
  },
  /** @perFrame */
  { uniform: 'spot_light_count', godot: 'rasterizer_scene_gles3.cpp:3611', value: ({ spot }) => spot.count },
  /** @perFrame */
  {
    uniform: 'spot_light_indices',
    godot: 'rasterizer_scene_gles3.cpp:3618',
    value: ({ spot }) => spot.indices,
  },
];

/**
 * Points `spatial` at the lights of the render, and at the ones the drawn object pairs with.
 * @perFrame
 */
export function bindPositionalLights(
  spatial: TranspiledSpatial,
  scene: SpatialScene,
  targets: SceneTargets = spatial,
  pass?: SceneWrite
): void {
  if (scene.drawsColour === false || !readsLight(spatial.material)) return;
  const omniRows = spatial.blocks.get('OmniLightData');
  const spotRows = spatial.blocks.get('SpotLightData');
  if (!(omniRows || spotRows)) return;
  const lights = scene.positionalLights ?? NO_LIGHTS;
  // The scene writes the ranks for the sort as it counts `lightsBefore`.
  const { box, layers, lightsBefore } = (lights.length > 0 && scene.pairedObject) || ANY_OBJECT;
  const views = rowsOf(pass?.slot ?? scene.camera);
  views.enter();
  try {
    const rows = views.now();
    const { omni, spot } = rows;
    if (!pass || !rows.shown.has(pass)) {
      const isReady = rows.isReady;
      // If a host getter throws, the next write must rebuild both sets of rows.
      rows.isReady = false;
      if (rows.inputs.changed(lights, scene.camera) || !isReady) {
        omni.show(lights, scene.camera);
        spot.show(lights, scene.camera);
      }
      rows.isReady = true;
      if (pass) rows.shown.add(pass);
    }
    if (omniRows) omni.pairWith(box, layers, lightsBefore);
    if (spotRows) spot.pairWith(box, layers, lightsBefore);
    bindRows(targets.blocks.get('OmniLightData'), omni, pass);
    bindRows(targets.blocks.get('SpotLightData'), spot, pass);
    writeBindings(DRAWN_LIGHT_BINDINGS, targets.uniforms, rows);
  } finally {
    views.leave();
  }
}

/**
 * During a pass, draws share the light rows. For direct writes, each material keeps a copy.
 * @perFrame
 */
function bindRows(block: TemplateBlock | undefined, rows: RenderedLights, pass?: SceneWrite): void {
  if (!block) return;
  lightRowsOf(pass ? rows.words : block.node).supply(block, rows.words);
}
