import { image, patternBytes, patternFloats, SHADER, zeroBuffer } from './caseResources.mjs';

const FEW_ULPS = { ulps: 4, absolute: 1e-6 };

/** One program of one image type, run on the CPU workers. */
function imageCase(name, body, { groups, resources, compare, expectedPath }) {
  return {
    name,
    expectedPath,
    files: { [SHADER]: `#[compute]\n#version 450\n${body}` },
    shader: SHADER,
    resources,
    dispatches: [{ groups }],
    compare,
  };
}

/** A store of each texel's own coordinate code, after a read of its bytes, in each image type. */
function imageTypeCase(name, { declaration, local, texel, code, size, resource, groups = [1, 1, 1] }) {
  return imageCase(
    `image types: load, store and size of ${name}`,
    `layout(local_size_x = ${local[0]}, local_size_y = ${local[1]}, local_size_z = ${local[2]}) in;
layout(set = 0, binding = 0, std430) buffer Results { float values[]; } result;
layout(set = 0, binding = 1, r32f) uniform ${declaration};
void main() {
  uint at = gl_LocalInvocationIndex;
  result.values[at] = imageLoad(source, ${texel}).r;
  imageStore(source, ${texel}, vec4(${code}));
  if (at == 0u) result.values[${local[0] * local[1] * local[2]}] = ${size};
}
`,
    {
      groups,
      resources: [zeroBuffer(0, 0, (local[0] * local[1] * local[2] + 1) * 4), resource],
      compare: { '0:0': FEW_ULPS, '0:1': FEW_ULPS },
      expectedPath: 'cpu workers',
    }
  );
}

const R32F = 'DATA_FORMAT_R32_SFLOAT';

/** An r32f image of `width` by `height` by `depth` texels in Godot's texture type `dimension`. */
const typedImage = (dimension, width, height, depth) => ({
  ...image(1, R32F, width, height, patternFloats(width * height * depth)),
  depth,
  dimension,
});

export const IMAGE_TYPE_CASES = [
  imageTypeCase('an image1D', {
    declaration: 'image1D source',
    local: [4, 1, 1],
    texel: 'int(gl_LocalInvocationID.x)',
    code: 'float(gl_LocalInvocationID.x) + 0.5',
    size: 'float(imageSize(source))',
    resource: typedImage('1d', 4, 1, 1),
  }),
  imageTypeCase('an image1DArray', {
    declaration: 'image1DArray source',
    local: [4, 3, 1],
    texel: 'ivec2(gl_LocalInvocationID.xy)',
    code: 'float(gl_LocalInvocationID.x * 10u + gl_LocalInvocationID.y)',
    size: 'float(imageSize(source).x * 10 + imageSize(source).y)',
    resource: typedImage('1d array', 4, 1, 3),
  }),
  imageTypeCase('an imageCube', {
    declaration: 'imageCube source',
    local: [2, 2, 6],
    texel: 'ivec3(gl_LocalInvocationID)',
    code: 'float(gl_LocalInvocationIndex) + 0.25',
    size: 'float(imageSize(source).x * 10 + imageSize(source).y)',
    resource: typedImage('cube', 2, 2, 6),
  }),
  imageTypeCase('an imageCubeArray', {
    declaration: 'imageCubeArray source',
    local: [2, 2, 12],
    texel: 'ivec3(gl_LocalInvocationID)',
    code: 'float(gl_LocalInvocationIndex) + 0.75',
    size: 'float(imageSize(source).x * 100 + imageSize(source).y * 10 + imageSize(source).z)',
    resource: typedImage('cube array', 2, 2, 12),
  }),
  imageTypeCase('an image2DRect', {
    declaration: 'image2DRect source',
    local: [2, 2, 1],
    texel: 'ivec2(gl_LocalInvocationID.xy)',
    code: 'float(gl_LocalInvocationIndex) + 0.5',
    size: 'float(imageSize(source).x * 10 + imageSize(source).y)',
    resource: typedImage('2d', 2, 2, 1),
  }),
  imageTypeCase('an image2DMS, sample 2', {
    declaration: 'image2DMS source',
    local: [2, 2, 1],
    texel: 'ivec2(gl_LocalInvocationID.xy), 2',
    code: 'float(gl_LocalInvocationIndex) + 0.5',
    size: 'float(imageSamples(source) * 100 + imageSize(source).x * 10 + imageSize(source).y)',
    resource: { ...typedImage('2d', 2, 2, 4), depth: 1, samples: 4 },
  }),
  imageTypeCase('an image2DMSArray, sample 3', {
    declaration: 'image2DMSArray source',
    local: [2, 2, 2],
    texel: 'ivec3(gl_LocalInvocationID), 3',
    code: 'float(gl_LocalInvocationIndex) + 0.5',
    size: 'float(imageSamples(source) * 1000 + imageSize(source).x * 100 + imageSize(source).y * 10 + imageSize(source).z)',
    resource: { ...typedImage('2d array', 2, 2, 8), depth: 2, samples: 4 },
  }),
  imageCase(
    'image types: an atomic add on a uimageCube and a uimage1DArray',
    `layout(local_size_x = 2, local_size_y = 2, local_size_z = 6) in;
layout(set = 0, binding = 0, std430) buffer Results { uint values[]; } result;
layout(set = 0, binding = 1, r32ui) uniform uimageCube faces;
layout(set = 0, binding = 2, r32ui) uniform uimage1DArray lines;
void main() {
  ivec3 texel = ivec3(gl_LocalInvocationID);
  result.values[gl_LocalInvocationIndex] = imageAtomicAdd(faces, texel, gl_LocalInvocationIndex + 1u);
  imageAtomicAdd(lines, ivec2(texel.x, texel.z), 1u);
}
`,
    {
      groups: [1, 1, 1],
      resources: [
        zeroBuffer(0, 0, 24 * 4),
        { ...image(1, 'DATA_FORMAT_R32_UINT', 2, 2, patternBytes(24 * 4)), depth: 6, dimension: 'cube' },
        { ...image(2, 'DATA_FORMAT_R32_UINT', 2, 1, patternBytes(12 * 4)), depth: 6, dimension: '1d array' },
      ],
      expectedPath: 'cpu workers',
    }
  ),
  imageCase(
    'image types: an atomic add on sample 1 of a uimage2DMS',
    `layout(local_size_x = 2, local_size_y = 2) in;
layout(set = 0, binding = 0, std430) buffer Results { uint values[]; } result;
layout(set = 0, binding = 1, r32ui) uniform uimage2DMS source;
void main() {
  ivec2 texel = ivec2(gl_LocalInvocationID.xy);
  uint before = imageAtomicAdd(source, texel, 1, 5u);
  result.values[gl_LocalInvocationIndex * 2u] = before;
  result.values[gl_LocalInvocationIndex * 2u + 1u] = imageLoad(source, texel, 1).r;
}
`,
    {
      groups: [1, 1, 1],
      resources: [
        zeroBuffer(0, 0, 8 * 4),
        { ...image(1, 'DATA_FORMAT_R32_UINT', 2, 2, patternBytes(2 * 2 * 4 * 4)), samples: 4 },
      ],
      expectedPath: 'cpu workers',
    }
  ),
  imageTypeCase('an image1D given 3 rows, which Godot sizes as one', {
    declaration: 'image1D source',
    local: [4, 1, 1],
    texel: 'int(gl_LocalInvocationID.x)',
    code: 'float(gl_LocalInvocationID.x) + 0.5',
    size: 'float(imageSize(source))',
    resource: { ...typedImage('1d', 4, 1, 1), height: 3 },
  }),
  imageTypeCase('an image1DArray given 3 rows, which Godot sizes as one', {
    declaration: 'image1DArray source',
    local: [4, 2, 1],
    texel: 'ivec2(gl_LocalInvocationID.xy)',
    code: 'float(gl_LocalInvocationID.x * 10u + gl_LocalInvocationID.y)',
    size: 'float(imageSize(source).x * 10 + imageSize(source).y)',
    resource: { ...typedImage('1d array', 4, 1, 2), height: 3 },
  }),
  imageTypeCase('an image2D given 3 layers, which Godot sizes as one', {
    declaration: 'image2D source',
    local: [2, 2, 1],
    texel: 'ivec2(gl_LocalInvocationID.xy)',
    code: 'float(gl_LocalInvocationIndex) + 0.5',
    size: 'float(imageSize(source).x * 10 + imageSize(source).y)',
    resource: { ...typedImage('2d', 2, 2, 1), depth: 3 },
  }),
  imageCase(
    'image types: a sampler1D through each 1D read and query the port runs',
    `layout(local_size_x = 4) in;
layout(set = 0, binding = 0, std430) buffer Results { float values[]; } result;
layout(set = 0, binding = 1) uniform sampler1D source;
void main() {
  int x = int(gl_LocalInvocationID.x);
  float at = (float(x) + 0.5) / 4.0;
  int o = x * 4;
  result.values[o] = texelFetch(source, x, 0).r;
  result.values[o + 1] = texture(source, at).r;
  result.values[o + 2] = textureLod(source, at, 0.5).r;
  result.values[o + 3] = textureLodOffset(source, at, 0.0, -1).r;
  if (x == 0) result.values[16] = float(textureSize(source, 0));
}
`,
    {
      groups: [1, 1, 1],
      resources: [
        zeroBuffer(0, 0, 17 * 4),
        { ...image(1, R32F, 4, 1, patternFloats(4), 'sampled texture'), dimension: '1d' },
      ],
      compare: { '0:0': FEW_ULPS },
      expectedPath: 'cpu workers',
    }
  ),
  imageCase(
    'image types: a samplerCube and a samplerCubeArray read and gather the face a direction picks',
    `layout(local_size_x = 16) in;
layout(set = 0, binding = 0, std430) buffer Results { vec4 values[]; } result;
layout(set = 0, binding = 1) uniform samplerCube faces;
layout(set = 0, binding = 2) uniform samplerCubeArray cubes;
const vec3 DIRECTIONS[8] = vec3[8](vec3(1.0, 0.2, -0.3), vec3(-1.0, 0.4, 0.1), vec3(0.3, 1.0, 0.2),
  vec3(-0.1, -1.0, 0.45), vec3(0.2, -0.35, 1.0), vec3(-0.4, 0.3, -1.0), vec3(0.6, 0.5, -0.9),
  vec3(-0.9, 0.55, -0.3));
void main() {
  uint at = gl_LocalInvocationIndex;
  vec3 direction = DIRECTIONS[at & 7u] * (at < 8u ? 1.0 : 2.5);
  result.values[at * 4u] = texture(faces, direction);
  result.values[at * 4u + 1u] = textureLod(cubes, vec4(direction, float(at >> 3u)), 0.0);
  result.values[at * 4u + 2u] = textureGather(faces, direction, 0);
  result.values[at * 4u + 3u] = vec4(textureSize(faces, 0), textureSize(cubes, 0).xz);
}
`,
    {
      groups: [1, 1, 1],
      resources: [
        zeroBuffer(0, 0, 16 * 4 * 16),
        { ...image(1, R32F, 4, 4, patternFloats(4 * 4 * 6), 'sampled texture'), depth: 6, dimension: 'cube' },
        {
          ...image(2, R32F, 4, 4, patternFloats(4 * 4 * 12), 'sampled texture'),
          depth: 12,
          dimension: 'cube array',
        },
      ],
      compare: { '0:0': FEW_ULPS },
      expectedPath: 'cpu workers',
    }
  ),
  imageCase(
    'image types: a linear samplerCube reads and gathers across face edges and corners',
    `layout(local_size_x = 8) in;
layout(set = 0, binding = 0, std430) buffer Results { vec4 values[]; } result;
layout(set = 0, binding = 1) uniform samplerCube faces;
const vec3 DIRECTIONS[8] = vec3[8](vec3(1.0, 0.95, 0.2), vec3(-1.0, -0.2, 0.96), vec3(0.3, 1.0, -0.97),
  vec3(-0.94, -1.0, 0.1), vec3(0.97, -0.4, 1.0), vec3(-0.1, 0.93, -1.0), vec3(1.0, 0.95, 0.93),
  vec3(-0.96, -0.94, -1.0));
void main() {
  uint at = gl_LocalInvocationIndex;
  result.values[at * 2u] = texture(faces, DIRECTIONS[at]);
  result.values[at * 2u + 1u] = textureGather(faces, DIRECTIONS[at], 0);
}
`,
    {
      groups: [1, 1, 1],
      resources: [
        zeroBuffer(0, 0, 16 * 16),
        {
          ...image(1, R32F, 4, 4, patternFloats(4 * 4 * 6), 'sampled texture'),
          depth: 6,
          dimension: 'cube',
          sampler: { filter: 'linear', repeat: 'repeat' },
        },
      ],
      compare: { '0:0': FEW_ULPS },
      expectedPath: 'cpu workers',
    }
  ),
];
