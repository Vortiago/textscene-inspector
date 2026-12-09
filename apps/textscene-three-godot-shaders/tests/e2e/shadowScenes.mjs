import { QUAD, SIZE } from './meshShapes.mjs';

/** A floor quad facing up, wide enough to hold the caster's shadow under every light. */
const FLOOR = { position: [0, 0, 0], rotation: [-90, 0, 0], scale: [3, 3, 1] };

/** A quad facing up above the floor, which every light shadows the floor through. */
const CASTER = { position: [0, 0.8, 0], rotation: [-90, 0, 0], scale: [0.9, 0.9, 1] };

/** The caster raised, so the shadow of each of its corners falls clear of the corner in the view. */
const HIGH_CASTER = { ...CASTER, position: [0.3, 1.5, -0.2] };

/** A camera above and in front of the floor, which sees the caster and the shadow beside it. */
const FLOOR_VIEW = { fov: 60, rotation: [-55, 0, 0], position: [0, 2.6, 2.0] };

/** A sun high and to one side, so the shadow falls clear of the caster in the view. */
const sun = (properties = {}) => ({
  type: 'DirectionalLight3D',
  rotation: [-60, 35, 0],
  properties: { shadow_enabled: true, ...properties },
});

/** An omni light above the caster and to one side, in `mode` (`OmniLight3D.ShadowMode`). */
const omni = (mode) => ({
  type: 'OmniLight3D',
  position: [-0.5, 1.9, 0.4],
  rotation: [0, 0, 0],
  properties: { shadow_enabled: true, omni_shadow_mode: mode, omni_range: 5, light_energy: 2 },
});

/** A spot light above the caster, turned down onto the floor. */
const SPOT = {
  type: 'SpotLight3D',
  position: [0.4, 2.2, 0.5],
  rotation: [-80, 15, 0],
  properties: { shadow_enabled: true, spot_range: 5, spot_angle: 50, light_energy: 3 },
};

/** `OmniLight3D.SHADOW_DUAL_PARABOLOID` and `OmniLight3D.SHADOW_CUBE`. */
const DUAL_PARABOLOID = 0;
const CUBE = 1;

/** A lit shader with `modes` whose `fragment()` writes `fragment`, and `vertex()` if given. */
const litShader = ({ modes = [], vertex, fragment }) => `shader_type spatial;
${modes.length > 0 ? `render_mode ${modes.join(', ')};\n` : ''}${vertex ? `void vertex() {\n\t${vertex}\n}\n` : ''}
void fragment() {
	${fragment}
}
`;

const FLOOR_FRAGMENT = 'ALBEDO = vec3(0.8, 0.75, 0.7);\n\tROUGHNESS = 0.8;';
const CASTER_FRAGMENT = 'ALBEDO = vec3(0.8, 0.3, 0.2);';

const LIT_ROWS = ['spatial.fragment.ALBEDO', 'spatial.fragment.ROUGHNESS'];

/** The floor drawn with `floorModes`, under the caster drawn by `caster`, which shadows it under `lights`. */
const shadowScene = (
  name,
  { lights = [sun()], floorModes = [], caster = {}, casterObject = CASTER, rows = [] } = {}
) => ({
  name,
  ...SIZE,
  source: litShader({ modes: floorModes, fragment: FLOOR_FRAGMENT }),
  camera: FLOOR_VIEW,
  mesh: QUAD,
  object: FLOOR,
  others: [{ object: casterObject, source: litShader({ fragment: CASTER_FRAGMENT, ...caster }) }],
  lights,
  rows: [...LIT_ROWS, ...rows],
});

/** `scene` with an omni or spot shadow's edge a pixel off Godot's, as in the previewer's goldens. */
const withShadowEdgeOff = (scene, knownPixels) => ({ ...scene, knownPixels });

/** Each light type's shadow, and each way a surface's own code changes the shadow it casts. */
export const SHADOW_SCENES = [
  shadowScene('spatial-shadow-sun'),
  shadowScene('spatial-shadow-sun-opacity', { lights: [sun({ shadow_opacity: 0.4 })] }),
  withShadowEdgeOff(shadowScene('spatial-shadow-omni-cube', { lights: [omni(CUBE)] }), 34),
  withShadowEdgeOff(
    shadowScene('spatial-shadow-omni-dual-paraboloid', { lights: [omni(DUAL_PARABOLOID)] }),
    56
  ),
  withShadowEdgeOff(shadowScene('spatial-shadow-spot', { lights: [SPOT] }), 42),
  shadowScene('spatial-shadow-vertex', {
    caster: { vertex: 'VERTEX.x *= 1.8;\n\tVERTEX.y += 0.3 * VERTEX.x;' },
    rows: ['spatial.vertex.VERTEX'],
  }),
  shadowScene('spatial-shadow-alpha-scissor', {
    caster: {
      modes: ['cull_disabled'],
      fragment: `${CASTER_FRAGMENT}\n\tALPHA = step(0.5, fract(UV.x * 3.0));\n\tALPHA_SCISSOR_THRESHOLD = 0.5;`,
    },
    rows: ['spatial.fragment.ALPHA', 'spatial.fragment.ALPHA_SCISSOR_THRESHOLD'],
  }),
  shadowScene('spatial-shadow-alpha-hash', {
    caster: {
      modes: ['cull_disabled'],
      // Alpha 0 or 1 alone, which every threshold sorts alike: an alpha between flips other texels.
      fragment: `${CASTER_FRAGMENT}\n\tALPHA = step(0.5, fract(UV.y * 3.0));\n\tALPHA_HASH_SCALE = 1.0;`,
    },
    rows: ['spatial.fragment.ALPHA', 'spatial.fragment.ALPHA_HASH_SCALE'],
  }),
  shadowScene('spatial-shadow-point-size', {
    // One orthogonal split over the whole shadow distance, so each point's shadow spans pixels.
    lights: [sun({ directional_shadow_mode: 0 })],
    caster: { vertex: 'POINT_SIZE = 6.0;' },
    casterObject: HIGH_CASTER,
    rows: ['spatial.vertex.POINT_SIZE'],
  }),
  // The floor takes no shadow, so a dropped mode shows the caster's shadow.
  shadowScene('spatial-lit-shadows-disabled', {
    floorModes: ['shadows_disabled'],
    rows: ['spatial render_mode shadows_disabled'],
  }),
  // The split tint shows only in the shadow.
  shadowScene('spatial-lit-debug-shadow-splits', {
    floorModes: ['debug_shadow_splits'],
    rows: ['spatial render_mode debug_shadow_splits'],
  }),
];
