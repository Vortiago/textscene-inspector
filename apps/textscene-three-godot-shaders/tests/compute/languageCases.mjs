import { floatsHex, SHADER, WORD_BYTES, wordsHex, zeroBuffer } from './caseResources.mjs';

/** A compute file of `body` after the marker and the version. */
const computeFile = (body) => `#[compute]\n#version 450\n${body}`;

/** A case of one file, one dispatch of `groups`, and `resources` reset before it. */
function programCase(name, body, { resources, groups = [1, 1, 1], dispatches, compare, specialization }) {
  return {
    name,
    files: { [SHADER]: computeFile(body) },
    shader: SHADER,
    resources,
    dispatches: dispatches ?? [{ groups }],
    ...(compare ? { compare } : {}),
    ...(specialization ? { specialization } : {}),
  };
}

/** A buffer of `count` words at set 0, binding 0, which the shader writes. */
const outWords = (count) => [zeroBuffer(0, 0, count * WORD_BYTES)];

const RESULTS = 'layout(set = 0, binding = 0, std430) buffer Results { uint values[]; } result;\n';
const FLOAT_RESULTS = 'layout(set = 0, binding = 0, std430) buffer Results { float values[]; } result;\n';

/** A division or an inverse differs by a few units in the last place from one device's maths to another's. */
const FEW_ULPS = { ulps: 4 };

/** Vulkan's precision rules let `sin` and `cos` err by 2^-11, and `atan` by far more than a few ULPs. */
const TRANSCENDENTAL = { '0:0': { ...FEW_ULPS, absolute: 2 ** -11 } };

export const LANGUAGE_CASES = [
  programCase(
    'functions with in, out and inout parameters and overloads',
    `layout(local_size_x = 4) in;
${RESULTS}
uint twice(uint a) { return a * 2u; }
uint twice(int a) { return uint(a) * 3u; }
void split(uint a, out uint high, inout uint low) { high = a >> 4u; low += a & 15u; }
uint firstOdd(uint start) {
  for (uint i = start; i < start + 10u; i++) {
    if ((i & 1u) == 1u) return i;
  }
  return 0u;
}
void main() {
  uint id = gl_GlobalInvocationID.x;
  uint high;
  uint low = 100u;
  split(id * 37u, high, low);
  result.values[id * 4u + 0u] = twice(id);
  result.values[id * 4u + 1u] = twice(int(id));
  result.values[id * 4u + 2u] = high * 1000u + low;
  result.values[id * 4u + 3u] = firstOdd(id * 2u);
}
`,
    { resources: outWords(32), groups: [2, 1, 1] }
  ),
  programCase(
    'structs in a buffer with std430 padding',
    `layout(local_size_x = 4) in;
struct Particle { vec3 position; float mass; uvec2 tag; };
layout(set = 0, binding = 0, std430) buffer Particles { Particle items[]; } particles;
void main() {
  uint id = gl_GlobalInvocationID.x;
  Particle p = particles.items[id];
  p.position = p.position * 2.0 + vec3(float(id));
  p.mass += 0.5;
  p.tag = uvec2(id, id * id);
  Particle copy = p;
  copy.mass = -1.0;
  particles.items[id] = p;
  if (copy == p) particles.items[id].mass = 99.0;
}
`,
    {
      resources: [
        {
          set: 0,
          binding: 0,
          type: 'storage buffer',
          bytes: floatsHex(Array.from({ length: 4 * 8 }, (_, index) => (index % 8 < 4 ? index * 0.25 : 0))),
        },
      ],
    }
  ),
  programCase(
    'loops, switch fall-through, break and continue',
    `layout(local_size_x = 8) in;
${RESULTS}
void main() {
  uint id = gl_GlobalInvocationID.x;
  uint total = 0u;
  for (uint i = 0u; i < 10u; ++i) {
    if (i == id) continue;
    if (i > id + 5u) break;
    total += i;
  }
  uint k = 0u;
  while (k < id) { k += 3u; }
  int d = 0;
  do { d--; } while (d > -int(id));
  uint picked;
  switch (id % 4u) {
    case 0u: picked = 10u;
    case 1u: picked = 20u; break;
    case 2u: { picked = 30u; break; }
    default: picked = 40u;
  }
  result.values[id * 4u + 0u] = total;
  result.values[id * 4u + 1u] = k;
  result.values[id * 4u + 2u] = uint(d);
  result.values[id * 4u + 3u] = picked;
}
`,
    { resources: outWords(32) }
  ),
  programCase(
    'switch scope: a declaration under one label that a later label reads after fall-through',
    `layout(local_size_x = 4) in;
${RESULTS}
uint x = 99u;
void main() {
  uint id = gl_GlobalInvocationID.x;
  uint picked = 0u;
  switch (id) {
    case 0u: uint x = 7u; picked = x;
    case 1u: x = 5u; picked += x; break;
    default: picked = 1u;
  }
  result.values[id * 2u] = picked;
  result.values[id * 2u + 1u] = x;
}
`,
    { resources: outWords(8) }
  ),
  programCase(
    "switch scope: a later label reads an earlier label's local beside a global const of its name",
    `layout(local_size_x = 2) in;
${RESULTS}
const uint x = 9u;
void main() {
  uint id = gl_GlobalInvocationID.x;
  switch (id) {
    case 0u: uint x = 7u;
    case 1u: x = 5u + id; result.values[id] = x + 0u; break;
  }
}
`,
    { resources: outWords(2) }
  ),
  programCase(
    'if scope: an else branch reads the local before the if, beside a then-branch local of its name',
    `layout(local_size_x = 2) in;
${RESULTS}
shared uint cache[2];
void put(uint id) {
  uint v = 3u;
  if (id == 0u) uint v = 7u; else cache[id] = v;
  if (id == 0u) cache[id] = v + 1u;
}
void main() {
  uint id = gl_GlobalInvocationID.x;
  put(id);
  barrier();
  result.values[id] = cache[id];
}
`,
    { resources: outWords(2) }
  ),
  programCase(
    'runtime array: a statement that reads a whole runtime-sized array',
    `layout(local_size_x = 2) in;
${RESULTS}
void main() {
  uint id = gl_GlobalInvocationID.x;
  result.values;
  result.values[id] = id + 3u;
}
`,
    { resources: outWords(2) }
  ),
  programCase(
    'matrices: products, transpose, inverse and std430 columns',
    `layout(local_size_x = 1) in;
layout(set = 0, binding = 0, std430) buffer Matrices { mat3 m3; mat4 m4; mat2x3 m23; vec4 v; } data;
${FLOAT_RESULTS.replace('binding = 0', 'binding = 1')}
void main() {
  mat3 a = mat3(1.0, 2.0, 0.5, -1.0, 3.0, 2.0, 0.0, 1.0, 4.0);
  data.m3 = a * transpose(a);
  data.m4 = inverse(mat4(2.0, 0.0, 0.0, 0.0, 0.0, 4.0, 0.0, 0.0, 0.0, 0.0, 8.0, 0.0, 1.0, 2.0, 3.0, 1.0));
  data.m23 = mat2x3(vec3(1.0, 2.0, 3.0), vec3(4.0, 5.0, 6.0));
  data.v = vec4(a * vec3(1.0, 1.0, 1.0), determinant(a));
  vec3 row = vec3(1.0, 0.0, 2.0) * a;
  result.values[0] = row.x;
  result.values[1] = row.y;
  result.values[2] = row.z;
  result.values[3] = a[1][2];
  result.values[4] = outerProduct(vec2(1.0, 2.0), vec3(3.0, 4.0, 5.0))[2][1];
  result.values[5] = (mat2(2.0) * mat2(1.0, 2.0, 3.0, 4.0))[1][0];
}
`,
    {
      resources: [zeroBuffer(0, 0, 48 + 64 + 32 + 16), zeroBuffer(0, 1, 6 * WORD_BYTES)],
      compare: { '0:0': FEW_ULPS, '0:1': FEW_ULPS },
    }
  ),
  programCase(
    'integer arithmetic, conversions and bit built-ins',
    `layout(local_size_x = 1) in;
${RESULTS}
void main() {
  int a = -7;
  int b = 2;
  uint u = 0xF0F0F00Fu;
  uint i = 0u;
  result.values[i++] = uint(a / b);
  result.values[i++] = uint(a * -3);
  result.values[i++] = uint(a >> 1);
  result.values[i++] = u >> 4u;
  result.values[i++] = u << 3u;
  result.values[i++] = ~u;
  result.values[i++] = uint(-1);
  result.values[i++] = uint(int(-3.75));
  result.values[i++] = uint(7.9);
  result.values[i++] = bitCount(u);
  result.values[i++] = uint(findMSB(u));
  result.values[i++] = uint(findLSB(u));
  result.values[i++] = uint(findMSB(-5));
  result.values[i++] = bitfieldExtract(u, 4, 8);
  result.values[i++] = uint(bitfieldExtract(int(u), 28, 4));
  result.values[i++] = bitfieldInsert(u, 0x5u, 8, 4);
  result.values[i++] = bitfieldReverse(u);
  result.values[i++] = packUnorm4x8(vec4(0.0, 0.5, 1.0, 0.25));
  result.values[i++] = packHalf2x16(vec2(1.5, -2.0));
  result.values[i++] = floatBitsToUint(-0.15625);
  uint carry;
  result.values[i++] = uaddCarry(0xFFFFFFF0u, 0x20u, carry);
  result.values[i++] = carry;
  uint high;
  uint low;
  umulExtended(0x12345678u, 0x9ABCDEF0u, high, low);
  result.values[i++] = high;
  result.values[i++] = low;
  result.values[i++] = uint(min(a, b)) + uint(max(3, 9)) * 100u + uint(clamp(-20, -5, 5)) ;
  result.values[i++] = uint(abs(a)) + uint(sign(a)) ;
  ivec3 v = ivec3(5, -6, 7) % ivec3(3);
  result.values[i++] = uint(v.x + v.y * 10 + v.z * 100);
  result.values[i++] = uint(true) + uint(bvec2(true, false).y) * 2u;
}
`,
    { resources: outWords(28) }
  ),
  programCase(
    'float built-ins',
    `layout(local_size_x = 8) in;
${FLOAT_RESULTS}
void main() {
  uint id = gl_GlobalInvocationID.x;
  float x = float(id) * 0.37 - 1.1;
  uint at = id * 16u;
  result.values[at + 0u] = sin(x);
  result.values[at + 1u] = cos(x) * exp(x);
  result.values[at + 2u] = pow(abs(x) + 0.5, 2.5);
  result.values[at + 3u] = sqrt(abs(x)) + inversesqrt(abs(x) + 1.0);
  result.values[at + 4u] = fract(x * 3.3) + floor(x) + ceil(x) + round(x * 2.0);
  result.values[at + 5u] = mod(x, 0.7);
  result.values[at + 6u] = smoothstep(-1.0, 1.0, x);
  result.values[at + 7u] = mix(2.0, 5.0, x) + step(0.0, x);
  result.values[at + 8u] = length(vec3(x, 1.0, 2.0)) + distance(vec2(x), vec2(1.0, 0.0));
  vec3 n = normalize(vec3(x, 2.0, -1.0));
  result.values[at + 9u] = n.x + n.y * 2.0 + n.z * 3.0;
  vec3 c = cross(vec3(x, 1.0, 0.0), vec3(0.0, 1.0, x));
  result.values[at + 10u] = c.x + c.y + c.z;
  result.values[at + 11u] = reflect(vec2(x, 1.0), normalize(vec2(0.0, 1.0))).x;
  result.values[at + 12u] = atan(x, 1.5) + atan(x) + asin(clamp(x, -1.0, 1.0));
  result.values[at + 13u] = log2(abs(x) + 1.0) + log(abs(x) + 2.0) + exp2(x);
  result.values[at + 14u] = tanh(x) + sinh(x) * 0.25;
  result.values[at + 15u] = dot(vec4(x), vec4(1.0, -2.0, 3.0, 0.5)) / 7.0;
}
`,
    { resources: outWords(128), compare: TRANSCENDENTAL }
  ),
  programCase(
    'push constants across two dispatches',
    `layout(local_size_x = 4) in;
layout(push_constant, std430) uniform Params { uint scale; float offset; uvec2 pair; } params;
${RESULTS}
void main() {
  uint id = gl_GlobalInvocationID.x;
  result.values[id] += id * params.scale + uint(params.offset) + params.pair.x * params.pair.y;
}
`,
    {
      resources: outWords(8),
      dispatches: [
        { groups: [2, 1, 1], pushConstant: `${wordsHex([3])}${floatsHex([2.5])}${wordsHex([4, 5])}` },
        { groups: [2, 1, 1], pushConstant: `${wordsHex([100])}${floatsHex([0])}${wordsHex([1, 1])}` },
      ],
    }
  ),
  programCase(
    'specialisation constants and a specialised workgroup size',
    `layout(local_size_x_id = 0) in;
layout(constant_id = 1) const uint FACTOR = 2u;
layout(constant_id = 2) const bool NEGATE = false;
${RESULTS}
void main() {
  uint id = gl_GlobalInvocationID.x;
  uint value = id * FACTOR + gl_WorkGroupSize.x * 1000u + gl_LocalInvocationID.x * 100000u;
  result.values[id] = NEGATE ? ~value : value;
}
`,
    {
      resources: outWords(12),
      groups: [2, 1, 1],
      specialization: [
        { id: 0, type: 'uint', value: 6 },
        { id: 1, type: 'uint', value: 7 },
        { id: 2, type: 'bool', value: true },
      ],
    }
  ),
  programCase(
    'a uniform block in std140 with a vec3 array',
    `layout(local_size_x = 3) in;
layout(set = 0, binding = 1, std140) uniform Settings { vec3 offsets[3]; float scale; } settings;
${FLOAT_RESULTS}
void main() {
  uint id = gl_GlobalInvocationID.x;
  result.values[id] = dot(settings.offsets[id], vec3(1.0, 10.0, 100.0)) * settings.scale;
}
`,
    {
      resources: [
        zeroBuffer(0, 0, 3 * WORD_BYTES),
        {
          set: 0,
          binding: 1,
          type: 'uniform buffer',
          bytes: floatsHex([1, 2, 3, 0, 4, 5, 6, 0, 7, 8, 9, 0, 0.5, 0, 0, 0]),
        },
      ],
    }
  ),
  programCase(
    'a shared tree reduction with a barrier in a loop',
    `layout(local_size_x = 16) in;
${RESULTS}
shared uint partial[16];
shared uint counter;
void main() {
  uint lane = gl_LocalInvocationIndex;
  partial[lane] = gl_GlobalInvocationID.x * 3u + 1u;
  if (lane == 0u) counter = 0u;
  barrier();
  for (uint width = 8u; width > 0u; width >>= 1u) {
    if (lane < width) partial[lane] += partial[lane + width];
    barrier();
  }
  atomicAdd(counter, lane);
  memoryBarrierShared();
  barrier();
  if (lane == 0u) {
    result.values[gl_WorkGroupID.x * 2u] = partial[0];
    result.values[gl_WorkGroupID.x * 2u + 1u] = counter;
  }
}
`,
    { resources: outWords(8), groups: [4, 1, 1] }
  ),
  programCase(
    'three-dimensional groups and the dispatch built-ins',
    `layout(local_size_x = 4, local_size_y = 2, local_size_z = 2) in;
${RESULTS}
void main() {
  uvec3 size = gl_NumWorkGroups * gl_WorkGroupSize;
  uvec3 g = gl_GlobalInvocationID;
  uint index = (g.z * size.y + g.y) * size.x + g.x;
  result.values[index] = gl_LocalInvocationIndex + gl_WorkGroupID.x * 100u + gl_WorkGroupID.y * 1000u + gl_WorkGroupID.z * 10000u;
}
`,
    { resources: outWords(4 * 2 * 2 * 2 * 3 * 2), groups: [2, 3, 2] }
  ),
  programCase(
    'image formats: rgba8, rgba16f, r32f and an image atomic',
    `layout(local_size_x = 4, local_size_y = 4) in;
layout(set = 0, binding = 0, rgba8) uniform image2D colour;
layout(set = 0, binding = 1, rgba16f) uniform image2D half_colour;
layout(set = 0, binding = 2, r32f) uniform image2D depth;
layout(set = 1, binding = 0, r32ui) uniform uimage2D counts;
void main() {
  ivec2 texel = ivec2(gl_GlobalInvocationID.xy);
  vec4 before = imageLoad(colour, texel);
  imageStore(colour, texel, vec4(before.rg * 0.5, float(texel.x) / 3.0, 1.0 - before.a));
  imageStore(half_colour, texel, vec4(float(texel.x) * 0.1, -float(texel.y), 1.0 / 3.0, 65504.0));
  imageStore(depth, texel, vec4(imageLoad(depth, texel).r * 2.0 + 0.125));
  imageAtomicAdd(counts, ivec2(texel.x % 2, 0), uint(texel.y + 1));
  ivec2 size = imageSize(colour);
  if (texel == ivec2(0)) imageStore(counts, ivec2(0, 1), uvec4(uint(size.x * 100 + size.y)));
}
`,
    {
      resources: [
        {
          set: 0,
          binding: 0,
          type: 'image',
          format: 'DATA_FORMAT_R8G8B8A8_UNORM',
          width: 4,
          height: 4,
          bytes: Buffer.from(Array.from({ length: 64 }, (_, index) => (index * 37) & 255)).toString('hex'),
        },
        {
          set: 0,
          binding: 1,
          type: 'image',
          format: 'DATA_FORMAT_R16G16B16A16_SFLOAT',
          width: 4,
          height: 4,
          bytes: '00'.repeat(4 * 4 * 8),
        },
        {
          set: 0,
          binding: 2,
          type: 'image',
          format: 'DATA_FORMAT_R32_SFLOAT',
          width: 4,
          height: 4,
          bytes: floatsHex(Array.from({ length: 16 }, (_, index) => index / 8)),
        },
        {
          set: 1,
          binding: 0,
          type: 'image',
          format: 'DATA_FORMAT_R32_UINT',
          width: 2,
          height: 2,
          bytes: '00'.repeat(16),
        },
      ],
      compare: { '0:0': { steps: 1 }, '0:1': { steps: 1, bytes: 2 } },
    }
  ),
  programCase(
    'a sampled texture read with texelFetch and nearest texture()',
    `layout(local_size_x = 4, local_size_y = 4) in;
layout(set = 0, binding = 1) uniform sampler2D source;
${FLOAT_RESULTS}
void main() {
  ivec2 texel = ivec2(gl_GlobalInvocationID.xy);
  uint at = (gl_GlobalInvocationID.y * 4u + gl_GlobalInvocationID.x) * 2u;
  result.values[at] = texelFetch(source, texel, 0).g;
  result.values[at + 1u] = texture(source, (vec2(texel) + 0.5) / 4.0 + vec2(0.25, -0.75)).r;
}
`,
    {
      resources: [
        zeroBuffer(0, 0, 32 * WORD_BYTES),
        {
          set: 0,
          binding: 1,
          type: 'sampled texture',
          format: 'DATA_FORMAT_R32G32B32A32_SFLOAT',
          width: 4,
          height: 4,
          bytes: floatsHex(Array.from({ length: 64 }, (_, index) => index)),
        },
      ],
    }
  ),
  programCase(
    'a runtime array length and a second descriptor set',
    `layout(local_size_x = 1) in;
layout(set = 1, binding = 3, std430) readonly buffer Input { uint header; uint words[]; } input_data;
layout(set = 1, binding = 4, std430) readonly buffer Padded { uint padded[]; };
${RESULTS}
void main() {
  uint sum = 0u;
  for (int i = 0; i < input_data.words.length(); i++) sum += input_data.words[i] * uint(i + 1);
  result.values[0] = uint(input_data.words.length());
  result.values[1] = sum + input_data.header;
  result.values[2] = uint(padded.length());
}
`,
    {
      resources: [
        zeroBuffer(0, 0, 3 * WORD_BYTES),
        { set: 1, binding: 3, type: 'storage buffer', bytes: wordsHex([1000, 5, 6, 7, 8, 9, 10, 11]) },
        { set: 1, binding: 4, type: 'storage buffer', bytes: wordsHex([1, 2, 3, 4, 5]) },
      ],
    }
  ),
  programCase(
    'private globals, constant arrays and vector swizzles',
    `layout(local_size_x = 4) in;
${RESULTS}
const uint TABLE[4] = uint[](7u, 11u, 13u, 17u);
uint calls = 5u;
uint bump() { calls += 1u; return calls; }
void main() {
  uint id = gl_GlobalInvocationID.x;
  uvec4 v = uvec4(1u, 2u, 3u, 4u) * TABLE[id];
  v.wx = v.xw;
  v.yz += uvec2(bump(), bump());
  uint lanes[3];
  lanes[0] = v.x; lanes[1] = v[1]; lanes[2] = v.z;
  uint copy[3] = lanes;
  copy[1] = 0u;
  result.values[id * 4u + 0u] = v.x * 1000u + v.w;
  result.values[id * 4u + 1u] = v.y + v.z * 1000u;
  result.values[id * 4u + 2u] = lanes[1] + copy[2];
  result.values[id * 4u + 3u] = calls;
}
`,
    { resources: outWords(16) }
  ),
  programCase(
    'a global initialiser calls a function declared before it and defined after it',
    `layout(local_size_x = 1) in;
${RESULTS}
uint seven();
uint n = seven();
uint seven() { return 7u; }
void main() { result.values[0] = n; }
`,
    { resources: outWords(1) }
  ),
  programCase(
    'a global initialiser calls a function that reads globals declared before and after it',
    `layout(local_size_x = 1) in;
${RESULTS}
uint first = 2u;
uint offset();
uint n = offset();
uint later = 3u;
uint offset() { return first * 10u + later; }
void main() {
  result.values[0] = n;
  result.values[1] = offset();
}
`,
    { resources: outWords(2) }
  ),
  programCase(
    'a write to a readonly buffer',
    `layout(local_size_x = 1) in;\nlayout(set = 0, binding = 0, std430) readonly buffer Results { uint values[]; } result;\nvoid main() { result.values[0] = 1u; }\n`,
    { resources: [] }
  ),
  programCase(
    'an implicit float to uint conversion',
    `layout(local_size_x = 1) in;\n${RESULTS}void main() { uint x = 1.5; result.values[0] = x; }\n`,
    { resources: [] }
  ),
  programCase(
    'an undeclared name',
    `layout(local_size_x = 1) in;\n${RESULTS}void main() { result.values[0] = missing; }\n`,
    { resources: [] }
  ),
  programCase(
    'a local declared twice in one block',
    `layout(local_size_x = 1) in;\n${RESULTS}void main() { uint x = 1u; uint x = 2u; result.values[0] = x; }\n`,
    { resources: [] }
  ),
  programCase(
    'a local declared under two labels of one switch',
    `layout(local_size_x = 1) in;\n${RESULTS}void main() {\n  switch (int(gl_LocalInvocationID.x)) {\n    case 0: uint x = 1u; break;\n    default: uint x = 2u; result.values[0] = x;\n  }\n}\n`,
    { resources: [] }
  ),
  programCase(
    'no main',
    `layout(local_size_x = 1) in;\n${RESULTS}void other() { result.values[0] = 1u; }\n`,
    { resources: [] }
  ),
  programCase(
    'two resources at one binding',
    `layout(local_size_x = 1) in;\n${RESULTS}layout(set = 0, binding = 0, std430) buffer Other { uint more[]; } other;\nvoid main() { result.values[0] = 1u; other.more[1] = result.values[0] + 2u; }\n`,
    { resources: outWords(2) }
  ),
  programCase(
    'arrays of arrays: a shared tile transposed after a barrier, and a local table',
    `layout(local_size_x = 4, local_size_y = 4) in;
${RESULTS}shared uvec2 tile[4][4];
void main() {
  uvec2 id = gl_LocalInvocationID.xy;
  tile[id.y][id.x] = id * uvec2(3u, 5u);
  barrier();
  uint table[2][3] = uint[2][3](uint[3](1u, 2u, 3u), uint[3](4u, 5u, 6u));
  uvec2 other = tile[id.x][id.y];
  result.values[gl_LocalInvocationIndex] = other.x * 100u + other.y + table[id.x % 2u][id.y % 3u] * 1000u;
}
`,
    { resources: outWords(16) }
  ),
  programCase(
    'an unknown layout identifier on an image',
    `layout(local_size_x = 1) in;\nlayout(made_up_format, set = 0, binding = 0) uniform restrict writeonly image2D dest;\nvoid main() { imageStore(dest, ivec2(0), vec4(1.0)); }\n`,
    { resources: [] }
  ),
  programCase(
    'a group size from a constant expression and a const',
    `#define HALF (16 / 2)\nconst uint ROWS = 2u;\nlayout(local_size_x = HALF * 2 / 4, local_size_y = ROWS) in;\n${RESULTS}void main() { result.values[gl_LocalInvocationIndex] = gl_LocalInvocationID.x * 10u + gl_LocalInvocationID.y; }\n`,
    { resources: outWords(8) }
  ),
  programCase(
    'arrays of arrays in blocks: a push constant, a std140 block and a std430 buffer',
    `layout(local_size_x = 1) in;\n${RESULTS}layout(set = 0, binding = 1, std140) uniform Table { float rows[2][3]; } table;\nlayout(push_constant, std430) uniform Params { float basis[3][3]; float origin[3]; } params;\nvoid main() {\n  for (uint i = 0u; i < 3u; i++) {\n    result.values[i] = uint(params.basis[i][2] * 4.0 + params.origin[i] * 100.0);\n    result.values[i + 3u] = uint(table.rows[1][i] * 16.0);\n  }\n}\n`,
    {
      dispatches: [{ groups: [1, 1, 1], pushConstant: floatsHex([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) }],
      resources: [
        ...outWords(6),
        {
          set: 0,
          binding: 1,
          type: 'uniform buffer',
          bytes: floatsHex(Array.from({ length: 24 }, (_, index) => index / 4)),
        },
      ],
    }
  ),
  programCase(
    'min, max and clamp with a NaN operand return the other operand',
    `layout(local_size_x = 1) in;\n${RESULTS}layout(set = 0, binding = 1, std430) buffer In { float zero; } inputs;\nvoid main() {\n  float nan = inputs.zero / inputs.zero;\n  result.values[0] = floatBitsToUint(min(nan, 2.0));\n  result.values[1] = floatBitsToUint(min(2.0, nan));\n  result.values[2] = floatBitsToUint(max(nan, 3.0));\n  result.values[3] = floatBitsToUint(max(3.0, nan));\n  result.values[4] = floatBitsToUint(clamp(nan, 0.25, 1.0));\n  result.values[5] = floatBitsToUint(smoothstep(0.0, 1.0, nan));\n}\n`,
    {
      resources: [
        ...outWords(6),
        { set: 0, binding: 1, type: 'storage buffer', bytes: floatsHex([0, 0, 0, 0]) },
      ],
    }
  ),
  programCase(
    'a derivative, which a compute stage lacks without an extension',
    `layout(local_size_x = 1) in;\n${RESULTS}void main() { result.values[0] = uint(dFdx(float(gl_LocalInvocationID.x))); }\n`,
    { resources: outWords(1) }
  ),
  programCase(
    'integer division and remainder by zero, and the lowest int by -1',
    `layout(local_size_x = 1) in;\n${RESULTS}layout(set = 0, binding = 1, std430) buffer In { int zero; int minimum; int minusOne; int seven; } inputs;\nvoid main() {\n  int zero = inputs.zero;\n  uint uzero = uint(zero);\n  result.values[0] = uint(inputs.seven / zero);\n  result.values[1] = uint(-inputs.seven / zero);\n  result.values[2] = uint(inputs.seven % zero);\n  result.values[3] = uint(-inputs.seven % zero);\n  result.values[4] = 7u / uzero;\n  result.values[5] = 7u % uzero;\n  result.values[6] = uint(zero / zero);\n  result.values[7] = uint(inputs.minimum / inputs.minusOne);\n  result.values[8] = uint(inputs.minimum % inputs.minusOne);\n  result.values[9] = uint(-inputs.seven % 3);\n}\n`,
    {
      resources: [
        ...outWords(10),
        { set: 0, binding: 1, type: 'storage buffer', bytes: wordsHex([0, 0x80000000, 0xffffffff, 7]) },
      ],
    }
  ),
  programCase(
    '16-bit integer division and remainder by zero, and the lowest int16 by -1',
    `#extension GL_EXT_shader_explicit_arithmetic_types : require\nlayout(local_size_x = 1) in;\n${RESULTS}layout(set = 0, binding = 1, std430) buffer In { int zero; int minimum; int minusOne; int seven; } inputs;\nvoid main() {\n  int16_t zero = int16_t(inputs.zero);\n  int16_t seven = int16_t(inputs.seven);\n  uint16_t uzero = uint16_t(inputs.zero);\n  int16_t minimum = int16_t(inputs.minimum >> 16);\n  int16_t minusOne = int16_t(inputs.minusOne);\n  result.values[0] = uint(int(seven / zero));\n  result.values[1] = uint(int(-seven / zero));\n  result.values[2] = uint(int(seven % zero));\n  result.values[3] = uint(int(-seven % zero));\n  result.values[4] = uint(uint16_t(7) / uzero);\n  result.values[5] = uint(uint16_t(7) % uzero);\n  result.values[6] = uint(int(minimum / minusOne));\n  result.values[7] = uint(int(minimum % minusOne));\n}\n`,
    {
      resources: [
        ...outWords(8),
        { set: 0, binding: 1, type: 'storage buffer', bytes: wordsHex([0, 0x80000000, 0xffffffff, 7]) },
      ],
    }
  ),
  programCase(
    'floats out of the 16-bit integer range, infinities and NaN converted to int16_t and uint16_t',
    `#extension GL_EXT_shader_explicit_arithmetic_types : require\nlayout(local_size_x = 9) in;\n${RESULTS}layout(set = 0, binding = 1, std430) buffer In { float values[]; } inputs;\nvoid main() {\n  uint i = gl_LocalInvocationID.x;\n  result.values[i] = uint(int(int16_t(inputs.values[i])));\n  result.values[i + 9u] = uint(uint16_t(inputs.values[i]));\n}\n`,
    {
      resources: [
        ...outWords(18),
        {
          set: 0,
          binding: 1,
          type: 'storage buffer',
          bytes: floatsHex([70000, -70000, 32768, -32769, 65536, Infinity, -Infinity, NaN, 3e38]),
        },
      ],
    }
  ),
  programCase(
    'frexp and ldexp on halves with 16 and 32-bit exponents, and an out argument the exponent converts to',
    `#extension GL_EXT_shader_explicit_arithmetic_types : require\nlayout(local_size_x = 1) in;\n${RESULTS}layout(set = 0, binding = 1, std430) buffer In { float value; } inputs;\nvoid main() {\n  float16_t value = float16_t(inputs.value);\n  int exponent;\n  i16vec2 exponents;\n  uint unsignedExponent;\n  float16_t fraction = frexp(value, exponent);\n  f16vec2 fractions = frexp(f16vec2(value, -value * float16_t(8.0)), exponents);\n  float wide = frexp(inputs.value * 64.0, unsignedExponent);\n  result.values[0] = uint(exponent);\n  result.values[1] = packFloat2x16(f16vec2(fraction, fractions.y));\n  result.values[2] = uint(int(exponents.y));\n  result.values[3] = unsignedExponent;\n  result.values[4] = floatBitsToUint(wide);\n  result.values[5] = packFloat2x16(f16vec2(ldexp(value, 3), ldexp(value, int16_t(-2))));\n  result.values[6] = floatBitsToUint(ldexp(inputs.value, int16_t(4)));\n}\n`,
    {
      resources: [...outWords(7), { set: 0, binding: 1, type: 'storage buffer', bytes: floatsHex([5.5]) }],
    }
  ),
  programCase(
    'floats out of the int and uint range, infinities and NaN converted to int and uint',
    `layout(local_size_x = 9) in;\n${RESULTS}layout(set = 0, binding = 1, std430) buffer In { float values[]; } inputs;\nvoid main() {\n  uint i = gl_LocalInvocationID.x;\n  result.values[i] = uint(int(inputs.values[i]));\n  result.values[i + 9u] = uint(inputs.values[i]);\n}\n`,
    {
      resources: [
        ...outWords(18),
        {
          set: 0,
          binding: 1,
          type: 'storage buffer',
          bytes: floatsHex([
            3e38,
            -3e38,
            Infinity,
            -Infinity,
            NaN,
            2147483648,
            -2147483904,
            4294967296,
            -1.5,
          ]),
        },
      ],
    }
  ),
];
