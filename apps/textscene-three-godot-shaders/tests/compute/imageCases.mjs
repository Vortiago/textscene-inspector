import { floatsHex } from './caseResources.mjs';

const SHADER = 'shader.glsl';

/** One image program, its images and one dispatch; `pathWithGpu` is the path picked with WebGL2 offered. */
function imageCase(name, body, { groups, resources, compare, pathWithGpu = 'webgl2' }) {
  return {
    name,
    pathWithGpu,
    files: { [SHADER]: `#[compute]\n#version 450\n${body}` },
    shader: SHADER,
    resources,
    dispatches: [{ groups }],
    compare,
  };
}

const image = (binding, format, width, height, bytes, type = 'image') => ({
  set: 0,
  binding,
  type,
  format,
  width,
  height,
  bytes,
});

/** Bytes that differ from texel to texel and channel to channel, so a misplaced texel shows. */
const patternBytes = (count) =>
  Buffer.from(Array.from({ length: count }, (_, index) => (index * 37 + 11) & 255)).toString('hex');

const patternFloats = (count) =>
  floatsHex(Array.from({ length: count }, (_, index) => ((index * 7) % 23) / 8 - 1));

/** 8-bit and half-float channels may round either way on a device; floats by a few ULPs. */
const ROUNDED = { steps: 1 };
const HALF_ROUNDED = { steps: 1, bytes: 2 };
const FEW_ULPS = { ulps: 4, absolute: 1e-6 };

/** Image-only programs, which the existing WebGL2 passes run whole, so both paths meet Godot here. */
export const IMAGE_CASES = [
  imageCase(
    'image filter: a sampled texture and a readonly float image into rgba8',
    `layout(local_size_x = 8, local_size_y = 8) in;
layout(set = 0, binding = 0, rgba8) uniform restrict writeonly image2D dest;
layout(set = 0, binding = 1) uniform sampler2D source;
layout(set = 0, binding = 2, r32f) uniform restrict readonly image2D depth;
void main() {
  ivec2 texel = ivec2(gl_GlobalInvocationID.xy);
  vec4 colour = texelFetch(source, texel, 0) * 0.5 + imageLoad(depth, texel).r * 0.25;
  imageStore(dest, texel, vec4(colour.rgb, 1.0 - colour.a));
}
`,
    {
      groups: [2, 2, 1],
      resources: [
        image(0, 'DATA_FORMAT_R8G8B8A8_UNORM', 16, 16, '00'.repeat(16 * 16 * 4)),
        image(1, 'DATA_FORMAT_R8G8B8A8_UNORM', 16, 16, patternBytes(16 * 16 * 4), 'sampled texture'),
        image(
          2,
          'DATA_FORMAT_R32_SFLOAT',
          16,
          16,
          floatsHex(Array.from({ length: 256 }, (_, index) => (index % 5) / 4))
        ),
      ],
      compare: { '0:0': ROUNDED },
    }
  ),
  imageCase(
    'image bounds: an rgba16f gradient over an image smaller than its groups',
    `layout(local_size_x = 8, local_size_y = 8) in;
layout(set = 0, binding = 0, rgba16f) uniform restrict writeonly image2D gradient;
void main() {
  ivec2 texel = ivec2(gl_GlobalInvocationID.xy);
  ivec2 size = imageSize(gradient);
  if (any(greaterThanEqual(texel, size))) return;
  vec2 uv = (vec2(texel) + 0.5) / vec2(size);
  imageStore(gradient, texel, vec4(uv, uv.x * uv.y, sin(uv.x * 6.0) * 4.0));
}
`,
    {
      groups: [2, 2, 1],
      resources: [image(0, 'DATA_FORMAT_R16G16B16A16_SFLOAT', 12, 10, '00'.repeat(12 * 10 * 8))],
      compare: { '0:0': HALF_ROUNDED },
      pathWithGpu: 'cpu workers',
    }
  ),
  imageCase(
    'image read and write: an rgba32f image scaled in place',
    `layout(local_size_x = 4, local_size_y = 4) in;
layout(set = 0, binding = 0, rgba32f) uniform restrict image2D values;
void main() {
  ivec2 texel = ivec2(gl_GlobalInvocationID.xy);
  vec4 before = imageLoad(values, texel);
  imageStore(values, texel, before * vec4(2.0, -1.0, 0.5, 1.0) + float(texel.x - texel.y));
}
`,
    {
      groups: [2, 2, 1],
      resources: [image(0, 'DATA_FORMAT_R32G32B32A32_SFLOAT', 8, 8, patternFloats(8 * 8 * 4))],
      compare: { '0:0': FEW_ULPS },
    }
  ),
  imageCase(
    'image through shared memory: each group mirrors its texels after a barrier',
    `layout(local_size_x = 4, local_size_y = 4) in;
layout(set = 0, binding = 0, rgba32f) uniform restrict writeonly image2D mirrored;
layout(set = 0, binding = 1) uniform sampler2D source;
shared vec4 tile[16];
void main() {
  ivec2 texel = ivec2(gl_GlobalInvocationID.xy);
  uint local = gl_LocalInvocationIndex;
  tile[local] = texelFetch(source, texel, 0);
  barrier();
  imageStore(mirrored, texel, tile[15u - local]);
}
`,
    {
      groups: [2, 2, 1],
      resources: [
        image(0, 'DATA_FORMAT_R32G32B32A32_SFLOAT', 8, 8, '00'.repeat(8 * 8 * 16)),
        image(1, 'DATA_FORMAT_R32G32B32A32_SFLOAT', 8, 8, patternFloats(8 * 8 * 4), 'sampled texture'),
      ],
      compare: { '0:0': FEW_ULPS },
    }
  ),
];
