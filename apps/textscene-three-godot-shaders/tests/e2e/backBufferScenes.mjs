import { BACK, QUAD, SIZE } from './meshShapes.mjs';

/** A checker of eight squares a side, wide enough to fill the view, so each mip level blurs it apart. */
const BACKDROP = {
  object: { position: [0, 0, -0.5], rotation: [0, 0, 0], scale: [3, 3, 1] },
  source: `shader_type spatial;
render_mode unshaded;

void fragment() {
	vec2 square = step(0.5, fract(UV * 8.0));
	ALBEDO = vec3(abs(square.x - square.y), UV.x, UV.y * 0.6);
}
`,
};

/** The backdrop turned away on two axes, so the depth behind the reader runs across it. */
const TURNED_BACKDROP = {
  ...BACKDROP,
  object: { position: [0, 0, -0.8], rotation: [-35, 40, 0], scale: [4, 4, 1] },
};

/** The reader: a quad in front of the backdrop, smaller than the view, so the backdrop shows around it. */
const READER = { position: [0.1, -0.05, 0.5], rotation: [0, 0, 0], scale: [1.1, 1.1, 1] };

/** An unshaded reader whose `buffer` uniform is `declaration`, with its other parts as given. */
const readerShader = ({
  declaration,
  renderModes = [],
  functions = '',
  vertex = '',
  fragment,
}) => `shader_type spatial;
render_mode ${['unshaded', ...renderModes].join(', ')};

${declaration}
${functions}
${vertex ? `void vertex() {\n\t${vertex}\n}\n` : ''}
void fragment() {
	${fragment}
}
`;

/** A scene of the reader over the backdrop, its shader reading `hint` with `settings`. */
const readerScene = (name, hint, { settings = [], rows = [], backdrop = BACKDROP, ...shader }) => ({
  name,
  ...SIZE,
  source: readerShader({
    declaration: `uniform sampler2D buffer : ${[hint, ...settings].join(', ')};`,
    ...shader,
  }),
  camera: BACK,
  mesh: QUAD,
  object: READER,
  others: [backdrop],
  rows: ['spatial render_mode unshaded', 'spatial.fragment.ALBEDO', hint, ...settings, ...rows],
});

const screenScene = (name, shader) => readerScene(name, 'hint_screen_texture', shader);

/** A second, clamped anisotropic uniform of `hint`, beside the reader's repeating `buffer`. */
const CLAMPED_TWIN = (hint) =>
  `uniform sampler2D clamped : ${hint}, filter_linear_mipmap_anisotropic, repeat_disable;`;

/** The repeating read above the middle of the view and the clamped one below, past the right edge. */
const TWO_WRAPS_READ = (channels, scale = '') =>
  'vec2 uv = SCREEN_UV * vec2(3.0, 0.4) + vec2(0.3, 0.0);\n\t' +
  `ALBEDO = (SCREEN_UV.y < 0.5 ? texture(buffer, uv)${channels} : texture(clamped, uv)${channels})${scale};`;

/** The screen read through each texture function, filter, repeat and mip level. */
const SCREEN_SCENES = [
  screenScene('spatial-screen-texture', {
    fragment: 'ALBEDO = texture(buffer, SCREEN_UV).rgb;',
    rows: ['spatial.fragment.SCREEN_UV'],
  }),
  screenScene('spatial-screen-texture-shifted', {
    fragment: 'ALBEDO = texture(buffer, SCREEN_UV + vec2(0.3, -0.2)).rgb * vec3(0.5, 1.0, 1.0);',
    rows: ['spatial.fragment.SCREEN_UV'],
  }),
  screenScene('spatial-screen-texture-repeat', {
    settings: ['repeat_enable'],
    fragment: 'ALBEDO = texture(buffer, SCREEN_UV * 1.5 + vec2(0.3)).rgb;',
  }),
  screenScene('spatial-screen-texture-clamped', {
    settings: ['repeat_disable'],
    fragment: 'ALBEDO = texture(buffer, SCREEN_UV * 1.5 + vec2(0.3)).rgb;',
  }),
  screenScene('spatial-screen-texture-bias', {
    settings: ['filter_linear_mipmap'],
    fragment: 'ALBEDO = texture(buffer, SCREEN_UV, 2.5).rgb;',
  }),
  screenScene('spatial-screen-texture-lod', {
    settings: ['filter_linear_mipmap'],
    fragment: 'ALBEDO = textureLod(buffer, SCREEN_UV, 1.5 + SCREEN_UV.x * 3.0).rgb;',
  }),
  {
    // An odd height: a level's boxes pair rows from Godot's first row. The backdrop leaves the middle row.
    ...screenScene('spatial-screen-texture-lod-odd-height', {
      settings: ['filter_linear_mipmap'],
      fragment: 'ALBEDO = textureLod(buffer, SCREEN_UV, 1.0 + SCREEN_UV.x * 2.0).rgb;',
      backdrop: { ...BACKDROP, object: { ...BACKDROP.object, position: [0.01, 0.02, -0.5] } },
    }),
    height: 45,
  },
  screenScene('spatial-screen-texture-lod-nearest-mipmap', {
    settings: ['filter_nearest_mipmap'],
    fragment: 'ALBEDO = textureLod(buffer, SCREEN_UV, 1.5 + SCREEN_UV.x * 3.0).rgb;',
  }),
  screenScene('spatial-screen-texture-lod-nearest', {
    settings: ['filter_nearest'],
    fragment: 'ALBEDO = textureLod(buffer, SCREEN_UV + vec2(0.003), 3.0).rgb;',
  }),
  screenScene('spatial-screen-texture-lod-linear', {
    settings: ['filter_linear'],
    fragment: 'ALBEDO = textureLod(buffer, SCREEN_UV * 0.25 + vec2(0.3), 3.0).rgb;',
  }),
  screenScene('spatial-screen-texture-lod-large', {
    settings: ['filter_linear_mipmap'],
    fragment:
      'ALBEDO = textureLod(buffer, SCREEN_UV, 20.0).rgb + textureLod(buffer, SCREEN_UV, -2.0).rgb * 0.3;',
  }),
  screenScene('spatial-screen-texture-anisotropic', {
    settings: ['filter_linear_mipmap_anisotropic', 'repeat_disable'],
    fragment: 'ALBEDO = texture(buffer, SCREEN_UV * vec2(0.15, 1.0) + vec2(0.4, 0.0)).rgb;',
  }),
  screenScene('spatial-screen-texture-anisotropic-repeat', {
    settings: ['filter_linear_mipmap_anisotropic', 'repeat_enable'],
    fragment: 'ALBEDO = texture(buffer, SCREEN_UV * vec2(3.0, 0.4) + vec2(0.3, 0.0)).rgb;',
  }),
  screenScene('spatial-screen-texture-anisotropic-nearest', {
    settings: ['filter_nearest_mipmap_anisotropic'],
    fragment: 'ALBEDO = textureGrad(buffer, SCREEN_UV, dFdx(SCREEN_UV) * 8.0, dFdy(SCREEN_UV)).rgb;',
  }),
  screenScene('spatial-screen-texture-anisotropic-two-wraps', {
    settings: ['filter_linear_mipmap_anisotropic', 'repeat_enable'],
    rows: ['repeat_disable'],
    functions: CLAMPED_TWIN('hint_screen_texture'),
    fragment: TWO_WRAPS_READ('.rgb'),
  }),
  screenScene('spatial-screen-texture-anisotropic-wraps-across-buffers', {
    settings: ['filter_linear_mipmap_anisotropic', 'repeat_enable'],
    rows: ['repeat_disable'],
    functions: CLAMPED_TWIN('hint_depth_texture'),
    fragment:
      'vec2 uv = SCREEN_UV * vec2(3.0, 0.4) + vec2(0.3, 0.0);\n\t' +
      'ALBEDO = SCREEN_UV.y < 0.5 ? texture(buffer, uv).rgb : vec3(texture(clamped, uv).r * 20.0);',
  }),
  screenScene('spatial-screen-texture-grad', {
    settings: ['filter_linear_mipmap'],
    fragment: 'ALBEDO = textureGrad(buffer, SCREEN_UV, dFdx(SCREEN_UV) * 6.0, dFdy(SCREEN_UV) * 6.0).rgb;',
  }),
  screenScene('spatial-screen-texture-query-lod', {
    settings: ['filter_linear_mipmap'],
    fragment: 'ALBEDO = vec3(textureQueryLod(buffer, SCREEN_UV * 6.0) / 4.0, 0.2);',
  }),
  screenScene('spatial-screen-texture-size', {
    fragment:
      'ALBEDO = vec3(vec2(textureSize(buffer, 0)) / 128.0, float(textureQueryLevels(buffer)) / 8.0) + ' +
      'vec3(vec2(textureSize(buffer, 3)) / 16.0, 0.0) * 0.5;',
  }),
  screenScene('spatial-screen-texel-fetch', {
    fragment: 'ALBEDO = texelFetch(buffer, ivec2(FRAGCOORD.xy * 0.25), 2).rgb;',
    rows: ['spatial.fragment.FRAGCOORD'],
  }),
  screenScene('spatial-screen-texture-gather', {
    fragment: 'ALBEDO = vec3(textureGather(buffer, SCREEN_UV, 0).xz, textureGather(buffer, SCREEN_UV, 2).w);',
  }),
  screenScene('spatial-screen-texture-in-function', {
    settings: ['filter_linear_mipmap'],
    functions: 'vec3 blurred(sampler2D source, vec2 uv) {\n\treturn textureLod(source, uv, 2.0).rgb;\n}\n',
    fragment: 'ALBEDO = blurred(buffer, SCREEN_UV);',
  }),
  screenScene('spatial-screen-texture-vertex', {
    settings: ['filter_linear_mipmap'],
    functions: 'varying vec3 tint;\n',
    vertex: 'tint = textureLod(buffer, UV, 4.0).rgb;',
    fragment: 'ALBEDO = tint;',
    rows: ['spatial.vertex.UV'],
  }),
];

const depthScene = (name, shader) =>
  readerScene(name, 'hint_depth_texture', { backdrop: TURNED_BACKDROP, ...shader });

/** The view depth from a raw depth read, as Godot's documentation linearises it. */
const LINEAR_DEPTH = `float linearDepth(float raw, vec2 uv, mat4 inverseProjection) {
	vec4 view = inverseProjection * vec4(uv * 2.0 - 1.0, raw, 1.0);
	return -view.z / view.w;
}
`;

/** The depth read raw, linearised, fetched, gathered and sized. */
const DEPTH_SCENES = [
  depthScene('spatial-depth-texture', {
    fragment: 'ALBEDO = vec3(texture(buffer, SCREEN_UV).r * 20.0);',
  }),
  depthScene('spatial-depth-texture-linear', {
    functions: LINEAR_DEPTH,
    fragment:
      'ALBEDO = vec3(linearDepth(texture(buffer, SCREEN_UV).r, SCREEN_UV, INV_PROJECTION_MATRIX) / 4.0);',
    rows: ['spatial.fragment.INV_PROJECTION_MATRIX'],
  }),
  depthScene('spatial-depth-texture-behind', {
    functions: LINEAR_DEPTH,
    fragment:
      'float behind = linearDepth(texture(buffer, SCREEN_UV).r, SCREEN_UV, INV_PROJECTION_MATRIX);\n\t' +
      'ALBEDO = vec3(clamp(behind - (-VERTEX.z), 0.0, 1.0), 0.3, 0.5);',
    rows: ['spatial.fragment.INV_PROJECTION_MATRIX', 'spatial.fragment.VERTEX'],
  }),
  depthScene('spatial-depth-texel-fetch', {
    fragment: 'ALBEDO = vec3(texelFetch(buffer, ivec2(FRAGCOORD.xy), 0).r * 20.0);',
    rows: ['spatial.fragment.FRAGCOORD'],
  }),
  depthScene('spatial-depth-texture-gather', {
    fragment: 'ALBEDO = textureGather(buffer, SCREEN_UV + vec2(0.2, 0.0)).xyz * 20.0;',
  }),
  depthScene('spatial-depth-texture-anisotropic', {
    settings: ['filter_linear_mipmap_anisotropic'],
    fragment: 'ALBEDO = vec3(texture(buffer, SCREEN_UV * vec2(0.4, 3.0)).r * 20.0);',
  }),
  depthScene('spatial-depth-texture-anisotropic-two-wraps', {
    settings: ['filter_linear_mipmap_anisotropic', 'repeat_enable'],
    rows: ['repeat_disable'],
    functions: CLAMPED_TWIN('hint_depth_texture'),
    fragment: TWO_WRAPS_READ('.rrr', ' * 20.0'),
  }),
  depthScene('spatial-depth-texture-size', {
    fragment: 'ALBEDO = vec3(vec2(textureSize(buffer, 0)) / 128.0, float(textureQueryLevels(buffer)) / 4.0);',
  }),
];

const PREPASS_ROWS = ['spatial render_mode depth_prepass_alpha', 'spatial.fragment.ALPHA'];

/** Readers in the depth prepass, which find Godot's defaults there, not the last frame's copies. */
const PREPASS_SCENES = [
  depthScene('spatial-depth-texture-prepass', {
    renderModes: ['depth_prepass_alpha'],
    fragment: 'float raw = texture(buffer, SCREEN_UV).r;\n\tALBEDO = vec3(raw * 20.0);\n\tALPHA = raw * 4.0;',
    rows: PREPASS_ROWS,
  }),
  screenScene('spatial-screen-texture-prepass', {
    renderModes: ['depth_prepass_alpha'],
    fragment:
      'vec3 behind = texture(buffer, SCREEN_UV).rgb;\n\tALBEDO = behind.gbr;\n\tALPHA = 1.0 - behind.r;',
    rows: PREPASS_ROWS,
  }),
];

const normalRoughnessScene = (name, shader) =>
  readerScene(name, 'hint_normal_roughness_texture', { backdrop: ROUGH_BACKDROP, ...shader });

/** The backdrop turned, its roughness running across it, so both halves of the buffer show. */
const ROUGH_BACKDROP = {
  object: TURNED_BACKDROP.object,
  source: `shader_type spatial;

void fragment() {
	ALBEDO = vec3(0.5);
	ROUGHNESS = UV.x;
}
`,
};

// Red shows the depth silhouette, green and blue the roughness and normal at that texel.
function cutoutScene(name, mode, cut, row) {
  const scene = normalRoughnessScene(name, {
    settings: ['filter_nearest'],
    functions: 'uniform sampler2D depth : hint_depth_texture, filter_nearest;',
    fragment: `vec4 surface = texture(buffer, SCREEN_UV);
    ALBEDO = vec3(texture(depth, SCREEN_UV).r * 24.0, surface.a, surface.b);`,
    rows: ['hint_depth_texture', 'spatial.fragment.ALPHA', 'spatial.fragment.ROUGHNESS', row],
    backdrop: {
      object: BACKDROP.object,
      source: `shader_type spatial;
render_mode unshaded${mode};

void fragment() {
  ALPHA = step(0.5, fract(UV.x * 5.0));
  ${cut && cut + '\n  '}ROUGHNESS = 0.75;
}
`,
    },
  });
  return { ...scene, sharedDepth: true };
}

// The left half reads roughness. The right shows whether the world kept the same depth for EQUAL.
function fragmentDepthScene(name, target) {
  return {
    ...normalRoughnessScene(name, {
      settings: ['filter_nearest'],
      renderModes: ['cull_disabled'],
      vertex: 'POSITION = vec4(UV.x - 1.0, UV.y * 2.0 - 1.0, 0.75, 1.0);',
      fragment: 'ALBEDO = vec3(texture(buffer, SCREEN_UV).a);',
      rows: [
        'spatial.vertex.POSITION',
        'spatial.vertex.UV',
        'spatial.fragment.ROUGHNESS',
        'spatial.fragment.DEPTH',
      ],
      backdrop: {
        object: BACKDROP.object,
        source: `shader_type spatial;
render_mode unshaded;

void fragment() {
    ALBEDO = vec3(0.1, 0.4, 0.9);
    DEPTH = 0.5;
    ROUGHNESS = 0.3;
}
`,
      },
    }),
    ...target,
  };
}

/** The prepass's normal and roughness, decoded as Godot reads them. */
const NORMAL_ROUGHNESS_SCENES = [
  // A disabled pass provides storage at the view size. Its contents are unspecified.
  {
    ...normalRoughnessScene('spatial-normal-roughness-host-prepass-off-size', {
      fragment:
        'ALBEDO = vec3(vec2(textureSize(buffer, 0)) / 128.0, float(textureQueryLevels(buffer)) / 4.0);',
    }),
    depthPrepass: false,
  },
  fragmentDepthScene('spatial-normal-roughness-host-fragment-depth-shared', { sharedDepth: true }),
  fragmentDepthScene('spatial-normal-roughness-host-fragment-depth-renderbuffer', {}),
  fragmentDepthScene('spatial-normal-roughness-host-fragment-depth-msaa', { msaa: 4 }),
  cutoutScene(
    'spatial-normal-roughness-alpha-scissor',
    '',
    'ALPHA_SCISSOR_THRESHOLD = 0.5;',
    'spatial.fragment.ALPHA_SCISSOR_THRESHOLD'
  ),
  cutoutScene(
    'spatial-normal-roughness-depth-prepass-alpha',
    ', depth_prepass_alpha',
    '',
    'spatial render_mode depth_prepass_alpha'
  ),
  normalRoughnessScene('spatial-normal-roughness-texture', {
    fragment: 'ALBEDO = texture(buffer, SCREEN_UV).xyz * 0.5 + 0.5;',
  }),
  normalRoughnessScene('spatial-normal-roughness-texture-roughness', {
    fragment: 'ALBEDO = vec3(texture(buffer, SCREEN_UV).w);',
  }),
  // Only the right half has steep changes in the normal. Both halves must show the same roughness.
  {
    ...normalRoughnessScene('spatial-normal-roughness-prepass-limiter', {
      backdrop: {
        object: { ...BACKDROP.object, scale: [5, 5, 1] },
        source: `shader_type spatial;

void fragment() {
	float slope = 2.0 * mod(floor(FRAGCOORD.x), 2.0) - 1.0;
	NORMAL = normalize(vec3(FRAGCOORD.x < VIEWPORT_SIZE.x * 0.5 ? 0.0 : slope, 0.0, 1.0));
	ROUGHNESS = FRAGCOORD.y < VIEWPORT_SIZE.y * 0.5 ? 0.2 : 0.6;
}
`,
      },
      settings: ['filter_nearest'],
      fragment: 'ALBEDO = vec3(texture(buffer, SCREEN_UV).w);',
      rows: ['spatial.fragment.NORMAL', 'spatial.fragment.ROUGHNESS'],
    }),
    object: { ...READER, scale: [4, 4, 1] },
  },
  normalRoughnessScene('spatial-normal-roughness-texel-fetch', {
    fragment:
      'vec4 read = texelFetch(buffer, ivec2(FRAGCOORD.xy), 0);\n\tALBEDO = vec3(read.xy * 0.5 + 0.5, read.w);',
    rows: ['spatial.fragment.FRAGCOORD'],
  }),
  normalRoughnessScene('spatial-normal-roughness-texture-minified', {
    settings: ['filter_linear'],
    fragment: 'ALBEDO = texture(buffer, SCREEN_UV * vec2(3.0, 0.4)).xyz * 0.5 + 0.5;',
  }),
  normalRoughnessScene('spatial-normal-roughness-texture-anisotropic', {
    settings: ['filter_linear_mipmap_anisotropic'],
    fragment: 'ALBEDO = texture(buffer, SCREEN_UV * vec2(3.0, 0.4)).xyz * 0.5 + 0.5;',
  }),
  normalRoughnessScene('spatial-normal-roughness-texture-anisotropic-two-wraps', {
    settings: ['filter_linear_mipmap_anisotropic', 'repeat_enable'],
    rows: ['repeat_disable'],
    functions: CLAMPED_TWIN('hint_normal_roughness_texture'),
    fragment: TWO_WRAPS_READ('.xyz', ' * 0.5 + 0.5'),
  }),
  {
    // A see-through reader over the view shows every stored normal, the backdrop's off the diagonal.
    ...normalRoughnessScene('spatial-normal-roughness-texture-normals', {
      fragment: 'ALBEDO = texelFetch(buffer, ivec2(FRAGCOORD.xy), 0).xyz;\n\tALPHA = 1.0;',
      backdrop: { ...ROUGH_BACKDROP, object: { ...TURNED_BACKDROP.object, rotation: [25, -65, 0] } },
    }),
    object: { ...READER, scale: [6, 6, 1] },
  },
  normalRoughnessScene('spatial-normal-roughness-texture-size', {
    fragment: 'ALBEDO = vec3(vec2(textureSize(buffer, 0)) / 128.0, float(textureQueryLevels(buffer)) / 4.0);',
  }),
];

/** A lit reader that adds the blurred screen behind it in `light()`, under one sun. */
const LIT_SCREEN_SCENE = {
  ...screenScene('spatial-screen-texture-light', { fragment: '' }),
  source: `shader_type spatial;

uniform sampler2D buffer : hint_screen_texture, filter_linear_mipmap;

void fragment() {
	ALBEDO = vec3(0.3);
}

void light() {
	DIFFUSE_LIGHT += textureLod(buffer, SCREEN_UV, 2.0).rgb * ATTENUATION * LIGHT_COLOR / PI;
}
`,
  lights: [{ type: 'DirectionalLight3D', rotation: [-40, 20, 0], properties: {} }],
  rows: [
    'hint_screen_texture',
    'filter_linear_mipmap',
    'spatial.light.SCREEN_UV',
    'spatial.light.DIFFUSE_LIGHT',
  ],
};

/** The copies of a multisampled frame, which resolve as they copy. */
const MULTISAMPLED_SCENES = [
  {
    ...normalRoughnessScene('spatial-normal-roughness-msaa-coverage', {
      settings: ['filter_nearest'],
      renderModes: ['cull_disabled'],
      vertex: 'POSITION = vec4(UV * 2.0 - 1.0, 0.75, 1.0);',
      fragment: 'ALBEDO = vec3(texture(buffer, SCREEN_UV).a);',
      rows: ['spatial.vertex.POSITION', 'spatial.vertex.UV', 'spatial.fragment.ROUGHNESS'],
      // Each far edge covers one of four samples but misses the pixel centre.
      backdrop: {
        object: BACKDROP.object,
        source: `shader_type spatial;
render_mode unshaded, cull_disabled;

void vertex() {
  POSITION = vec4(UV * (1.0 + 0.25 / 32.0) - 1.0, 0.25, 1.0);
}

void fragment() {
  ROUGHNESS = 0.8;
}
`,
      },
    }),
    msaa: 4,
  },
  {
    ...screenScene('spatial-screen-texture-msaa', {
      settings: ['filter_linear_mipmap'],
      fragment: 'ALBEDO = textureLod(buffer, SCREEN_UV, 1.0).rgb;',
    }),
    msaa: 4,
    // The reader's silhouette resolves apart from Godot's under msaa, as in a scene with no copy.
    knownPixels: 1,
  },
  {
    ...depthScene('spatial-depth-texture-msaa', {
      fragment: 'ALBEDO = vec3(texture(buffer, SCREEN_UV).r * 20.0);',
    }),
    msaa: 4,
    // The silhouettes resolve apart from Godot's, and the copy takes one depth sample where Godot averages.
    knownPixels: 53,
  },
];

export const BACK_BUFFER_SCENES = [
  ...SCREEN_SCENES,
  ...DEPTH_SCENES,
  ...PREPASS_SCENES,
  ...NORMAL_ROUGHNESS_SCENES,
  LIT_SCREEN_SCENE,
  ...MULTISAMPLED_SCENES,
];
