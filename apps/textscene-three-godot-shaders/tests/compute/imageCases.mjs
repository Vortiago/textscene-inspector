import { floatsHex, image, patternBytes, patternFloats, SHADER, zeroBuffer } from './caseResources.mjs';

/** One image program, its images and one dispatch; `expectedPath` is the path picked with WebGL2 offered. */
function imageCase(name, body, { groups, resources, compare, expectedPath = 'webgl2' }) {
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

const FLOAT4 = 'DATA_FORMAT_R32G32B32A32_SFLOAT';

/** 8-bit and half-float channels may round either way on a device; floats by a few ULPs. */
const ROUNDED = { steps: 1 };
const HALF_ROUNDED = { steps: 1, bytes: 2 };
const FEW_ULPS = { ulps: 4, absolute: 1e-6 };

/** A helper that reads the invocation, called from one statement form of `main`, which stores `v`. */
function spliceCase(form, main, expectedPath = 'webgl2') {
  return imageCase(
    `image spliced helper: ${form}`,
    `layout(local_size_x = 1) in;
layout(set = 0, binding = 0, rgba32f) uniform restrict writeonly image2D spliced;
int n = 0;
int id() { n++; return int(gl_GlobalInvocationID.x) + n; }
int twice(int a) { return a * 2 + int(gl_GlobalInvocationID.x); }
void main() {
  int v = 0;
${main}
  imageStore(spliced, ivec2(gl_GlobalInvocationID.xy), vec4(float(v), float(n), 0.0, 1.0));
}
`,
    {
      groups: [3, 1, 1],
      resources: [image(0, FLOAT4, 3, 1, '00'.repeat(3 * 16))],
      compare: { '0:0': FEW_ULPS },
      expectedPath,
    }
  );
}

const SPLICE_CASES = [
  spliceCase(
    'a for loop init, condition and step',
    '  for (int i = id(); i < 4 + id(); i += id()) v++;',
    'cpu workers'
  ),
  spliceCase('a while condition', '  while (id() < 4) v++;', 'cpu workers'),
  spliceCase('a do-while condition', '  do { v++; } while (id() < 4);', 'cpu workers'),
  spliceCase('a switch selector', '  switch (id()) { case 1: v = 5; break; default: v = 7; }', 'cpu workers'),
  spliceCase('an if condition', '  if (id() > 1) v = 3;', 'cpu workers'),
  spliceCase('nested calls in arguments', '  v = twice(twice(id()) + id());'),
  spliceCase('a loop body beside a write', '  for (int i = 0; i < 2; i++) { v += id(); n++; }'),
  spliceCase('a read before it of state it writes', '  v = n + id();', 'cpu workers'),
  spliceCase('a read after it of state it writes', '  v = id() + n;'),
  spliceCase('a local of main that hides its global', '  int n = 10;\n  v = id();', 'cpu workers'),
  imageCase(
    'image spliced helper: a global named like a name the splice makes',
    `layout(local_size_x = 1) in;
layout(set = 0, binding = 0, rgba32f) uniform restrict writeonly image2D spliced;
float lowered_g_1 = 7.0;
float id() { float g = 1.0; return lowered_g_1 + g + float(gl_GlobalInvocationID.x); }
void main() {
  imageStore(spliced, ivec2(gl_GlobalInvocationID.xy), vec4(id(), 0.0, 0.0, 1.0));
}
`,
    {
      groups: [3, 1, 1],
      resources: [image(0, FLOAT4, 3, 1, '00'.repeat(3 * 16))],
      compare: { '0:0': FEW_ULPS },
    }
  ),
];

/** Image-only programs, which the existing WebGL2 passes run whole, so both paths meet Godot here. */
export const IMAGE_CASES = [
  ...SPLICE_CASES,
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
      expectedPath: 'cpu workers',
    }
  ),
  imageCase(
    'image moved store: a helper reads the invocation of a store one texel along',
    `layout(local_size_x = 1) in;
layout(set = 0, binding = 0, rgba32f) uniform restrict writeonly image2D moved;
float id() { return float(gl_GlobalInvocationID.x) + 1.0; }
void main() {
  imageStore(moved, ivec2(gl_GlobalInvocationID.xy) + ivec2(1, 0), vec4(id()));
}
`,
    {
      groups: [3, 1, 1],
      resources: [image(0, FLOAT4, 4, 1, '00'.repeat(4 * 16))],
      compare: { '0:0': FEW_ULPS },
    }
  ),
  imageCase(
    'image skipped helper: a helper that reads the invocation runs only when && reaches it',
    `layout(local_size_x = 1) in;
layout(set = 0, binding = 0, rgba32f) uniform restrict writeonly image2D counted;
int n = 0;
bool touch() { n++; return gl_GlobalInvocationID.x == 0u; }
void main() {
  bool b = gl_GlobalInvocationID.x != 0u && touch();
  imageStore(counted, ivec2(gl_GlobalInvocationID.xy), vec4(float(n), b ? 1.0 : 0.0, 0.0, 1.0));
}
`,
    {
      groups: [3, 1, 1],
      resources: [image(0, FLOAT4, 3, 1, '00'.repeat(3 * 16))],
      compare: { '0:0': FEW_ULPS },
      expectedPath: 'cpu workers',
    }
  ),
  imageCase(
    'image declarators: a helper in a later declarator runs after the ones before it',
    `layout(local_size_x = 1) in;
layout(set = 0, binding = 0, rgba32f) uniform restrict writeonly image2D ordered;
int n = 0;
int id() { return n + int(gl_GlobalInvocationID.x); }
void main() {
  int a = n++, b = id();
  imageStore(ordered, ivec2(gl_GlobalInvocationID.xy), vec4(float(a), float(b), 0.0, 1.0));
}
`,
    {
      groups: [3, 1, 1],
      resources: [image(0, FLOAT4, 3, 1, '00'.repeat(3 * 16))],
      compare: { '0:0': FEW_ULPS },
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
  imageCase(
    'non-square matrices: constructors, folded constants, products, transpose and component-wise maths',
    `layout(local_size_x = 4, local_size_y = 4) in;
layout(set = 0, binding = 0, rgba32f) uniform restrict writeonly image2D results;
layout(set = 0, binding = 1) uniform sampler2D source;
const mat2x3 FOLDED = mat2x3(2.0) + mat2x3(1.0, 2.0, 3.0, 4.0, 5.0, 6.0);
void main() {
  ivec2 texel = ivec2(gl_GlobalInvocationID.xy);
  vec4 s = texelFetch(source, texel, 0);
  mat2x3 a = mat2x3(s.xyz, s.wzy) + 0.5;
  mat3x2 b = transpose(a) / (s.x + 2.0);
  mat3x4 c = mat3x4(s, s.yzwx, vec4(s.z));
  a[1] = a[1] * 2.0 - FOLDED[0];
  b += 1.0;
  mat3x2 d = matrixCompMult(b, mat3x2(s.x)) - b;
  mat4x2 e = outerProduct(s.xy, s);
  vec3 picked;
  int lane = texel.x & 3;
  if (lane == 0) picked = a * vec2(s.w, 1.5) + vec3(b * vec3(0.25, s.y, 1.0), 1.0);
  else if (lane == 1) picked = (c * vec3(1.0, -s.z, 0.5)).xyz + vec4(1.0, 2.0, 3.0, s.x) * c;
  else if (lane == 2) picked = vec3((a * b)[1].xy, (b * a)[0].x) + vec3(d[2], 1.0) * float(a == a);
  else picked = vec3((e * s).xy, (vec2(1.0, -1.0) * e).w) + vec3(mat2x3(s.x) * vec2(1.0));
  imageStore(results, texel, vec4(picked, (b * a)[1].y));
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
  imageCase(
    'multisample texture: each sample of a 4-sample colour texture, its size and its sample count',
    `layout(local_size_x = 4, local_size_y = 4) in;
layout(set = 0, binding = 0, std430) buffer Results { float values[]; } result;
layout(set = 0, binding = 1) uniform sampler2DMS source;
void main() {
  ivec2 texel = ivec2(gl_LocalInvocationID.xy);
  uint at = gl_LocalInvocationIndex * 6u;
  for (int sampleIndex = 0; sampleIndex < 4; sampleIndex++)
    result.values[at + uint(sampleIndex)] = texelFetch(source, texel, sampleIndex).r;
  result.values[at + 4u] = texelFetch(source, texel, 3).b;
  ivec2 size = textureSize(source);
  result.values[at + 5u] = float(textureSamples(source) * 100 + size.x * 10 + size.y);
}
`,
    {
      groups: [1, 1, 1],
      resources: [
        zeroBuffer(0, 0, 16 * 6 * 4),
        { ...image(1, FLOAT4, 4, 4, patternFloats(4 * 4 * 4 * 4), 'sampled texture'), samples: 4 },
      ],
      expectedPath: 'cpu workers',
    }
  ),
  imageCase(
    'multisample depth texture: a 4-sample depth attachment, and a sample past its count reading zero',
    `layout(local_size_x = 4, local_size_y = 4) in;
layout(set = 0, binding = 0, std430) buffer Results { float values[]; } result;
layout(set = 0, binding = 1) uniform sampler2DMS depth;
void main() {
  ivec2 texel = ivec2(gl_LocalInvocationID.xy);
  uint at = gl_LocalInvocationIndex * 4u;
  result.values[at] = texelFetch(depth, texel, 0).r;
  result.values[at + 1u] = texelFetch(depth, texel, 3).r;
  result.values[at + 2u] = texelFetch(depth, texel, 6).r;
  result.values[at + 3u] = float(textureSamples(depth));
}
`,
    {
      groups: [1, 1, 1],
      resources: [
        zeroBuffer(0, 0, 16 * 4 * 4),
        {
          ...image(
            1,
            'DATA_FORMAT_D32_SFLOAT',
            4,
            4,
            floatsHex(Array.from({ length: 4 * 4 * 4 }, (_, index) => ((index * 5) % 17) / 16)),
            'sampled texture'
          ),
          samples: 4,
        },
      ],
      expectedPath: 'cpu workers',
    }
  ),
  imageCase(
    'multisample array texture: every sample of each layer of a 2-layer, 4-sample texture, its size and samples',
    `layout(local_size_x = 2, local_size_y = 2, local_size_z = 2) in;
layout(set = 0, binding = 0, std430) buffer Results { float values[]; } result;
layout(set = 0, binding = 1) uniform sampler2DMSArray source;
void main() {
  ivec3 texel = ivec3(gl_LocalInvocationID);
  uint at = gl_LocalInvocationIndex * 5u;
  for (int sampleIndex = 0; sampleIndex < 4; sampleIndex++)
    result.values[at + uint(sampleIndex)] = texelFetch(source, texel, sampleIndex).g;
  ivec3 size = textureSize(source);
  result.values[at + 4u] = float(textureSamples(source) * 1000 + size.x * 100 + size.y * 10 + size.z);
}
`,
    {
      groups: [1, 1, 1],
      resources: [
        zeroBuffer(0, 0, 8 * 5 * 4),
        {
          ...image(1, FLOAT4, 2, 2, patternFloats(2 * 2 * 2 * 4 * 4), 'sampled texture'),
          depth: 2,
          dimension: '2d array',
          samples: 4,
        },
      ],
      expectedPath: 'cpu workers',
    }
  ),
  ...[
    ['its own texel', 'ivec2(gl_GlobalInvocationID.xy)'],
    ['a texel one column on', 'ivec2(gl_GlobalInvocationID.xy) + ivec2(1, 0)'],
  ].map(([name, texel]) =>
    imageCase(
      `image bounds: a store at ${name} into an image larger than its dispatch`,
      `layout(local_size_x = 2, local_size_y = 2) in;
layout(set = 0, binding = 0, r32f) uniform restrict writeonly image2D dest;
void main() {
  imageStore(dest, ${texel}, vec4(7.0));
}
`,
      {
        groups: [1, 1, 1],
        resources: [image(0, 'DATA_FORMAT_R32_SFLOAT', 4, 4, floatsHex(new Array(16).fill(0)))],
        compare: { '0:0': FEW_ULPS },
      }
    )
  ),
  imageCase(
    'image state: a store operand that writes state another image reads',
    `layout(local_size_x = 1) in;
layout(set = 0, binding = 0, r32f) uniform restrict writeonly image2D a;
layout(set = 0, binding = 1, r32f) uniform restrict writeonly image2D b;
int n = 0;
float next() { n++; return float(n); }
void main() {
  ivec2 texel = ivec2(gl_GlobalInvocationID.xy);
  imageStore(a, texel, vec4(next()));
  imageStore(b, texel, vec4(float(n)));
}
`,
    {
      groups: [1, 1, 1],
      resources: [
        image(0, 'DATA_FORMAT_R32_SFLOAT', 1, 1, floatsHex([0])),
        image(1, 'DATA_FORMAT_R32_SFLOAT', 1, 1, floatsHex([0])),
      ],
      compare: { '0:0': FEW_ULPS, '0:1': FEW_ULPS },
      expectedPath: 'cpu workers',
    }
  ),
  imageCase(
    'image state: a store operand that writes a global through an inout argument',
    `layout(local_size_x = 1) in;
layout(set = 0, binding = 0, r32f) uniform restrict writeonly image2D a;
layout(set = 0, binding = 1, r32f) uniform restrict writeonly image2D b;
int n = 0;
float next(inout int value) { value++; return float(value); }
void main() {
  ivec2 texel = ivec2(gl_GlobalInvocationID.xy);
  imageStore(a, texel, vec4(next(n)));
  imageStore(b, texel, vec4(float(n)));
}
`,
    {
      groups: [1, 1, 1],
      resources: [
        image(0, 'DATA_FORMAT_R32_SFLOAT', 1, 1, floatsHex([0])),
        image(1, 'DATA_FORMAT_R32_SFLOAT', 1, 1, floatsHex([0])),
      ],
      compare: { '0:0': FEW_ULPS, '0:1': FEW_ULPS },
      expectedPath: 'cpu workers',
    }
  ),
  imageCase(
    'image depth: a 2D store by the invocations at z 1 only',
    `layout(local_size_x = 2, local_size_y = 2, local_size_z = 2) in;
layout(set = 0, binding = 0, r32f) uniform restrict writeonly image2D dest;
void main() {
  if (gl_LocalInvocationID.z == 1u) imageStore(dest, ivec2(gl_GlobalInvocationID.xy), vec4(5.0));
}
`,
    {
      groups: [1, 1, 1],
      resources: [image(0, 'DATA_FORMAT_R32_SFLOAT', 2, 2, floatsHex([0, 0, 0, 0]))],
      compare: { '0:0': FEW_ULPS },
      expectedPath: 'cpu workers',
    }
  ),
];
