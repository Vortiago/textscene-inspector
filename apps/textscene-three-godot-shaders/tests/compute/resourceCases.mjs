import { floatsHex, image, patternFloats, SHADER, zeroBuffer } from './caseResources.mjs';

const FLOAT4 = 'DATA_FORMAT_R32G32B32A32_SFLOAT';

/** A program that writes floats to a buffer at binding 0 from the resources at later bindings. */
function resourceCase(name, body, { resources, words, groups = [1, 1, 1], compare, pushConstant }) {
  return {
    name,
    files: { [SHADER]: `#[compute]\n#version 450\n${body}` },
    shader: SHADER,
    resources: [zeroBuffer(0, 0, words * 4), ...resources],
    dispatches: [{ groups, ...(pushConstant ? { pushConstant } : {}) }],
    ...(compare ? { compare } : {}),
  };
}

/** A linear filter's weights may round in the last place on a device. */
const FILTERED = { '0:0': { ulps: 4 } };

const RESULTS = 'layout(set = 0, binding = 0, std430) buffer Results { float values[]; } result;\n';

/** Resource forms Godot's own compute templates use, on the CPU path. */
export const RESOURCE_CASES = [
  resourceCase(
    'sampler argument: a function reads the texture its caller passes, through a second function',
    `layout(local_size_x = 4, local_size_y = 4) in;
${RESULTS}layout(set = 0, binding = 1) uniform sampler2D first;
layout(set = 0, binding = 2) uniform sampler2D second;
float red(sampler2D source, ivec2 texel) { return texelFetch(source, texel, 0).r; }
float both(sampler2D a, sampler2D b, ivec2 texel) { return red(a, texel) * 10.0 + red(b, texel); }
void main() {
  ivec2 texel = ivec2(gl_LocalInvocationID.xy);
  result.values[gl_LocalInvocationIndex] = both(first, second, texel) + both(second, first, texel) * 100.0;
}
`,
    {
      resources: [
        image(1, FLOAT4, 4, 4, patternFloats(64), 'sampled texture'),
        image(2, FLOAT4, 4, 4, patternFloats(80).slice(128), 'sampled texture'),
      ],
      words: 16,
    }
  ),
  resourceCase(
    'texture and samplers apart: one texture read through a nearest and a linear repeating sampler',
    `layout(local_size_x = 4, local_size_y = 4) in;
${RESULTS}layout(set = 0, binding = 1) uniform texture2D colours;
layout(set = 0, binding = 2) uniform sampler nearest;
layout(set = 0, binding = 3) uniform sampler smooth_wrap;
vec4 read(texture2D source, sampler how, vec2 uv) { return textureLod(sampler2D(source, how), uv, 0.0); }
void main() {
  vec2 uv = (vec2(gl_LocalInvocationID.xy) + vec2(0.3, 0.7)) / 3.0;
  vec4 near = read(colours, nearest, uv);
  vec4 smooth_value = texture(sampler2D(colours, smooth_wrap), uv);
  vec4 fetched = texelFetch(sampler2D(colours, nearest), ivec2(gl_LocalInvocationID.xy), 0);
  result.values[gl_LocalInvocationIndex] = near.r + smooth_value.g * 10.0 + fetched.b * 100.0;
}
`,
    {
      resources: [
        image(1, FLOAT4, 4, 4, patternFloats(64), 'texture'),
        { set: 0, binding: 2, type: 'sampler', sampler: { filter: 'nearest', repeat: 'clamp' } },
        { set: 0, binding: 3, type: 'sampler', sampler: { filter: 'linear', repeat: 'repeat' } },
      ],
      words: 16,
      compare: FILTERED,
    }
  ),
  resourceCase(
    'texture and samplers apart: a constructed sampler passed to a function, through a second function',
    `layout(local_size_x = 4, local_size_y = 4) in;
${RESULTS}layout(set = 0, binding = 1) uniform texture2D colours;
layout(set = 0, binding = 2) uniform sampler nearest;
layout(set = 0, binding = 3) uniform sampler smooth_wrap;
vec4 sampled(sampler2D source, vec2 uv) { return textureLod(source, uv, 0.0); }
vec4 twice(sampler2D source, vec2 uv) { return sampled(source, uv) + sampled(source, uv * 0.5); }
void main() {
  vec2 uv = (vec2(gl_LocalInvocationID.xy) + vec2(0.3, 0.7)) / 3.0;
  vec4 near = sampled(sampler2D(colours, nearest), uv);
  vec4 smooth_value = twice(sampler2D(colours, smooth_wrap), uv);
  result.values[gl_LocalInvocationIndex] = near.r + smooth_value.g * 10.0;
}
`,
    {
      resources: [
        image(1, FLOAT4, 4, 4, patternFloats(64), 'texture'),
        { set: 0, binding: 2, type: 'sampler', sampler: { filter: 'nearest', repeat: 'clamp' } },
        { set: 0, binding: 3, type: 'sampler', sampler: { filter: 'linear', repeat: 'repeat' } },
      ],
      words: 16,
      compare: FILTERED,
    }
  ),
  resourceCase(
    'texture offsets and gathers: textureLodOffset and textureGather on a texture and an array texture',
    `layout(local_size_x = 4, local_size_y = 4) in;
${RESULTS}layout(set = 0, binding = 1) uniform sampler2D flat_colours;
layout(set = 0, binding = 2) uniform sampler2DArray layers;
void main() {
  vec2 uv = (vec2(gl_LocalInvocationID.xy) + vec2(0.25, 0.75)) / 4.0;
  vec4 shifted = textureLodOffset(flat_colours, uv, 0.0, ivec2(1, -1));
  vec4 layered = textureLodOffset(layers, vec3(uv, 1.0), 0.0, ivec2(-1, 2));
  vec4 reds = textureGather(flat_colours, uv);
  vec4 blues = textureGather(layers, vec3(uv, 1.0), 2);
  result.values[gl_LocalInvocationIndex * 4u] = shifted.r + shifted.a * 10.0;
  result.values[gl_LocalInvocationIndex * 4u + 1u] = layered.g + layered.b * 10.0;
  result.values[gl_LocalInvocationIndex * 4u + 2u] = dot(reds, vec4(1.0, 10.0, 100.0, 1000.0));
  result.values[gl_LocalInvocationIndex * 4u + 3u] = dot(blues, vec4(1.0, 10.0, 100.0, 1000.0));
}
`,
    {
      resources: [
        image(1, FLOAT4, 4, 4, patternFloats(64), 'sampled texture'),
        {
          ...image(2, FLOAT4, 4, 4, patternFloats(160).slice(256), 'sampled texture'),
          depth: 2,
          dimension: '2d array',
        },
      ],
      words: 64,
      compare: FILTERED,
    }
  ),
  resourceCase(
    'a writeonly image with no format, which stores in the bound image format',
    `layout(local_size_x = 4, local_size_y = 4) in;
${RESULTS}layout(set = 0, binding = 1) uniform restrict writeonly image2D dest;
void main() {
  ivec2 texel = ivec2(gl_LocalInvocationID.xy);
  imageStore(dest, texel, vec4(vec2(texel) / 4.0, 0.5, 1.0));
  result.values[gl_LocalInvocationIndex] = 1.0;
}
`,
    { resources: [image(1, 'DATA_FORMAT_R16G16B16A16_SFLOAT', 4, 4, '00'.repeat(4 * 4 * 8))], words: 16 }
  ),
  resourceCase(
    'a readable image with no format',
    `layout(local_size_x = 1) in;
${RESULTS}layout(set = 0, binding = 1) uniform restrict image2D values;
void main() { result.values[0] = imageLoad(values, ivec2(0)).r; }
`,
    { resources: [], words: 1 }
  ),
  resourceCase(
    'arrays of textures and images: an element picked by a push constant and by a loop',
    `layout(local_size_x = 2, local_size_y = 2) in;
${RESULTS}layout(set = 0, binding = 1) uniform texture2D cascades[3];
layout(set = 0, binding = 2) uniform sampler nearest;
layout(r32f, set = 0, binding = 3) uniform restrict image2D layers[2];
layout(push_constant, std430) uniform Params { uint pick; uint pad[3]; } params;
void main() {
  ivec2 texel = ivec2(gl_LocalInvocationID.xy);
  vec2 uv = (vec2(texel) + 0.5) / 2.0;
  float sum = 0.0;
  for (int i = 0; i < 3; i++) sum += texture(sampler2D(cascades[i], nearest), uv).r * float(i + 1);
  float picked = texelFetch(sampler2D(cascades[params.pick], nearest), texel, 0).g;
  imageStore(layers[params.pick % 2u], texel, vec4(imageLoad(layers[0], texel).r + sum));
  result.values[gl_LocalInvocationIndex] = sum * 10.0 + picked;
}
`,
    {
      resources: [
        {
          set: 0,
          binding: 1,
          type: 'texture',
          elements: [0, 1, 2].map((element) => ({
            width: 2,
            height: 2,
            format: FLOAT4,
            bytes: patternFloats(16 + element * 4).slice(element * 32),
          })),
        },
        { set: 0, binding: 2, type: 'sampler', sampler: { filter: 'nearest', repeat: 'clamp' } },
        {
          set: 0,
          binding: 3,
          type: 'image',
          elements: [0, 1].map((element) => ({
            width: 2,
            height: 2,
            format: 'DATA_FORMAT_R32_SFLOAT',
            bytes: patternFloats(4 + element).slice(element * 8),
          })),
        },
      ],
      words: 4,
      pushConstant: '01000000000000000000000000000000',
    }
  ),
  resourceCase(
    'NaN and infinities stored into normalised images',
    `layout(local_size_x = 1) in;
${RESULTS}layout(rgba8, set = 0, binding = 1) uniform restrict writeonly image2D unorm8;
layout(rgba16, set = 0, binding = 2) uniform restrict writeonly image2D unorm16;
layout(rgba8_snorm, set = 0, binding = 3) uniform restrict writeonly image2D snorm8;
void main() {
  float zero = result.values[0];
  vec4 special = vec4(zero / zero, 1.0 / zero, -1.0 / zero, -(zero / zero));
  imageStore(unorm8, ivec2(0), special);
  imageStore(unorm16, ivec2(0), special);
  imageStore(snorm8, ivec2(0), special);
  result.values[0] = 1.0;
}
`,
    {
      resources: [
        image(1, 'DATA_FORMAT_R8G8B8A8_UNORM', 1, 1, '00'.repeat(4)),
        image(2, 'DATA_FORMAT_R16G16B16A16_UNORM', 1, 1, '00'.repeat(8)),
        image(3, 'DATA_FORMAT_R8G8B8A8_SNORM', 1, 1, '00'.repeat(4)),
      ],
      words: 1,
    }
  ),
  resourceCase(
    'sampler argument: elements of a texture array passed to a function, by a constant and a variable index',
    `layout(local_size_x = 1) in;
${RESULTS}layout(set = 0, binding = 1) uniform sampler2D textures[2];
float red(sampler2D source) { return texelFetch(source, ivec2(0), 0).r; }
void main() {
  int i = 1;
  result.values[0] = red(textures[0]) * 10.0 + red(textures[i]);
}
`,
    {
      resources: [
        {
          set: 0,
          binding: 1,
          type: 'sampled texture',
          sampler: { filter: 'nearest', repeat: 'clamp' },
          elements: [3, 5].map((value) => ({
            width: 1,
            height: 1,
            format: 'DATA_FORMAT_R32_SFLOAT',
            bytes: floatsHex([value]),
          })),
        },
      ],
      words: 1,
    }
  ),
  resourceCase(
    'sampler argument: textureSize of the texture array element chosen before its lod steps the index',
    `layout(local_size_x = 1) in;
${RESULTS}layout(set = 0, binding = 1) uniform sampler2D textures[2];
void main() {
  int i = 0;
  result.values[0] = float(textureSize(textures[i], i++ * 0).x);
}
`,
    {
      resources: [
        {
          set: 0,
          binding: 1,
          type: 'sampled texture',
          sampler: { filter: 'nearest', repeat: 'clamp' },
          elements: [1, 2].map((width) => ({
            width,
            height: 1,
            format: 'DATA_FORMAT_R32_SFLOAT',
            bytes: floatsHex(new Array(width).fill(0)),
          })),
        },
      ],
      words: 1,
    }
  ),
  resourceCase(
    'buffer binding: the first of two buffers at one binding',
    `layout(local_size_x = 1) in;
${RESULTS}layout(set = 0, binding = 1, std430) readonly buffer Source { float value; } source;
void main() {
  result.values[0] = source.value;
}
`,
    {
      resources: [
        { set: 0, binding: 1, type: 'storage buffer', bytes: floatsHex([3]) },
        { set: 0, binding: 1, type: 'storage buffer', bytes: floatsHex([5]) },
      ],
      words: 1,
    }
  ),
];
