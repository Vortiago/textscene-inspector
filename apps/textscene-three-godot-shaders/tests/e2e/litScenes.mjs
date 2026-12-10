import { QUAD, SIZE, SPHERE, SPHERE_VIEW, STILL } from './meshShapes.mjs';

/** A sun high to the left and in front of the sphere, so its lit side, its edge and its dark side show. */
const SUN_ROTATION = [-50, -30, 0];

/** A directional light turned by `rotation` in degrees, with the Godot properties `properties`. */
const sun = (properties = {}, rotation = SUN_ROTATION) => ({
  type: 'DirectionalLight3D',
  rotation,
  properties,
});

/** An OmniLight3D at `position` with the Godot properties `properties`. */
const omni = (properties = {}, position = [-0.9, 0.8, 0.9]) => ({
  type: 'OmniLight3D',
  position,
  rotation: [0, 0, 0],
  properties,
});

/** A SpotLight3D at `position`, turned by `rotation`, with the Godot properties `properties`. */
const spot = (properties = {}, position = [0.6, 1.4, 1.0], rotation = [-50, 30, 0]) => ({
  type: 'SpotLight3D',
  position,
  rotation,
  properties,
});

/** A lit shader with `modes` whose `fragment()` writes `fragment`, and `vertex()` and `light()` if given. */
const litShader = ({ modes = [], vertex, fragment, light }) => `shader_type spatial;
${modes.length > 0 ? `render_mode ${modes.join(', ')};\n` : ''}${vertex ? `void vertex() {\n\t${vertex}\n}\n` : ''}
void fragment() {
	${fragment}
}
${light ? `\nvoid light() {\n\t${light}\n}\n` : ''}`;

/** A rough, slightly metallic grey, which shows the diffuse and the specular lobes together. */
const GREY = 'ALBEDO = vec3(0.8, 0.7, 0.6);\n\tROUGHNESS = 0.4;\n\tMETALLIC = 0.1;';

const LIT_ROWS = ['spatial.fragment.ALBEDO', 'spatial.fragment.ROUGHNESS', 'spatial.fragment.METALLIC'];

/** One lit sphere under `lights`, and under `sky` when given, drawn by `shader`. */
const litScene = (name, { lights = [sun()], rows = [], sky, ...shader } = {}) => ({
  name,
  ...SIZE,
  ...(sky && { sky }),
  source: litShader({ fragment: GREY, ...shader }),
  camera: SPHERE_VIEW,
  mesh: SPHERE,
  object: STILL,
  lights,
  rows: [...LIT_ROWS, ...rows],
});

/** The sun's values one at a time: each lane of its row in the light buffer. */
const SUN_SCENES = [
  litScene('spatial-lit-ambient-only', { lights: [] }),
  litScene('spatial-lit-sun'),
  litScene('spatial-lit-sun-energy-zero', { lights: [sun({ light_energy: 0 })] }),
  litScene('spatial-lit-sun-energy-large', { lights: [sun({ light_energy: 16 })] }),
  litScene('spatial-lit-sun-negative', { lights: [sun({ light_energy: 0.6, light_negative: true })] }),
  litScene('spatial-lit-sun-colour', { lights: [sun({ light_color: [1, 0.55, 0.2], light_energy: 1.7 })] }),
  litScene('spatial-lit-sun-specular-zero', { lights: [sun({ light_specular: 0 })] }),
  litScene('spatial-lit-sun-specular-large', { lights: [sun({ light_specular: 4 })] }),
  litScene('spatial-lit-sun-angular-distance', { lights: [sun({ light_angular_distance: 20 })] }),
  litScene('spatial-lit-sun-grazing', { lights: [sun({}, [-5, 80, 0])] }),
  litScene('spatial-lit-sun-behind', { lights: [sun({}, [30, 160, 0])] }),
  litScene('spatial-lit-sun-culled', { lights: [sun({ light_cull_mask: 2 })] }),
  litScene('spatial-lit-sun-sky-only', { lights: [sun({ sky_mode: 2 })] }),
  litScene('spatial-lit-suns', {
    lights: [
      sun({ light_color: [0.2, 0.4, 1], light_energy: 0.8 }),
      sun({ light_color: [1, 0.3, 0.2], light_energy: 1.3 }, [-20, 120, 0]),
      sun({ light_energy: 0.4, light_specular: 2 }, [-80, 0, 0]),
    ],
  }),
];

/** The surface's own values: each input of the light function. */
const SURFACE_SCENES = [
  litScene('spatial-lit-metal-smooth', {
    fragment: 'ALBEDO = vec3(0.9, 0.6, 0.3);\n\tROUGHNESS = 0.0;\n\tMETALLIC = 1.0;',
  }),
  litScene('spatial-lit-metal-mid', {
    fragment: 'ALBEDO = vec3(0.9, 0.6, 0.3);\n\tROUGHNESS = 0.2;\n\tMETALLIC = 1.0;',
  }),
  // The alpha pass has no roughness limiter, so a smooth surface there shows no highlight.
  litScene('spatial-lit-alpha-smooth-metal', {
    fragment: 'ALBEDO = vec3(0.9, 0.6, 0.3);\n\tROUGHNESS = 0.0;\n\tMETALLIC = 1.0;\n\tALPHA = 0.8;',
    rows: ['spatial.fragment.ALPHA'],
  }),
  litScene('spatial-lit-rough-dielectric', {
    fragment: 'ALBEDO = vec3(0.3, 0.8, 0.4);\n\tROUGHNESS = 1.0;\n\tMETALLIC = 0.0;',
  }),
  litScene('spatial-lit-default-outputs', { fragment: 'ALBEDO = vec3(0.6);', rows: [] }),
];

/** Each diffuse and specular mode Godot's light function knows, and the mode that drops the ambient light. */
const MODE_SCENES = [
  'ambient_light_disabled',
  'diffuse_burley',
  'diffuse_lambert',
  'diffuse_lambert_wrap',
  'diffuse_toon',
  'specular_schlick_ggx',
  'specular_toon',
  'specular_disabled',
].map((mode) =>
  litScene(`spatial-lit-${mode.replaceAll('_', '-')}`, {
    modes: [mode],
    rows: [`spatial render_mode ${mode}`],
  })
);

/** An output the light reads, written right of the highlight's left edge only, so a wrong read shows. */
const outputScene = (builtIn, written, extra = []) =>
  litScene(`spatial-lit-${builtIn.toLowerCase().replaceAll('_', '-')}`, {
    fragment: `${GREY}\n\tif (SCREEN_UV.x > 0.35) {\n\t\t${written}\n\t}`,
    rows: [`spatial.fragment.${builtIn}`, 'spatial.fragment.SCREEN_UV', ...extra],
  });

/** Each output only a lit surface reads, against Godot's default for it on the other half. */
const OUTPUT_SCENES = [
  outputScene('NORMAL', 'NORMAL = normalize(NORMAL + vec3(0.0, 0.6, 0.0));'),
  outputScene('NORMAL_MAP', 'NORMAL_MAP = vec3(0.8, 0.3, 0.9);'),
  outputScene('NORMAL_MAP_DEPTH', 'NORMAL_MAP = vec3(0.8, 0.3, 0.9);\n\t\tNORMAL_MAP_DEPTH = 3.0;', [
    'spatial.fragment.NORMAL_MAP',
  ]),
  outputScene('SPECULAR', 'SPECULAR = 1.0;'),
  outputScene('RIM', 'RIM = 1.0;\n\t\tRIM_TINT = 0.3;', ['spatial.fragment.RIM_TINT']),
  outputScene('CLEARCOAT', 'CLEARCOAT = 1.0;\n\t\tCLEARCOAT_ROUGHNESS = 1.0;', [
    'spatial.fragment.CLEARCOAT_ROUGHNESS',
  ]),
  outputScene('ANISOTROPY', 'ANISOTROPY = 0.9;\n\t\tANISOTROPY_FLOW = vec2(0.2, 0.9);', [
    'spatial.fragment.ANISOTROPY_FLOW',
  ]),
  outputScene('BACKLIGHT', 'BACKLIGHT = vec3(0.9, 0.4, 0.1);'),
  outputScene('AO', 'AO = 0.2;\n\t\tAO_LIGHT_AFFECT = 0.8;', ['spatial.fragment.AO_LIGHT_AFFECT']),
  outputScene('EMISSION', 'EMISSION = vec3(0.6, 0.1, 0.4);'),
  outputScene('LIGHT_VERTEX', 'LIGHT_VERTEX = VERTEX + vec3(0.0, 0.4, 0.0);'),
];

/** A `light()` function that reads the light's built-ins and writes both lights, on its own lit shader. */
const LIGHT_FUNCTION_SCENES = [
  litScene('spatial-lit-light-function', {
    light: [
      'float lambert = max(dot(NORMAL, LIGHT), 0.0);',
      'DIFFUSE_LIGHT += ALBEDO * LIGHT_COLOR * ATTENUATION * lambert / PI;',
      'vec3 half_vector = normalize(LIGHT + VIEW);',
      'SPECULAR_LIGHT += LIGHT_COLOR * SPECULAR_AMOUNT * pow(max(dot(NORMAL, half_vector), 0.0), 2.0 / max(ROUGHNESS, 0.05)) * (1.0 - METALLIC);',
    ].join('\n\t'),
    rows: [
      'spatial.light.NORMAL',
      'spatial.light.LIGHT',
      'spatial.light.VIEW',
      'spatial.light.LIGHT_COLOR',
      'spatial.light.ATTENUATION',
      'spatial.light.SPECULAR_AMOUNT',
      'spatial.light.ALBEDO',
      'spatial.light.ROUGHNESS',
      'spatial.light.METALLIC',
      'spatial.light.DIFFUSE_LIGHT',
      'spatial.light.SPECULAR_LIGHT',
    ],
  }),
  litScene('spatial-lit-light-function-directional', {
    lights: [sun({ light_color: [0.3, 0.9, 0.5] })],
    light: 'DIFFUSE_LIGHT += LIGHT_IS_DIRECTIONAL ? LIGHT_COLOR * 0.3 : vec3(1.0, 0.0, 0.0);',
    rows: ['spatial.light.LIGHT_IS_DIRECTIONAL', 'spatial.light.LIGHT_COLOR', 'spatial.light.DIFFUSE_LIGHT'],
  }),
  litScene('spatial-lit-light-function-uv2', {
    light: 'DIFFUSE_LIGHT += vec3(UV2, 0.3) * ATTENUATION;',
    rows: ['spatial.light.UV2', 'spatial.light.ATTENUATION', 'spatial.light.DIFFUSE_LIGHT'],
  }),
  litScene('spatial-lit-light-function-space', {
    light: [
      'vec3 world = (INV_VIEW_MATRIX * vec4(LIGHT, 0.0)).xyz;',
      'DIFFUSE_LIGHT += abs(world) * 0.5 + vec3(SCREEN_UV, FRAGCOORD.z) * 0.2 + vec3(UV, 0.0) * 0.1;',
      'DIFFUSE_LIGHT += vec3(MODEL_MATRIX[3].x + VIEWPORT_SIZE.x / 640.0, (VIEW_MATRIX * vec4(0.0, 0.0, 0.0, 1.0)).z * -0.05, (PROJECTION_MATRIX * INV_PROJECTION_MATRIX)[1][1] * 0.1);',
    ].join('\n\t'),
    rows: [
      'spatial.light.INV_VIEW_MATRIX',
      'spatial.light.SCREEN_UV',
      'spatial.light.FRAGCOORD',
      'spatial.light.UV',
      'spatial.light.MODEL_MATRIX',
      'spatial.light.VIEWPORT_SIZE',
      'spatial.light.VIEW_MATRIX',
      'spatial.light.PROJECTION_MATRIX',
      'spatial.light.INV_PROJECTION_MATRIX',
      'spatial.light.DIFFUSE_LIGHT',
    ],
  }),
  litScene('spatial-lit-light-function-backlight-alpha', {
    fragment: `${GREY}\n\tBACKLIGHT = vec3(0.2, 0.5, 0.9);\n\tALPHA = 0.7;`,
    modes: ['depth_draw_always'],
    light: 'DIFFUSE_LIGHT += BACKLIGHT * ALPHA * max(dot(-NORMAL, LIGHT), 0.0) + vec3(0.1) * ATTENUATION;',
    rows: ['spatial.light.BACKLIGHT', 'spatial.light.ALPHA', 'spatial.fragment.ALPHA'],
  }),
];

/** A quad straight at the camera under a sun straight behind it, so N.L and N.H are 1 on every pixel. */
const FLAT_SCENES = [
  {
    ...litScene('spatial-lit-quad-facing-sun', { lights: [sun({}, [0, 0, 0])] }),
    mesh: QUAD,
    camera: { fov: 75, rotation: [0, 0, 0], position: [0, 0, 2] },
  },
];

/** A WorldEnvironment whose background is a sky of `material`, Godot's ProceduralSkyMaterial by default. */
const skyOf = (properties = {}, className = 'ProceduralSkyMaterial') => ({
  material: { class: className, properties },
});

const METAL = (roughness) => `ALBEDO = vec3(0.9, 0.6, 0.3);\n\tROUGHNESS = ${roughness};\n\tMETALLIC = 1.0;`;

/** A sky's light on a lit surface: its ambient and its reflection, from the radiance the package bakes. */
const SKY_SCENES = [
  litScene('spatial-lit-sky', { sky: skyOf() }),
  litScene('spatial-lit-sky-no-sun', { sky: skyOf(), lights: [] }),
  litScene('spatial-lit-sky-metal-smooth', { sky: skyOf(), fragment: METAL('0.0') }),
  litScene('spatial-lit-sky-metal-mid', { sky: skyOf(), fragment: METAL('0.45') }),
  litScene('spatial-lit-sky-metal-rough', { sky: skyOf(), fragment: METAL('1.0') }),
  litScene('spatial-lit-sky-energy-zero', { sky: skyOf({ energy_multiplier: '0.0' }) }),
  litScene('spatial-lit-sky-energy-large', {
    sky: skyOf({ energy_multiplier: '4.0' }),
    fragment: METAL('0.3'),
  }),
  litScene('spatial-lit-sky-coloured', {
    sky: skyOf({
      sky_top_color: 'Color(0.1, 0.6, 0.2, 1)',
      sky_horizon_color: 'Color(0.9, 0.3, 0.1, 1)',
      ground_bottom_color: 'Color(0.1, 0.1, 0.6, 1)',
      ground_horizon_color: 'Color(0.8, 0.8, 0.2, 1)',
    }),
    fragment: METAL('0.2'),
  }),
  litScene('spatial-lit-sky-sun-in-view', {
    sky: skyOf({ sun_angle_max: '60.0' }),
    lights: [sun({ light_angular_distance: 8, light_energy: 2 }, [-20, 160, 0])],
    fragment: METAL('0.1'),
  }),
  litScene('spatial-lit-sky-sun-light-only', {
    sky: skyOf(),
    lights: [sun({ sky_mode: 1 })],
    fragment: METAL('0.1'),
  }),
  litScene('spatial-lit-sky-physical', { sky: skyOf({}, 'PhysicalSkyMaterial'), fragment: METAL('0.25') }),
];

/** A surface lit at its vertices: `scene_forward_vertex_lights_inc.glsl` in the vertex stage. */
const vertexLit = (name, { modes = [], ...scene } = {}) =>
  litScene(`spatial-lit-vertex-lighting${name}`, {
    modes: ['vertex_lighting', ...modes],
    rows: ['spatial render_mode vertex_lighting', ...modes.map((mode) => `spatial render_mode ${mode}`)],
    ...scene,
  });

/** Each input of the vertex light: the sun, the later suns, the surface, the modes and the sky. */
const VERTEX_LIGHTING_SCENES = [
  vertexLit(''),
  // The vertex stage lights with its own ROUGHNESS, which `vertex()` writes.
  vertexLit('-smooth', { vertex: 'ROUGHNESS = 0.1;' }),
  vertexLit('-rough', { fragment: 'ALBEDO = vec3(0.3, 0.8, 0.4);\n\tROUGHNESS = 1.0;' }),
  vertexLit('-suns', {
    lights: [
      sun({ light_color: [0.2, 0.4, 1], light_energy: 0.8 }),
      sun({ light_color: [1, 0.3, 0.2], light_energy: 1.3 }, [-20, 120, 0]),
      sun({ light_energy: 0.4, light_specular: 2 }, [-80, 0, 0]),
    ],
  }),
  vertexLit('-lambert-wrap', { modes: ['diffuse_lambert_wrap'] }),
  vertexLit('-specular-disabled', { modes: ['specular_disabled'] }),
  vertexLit('-sky', { sky: skyOf(), fragment: METAL('0.3') }),
  vertexLit('-light-function', { light: 'DIFFUSE_LIGHT += vec3(1.0, 0.0, 0.0);' }),
];

/** The omni and spot lights' values: each lane of their rows in the light buffer, through the cluster. */
const POSITIONAL_SCENES = [
  litScene('spatial-lit-omni', { lights: [omni()] }),
  litScene('spatial-lit-omni-range-short', { lights: [omni({ omni_range: 1.4 })] }),
  litScene('spatial-lit-omni-attenuation-zero', { lights: [omni({ omni_attenuation: 0 })] }),
  litScene('spatial-lit-omni-attenuation-large', {
    lights: [omni({ omni_attenuation: 3, light_energy: 4 })],
  }),
  litScene('spatial-lit-omni-energy-large', { lights: [omni({ light_energy: 12 })] }),
  litScene('spatial-lit-omni-negative', {
    lights: [sun(), omni({ light_negative: true, light_energy: 0.8 })],
  }),
  litScene('spatial-lit-omni-size', { lights: [omni({ light_size: 0.5, light_color: [1, 0.6, 0.3] })] }),
  litScene('spatial-lit-omni-culled', { lights: [sun(), omni({ light_cull_mask: 2 })] }),
  litScene('spatial-lit-spot', { lights: [spot()] }),
  litScene('spatial-lit-spot-narrow', { lights: [spot({ spot_angle: 12, light_energy: 3 })] }),
  litScene('spatial-lit-spot-wide', { lights: [spot({ spot_angle: 80 })] }),
  litScene('spatial-lit-spot-angle-attenuation', { lights: [spot({ spot_angle_attenuation: 4 })] }),
  litScene('spatial-lit-spot-specular-large', {
    lights: [spot({ light_specular: 2 })],
    fragment: METAL('0.2'),
  }),
  litScene('spatial-lit-omni-spot-sun', {
    lights: [
      sun({ light_energy: 0.4 }),
      omni({ light_color: [0.3, 0.5, 1], light_energy: 2 }),
      omni({ light_color: [1, 0.4, 0.2], omni_range: 2 }, [0.9, -0.2, 0.8]),
      spot({ light_color: [0.5, 1, 0.4], light_energy: 2 }),
    ],
  }),
  vertexLit('-omni-spot', { lights: [omni({ light_energy: 2 }), spot({ light_energy: 2 })] }),
];

/** The modes that read the ambient light: the sky's on a smooth metal, and the clear colour's. */
const AMBIENT_MODE_SCENES = [
  litScene('spatial-lit-specular-occlusion-disabled', {
    sky: skyOf(),
    modes: ['specular_occlusion_disabled'],
    fragment: `${METAL('0.3')}\n\tAO = 0.2;`,
    rows: ['spatial render_mode specular_occlusion_disabled', 'spatial.fragment.AO'],
  }),
  litScene('spatial-lit-specular-occlusion', {
    sky: skyOf(),
    fragment: `${METAL('0.3')}\n\tAO = 0.2;`,
    rows: ['spatial.fragment.AO'],
  }),
  litScene('spatial-lit-shadow-to-opacity', {
    modes: ['shadow_to_opacity'],
    fragment: `${GREY}\n\tALPHA = 1.0;`,
    rows: ['spatial render_mode shadow_to_opacity', 'spatial.fragment.ALPHA'],
  }),
  litScene('spatial-lit-shadow-to-opacity-sky', {
    sky: skyOf({ energy_multiplier: '0.3' }),
    modes: ['shadow_to_opacity'],
    fragment: `${GREY}\n\tALPHA = 0.9;`,
    rows: ['spatial render_mode shadow_to_opacity', 'spatial.fragment.ALPHA'],
  }),
];

/** A sun behind the sphere, whose shadow map gives the transmittance its thickness. */
const backSun = (properties = {}) => sun({ shadow_enabled: true, ...properties }, [20, 150, 0]);

/** Godot's screen-space scattering off: the package draws the surface, and the previewer the pass. */
const NO_SCATTERING = 'environment/subsurface_scattering/subsurface_scattering_quality=0';

/**
 * Skin transmittance: a sphere with `sss_mode_skin` lit from behind. `SSS_STRENGTH` scales the
 * transmittance (`scene_forward_clustered.glsl:1363`).
 */
const skinLit = (name, { transmittance = {}, ...scene } = {}) => {
  const { color = 'vec4(1.0, 0.6, 0.4, 1.0)', depth = '8.0', boost = '0.3' } = transmittance;
  return {
    ...litScene(`spatial-lit-sss-mode-skin${name}`, {
      modes: ['sss_mode_skin'],
      fragment: `${GREY}\n\tSSS_STRENGTH = 0.8;\n\tSSS_TRANSMITTANCE_COLOR = ${color};\n\tSSS_TRANSMITTANCE_DEPTH = ${depth};\n\tSSS_TRANSMITTANCE_BOOST = ${boost};`,
      rows: [
        'spatial render_mode sss_mode_skin',
        'spatial.fragment.SSS_STRENGTH',
        'spatial.fragment.SSS_TRANSMITTANCE_COLOR',
        'spatial.fragment.SSS_TRANSMITTANCE_DEPTH',
        'spatial.fragment.SSS_TRANSMITTANCE_BOOST',
      ],
      lights: [backSun()],
      ...scene,
    }),
    rendering: [NO_SCATTERING],
  };
};

/** The skin profile against each input: depth, boost, colour, energy, each light type, and no shadow. */
const SKIN_SCENES = [
  skinLit(''),
  skinLit('-thin', { transmittance: { depth: '1.0' } }),
  skinLit('-deep', { transmittance: { depth: '40.0' } }),
  skinLit('-boost-zero', { transmittance: { boost: '0.0' } }),
  skinLit('-boost-large', { transmittance: { boost: '1.0', depth: '3.0' } }),
  skinLit('-colour-faint', { transmittance: { color: 'vec4(0.2, 0.9, 0.5, 0.4)' } }),
  skinLit('-no-shadow', { lights: [backSun({ shadow_enabled: false })] }),
  skinLit('-energy-large', { lights: [backSun({ light_energy: 6 })] }),
  skinLit('-energy-negative', { lights: [sun(), backSun({ light_negative: true, light_energy: 0.5 })] }),
  skinLit('-omni', {
    lights: [omni({ shadow_enabled: true, light_energy: 3, omni_range: 5 }, [-0.4, -0.3, -1.6])],
  }),
  skinLit('-spot', {
    lights: [
      spot(
        { shadow_enabled: true, light_energy: 3, spot_range: 5, spot_angle: 40 },
        [-0.4, -0.3, -1.8],
        [10, 200, 0]
      ),
    ],
  }),
];

const FORWARD_SCENES = [
  ...SUN_SCENES,
  ...SKY_SCENES,
  ...SURFACE_SCENES,
  ...MODE_SCENES,
  ...OUTPUT_SCENES,
  ...LIGHT_FUNCTION_SCENES,
  ...FLAT_SCENES,
  ...VERTEX_LIGHTING_SCENES,
  ...POSITIONAL_SCENES,
  ...AMBIENT_MODE_SCENES,
  ...SKIN_SCENES,
];

/** Lit scenes again in a gl_compatibility project, which Godot lights with its GLES3 scene shader. */
const COMPATIBILITY_SCENES = [
  'spatial-lit-ambient-only',
  'spatial-lit-suns',
  'spatial-lit-sun-colour',
  'spatial-lit-rough-dielectric',
  'spatial-lit-light-function',
  'spatial-lit-vertex-lighting-suns',
].map((name) => ({
  ...FORWARD_SCENES.find((scene) => scene.name === name),
  name: `${name}-compatibility`,
  renderingMethod: 'gl_compatibility',
}));

export const LIT_SCENES = [...FORWARD_SCENES, ...COMPATIBILITY_SCENES];
