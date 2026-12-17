import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { dispatchReason, webgl2Plan } from './webgl2Plan.js';

function programOf(declarations: string, body: string) {
  const text = `#version 450\nlayout(local_size_x = 8, local_size_y = 8) in;\n${declarations}void main() {\n${body}}\n`;
  const { program, refusal } = compileComputeStage({ path: 'shader.glsl', text });
  if (!program) throw new Error(refusal.message);
  return program;
}

const IMAGES = `layout(set = 0, binding = 0, rgba8) uniform restrict writeonly image2D dest;
layout(set = 0, binding = 1) uniform sampler2D source;
`;
const STORE = `  ivec2 texel = ivec2(gl_GlobalInvocationID.xy);
  imageStore(dest, texel, texelFetch(source, texel, 0) * 0.5);
`;

describe('webgl2Plan', () => {
  it('leaves a workgroup size a specialisation id sets to the CPU path', () => {
    const text = `#version 450\nlayout(local_size_x_id = 0) in;\n${IMAGES}void main() {\n${STORE}}\n`;
    const { program } = compileComputeStage({ path: 'shader.glsl', text });
    expect(webgl2Plan(program!)).toMatchObject({ reason: expect.stringContaining('local_size_x_id') });
  });

  it('leaves a program to the CPU path whose switch label declares a variable a later label may read', () => {
    const body = `  ivec2 texel = ivec2(gl_GlobalInvocationID.xy);
  float scale = 0.5;
  switch (texel.x) {
    case 0: float s = 2.0; scale = s;
    case 1: s = 3.0; scale += s; break;
    default: break;
  }
  imageStore(dest, texel, texelFetch(source, texel, 0) * scale);
`;
    expect(webgl2Plan(programOf(IMAGES, body))).toMatchObject({
      reason: expect.stringContaining('a declaration in a switch label'),
    });
  });

  it('plans a program whose only switch label declarations sit in the last label', () => {
    const body = `  ivec2 texel = ivec2(gl_GlobalInvocationID.xy);
  float scale = 0.5;
  switch (texel.x) {
    case 0: scale = 2.0; break;
    default: float s = 3.0; scale = s;
  }
  imageStore(dest, texel, texelFetch(source, texel, 0) * scale);
`;
    expect(webgl2Plan(programOf(IMAGES, body))).toMatchObject({ draws: expect.any(Array) });
  });

  it.each([
    ['a global', 'ivec2 compute_invocation = ivec2(7);\n', STORE],
    ['a local', '', `  float compute_value = 0.5;\n${STORE}`],
    ['a function', 'float compute_scale() { return 0.5; }\n', STORE],
  ])("leaves a program that names %s with the passes' own prefix to the CPU path", (_name, globals, body) => {
    expect(webgl2Plan(programOf(IMAGES + globals, body))).toMatchObject({
      reason: expect.stringContaining('compute_'),
    });
  });

  it('plans a program that stores each texel of a float image from a texture', () => {
    const plan = webgl2Plan(programOf(IMAGES, STORE));
    expect(plan).toMatchObject({ draws: [{ target: { kind: 'image', name: 'dest' } }] });
  });

  it('leaves a program whose store operand writes state another image reads to the CPU path', () => {
    const declarations = `layout(set = 0, binding = 0, r32f) uniform restrict writeonly image2D a;
layout(set = 0, binding = 1, r32f) uniform restrict writeonly image2D b;
int n = 0;
float next() { n++; return float(n); }
`;
    const body = `  ivec2 texel = ivec2(gl_GlobalInvocationID.xy);
  imageStore(a, texel, vec4(next()));
  imageStore(b, texel, vec4(float(n)));
`;
    expect(webgl2Plan(programOf(declarations, body))).toEqual({
      reason: 'the store at line 9 has an operand that writes state, which a pass per image drops',
    });
  });

  it('leaves a program to the CPU path whose store operand writes a global that a nested local shadows', () => {
    const declarations = `layout(set = 0, binding = 0, r32f) uniform restrict writeonly image2D a;
layout(set = 0, binding = 1, r32f) uniform restrict writeonly image2D b;
int n = 0;
float next() { { int n = 5; } n++; return float(n); }
`;
    const body = `  ivec2 texel = ivec2(gl_GlobalInvocationID.xy);
  imageStore(a, texel, vec4(next()));
  imageStore(b, texel, vec4(float(n)));
`;
    expect(webgl2Plan(programOf(declarations, body))).toEqual({
      reason: 'the store at line 9 has an operand that writes state, which a pass per image drops',
    });
  });

  it('leaves a program to the CPU path whose store operand calls a function that runs an atomic', () => {
    const declarations = `layout(set = 0, binding = 0, r32f) uniform restrict writeonly image2D a;
layout(set = 0, binding = 1, r32f) uniform restrict writeonly image2D b;
shared uint n;
float next() { atomicAdd(n, 1u); return 1.0; }
`;
    const body = `  ivec2 texel = ivec2(gl_GlobalInvocationID.xy);
  imageStore(a, texel, vec4(next()));
  imageStore(b, texel, vec4(float(n)));
`;
    expect(webgl2Plan(programOf(declarations, body))).toEqual({
      reason: 'the store at line 9 has an operand that writes state, which a pass per image drops',
    });
  });

  it('leaves a program to the CPU path whose store operand writes a global through an inout argument', () => {
    const declarations = `layout(set = 0, binding = 0, r32f) uniform restrict writeonly image2D a;
layout(set = 0, binding = 1, r32f) uniform restrict writeonly image2D b;
int n = 0;
float next(inout int value) { value++; return float(value); }
`;
    const body = `  ivec2 texel = ivec2(gl_GlobalInvocationID.xy);
  imageStore(a, texel, vec4(next(n)));
  imageStore(b, texel, vec4(float(n)));
`;
    expect(webgl2Plan(programOf(declarations, body))).toEqual({
      reason: 'the store at line 9 has an operand that writes state, which a pass per image drops',
    });
  });

  it('leaves a program with a storage buffer to the CPU path', () => {
    const buffer = 'layout(set = 0, binding = 2, std430) buffer Out { uint values[]; } result;\n';
    const plan = webgl2Plan(programOf(IMAGES + buffer, STORE + '  result.values[0] = 1u;\n'));
    expect(plan).toEqual({
      reason: 'result (set 0, binding 2) is a buffer, whose bytes only the CPU path lays out',
    });
  });

  it('leaves a program with an integer image to the CPU path', () => {
    const counts = 'layout(set = 0, binding = 2, r32ui) uniform uimage2D counts;\n';
    const plan = webgl2Plan(programOf(IMAGES + counts, STORE));
    expect(plan).toMatchObject({ reason: expect.stringContaining('DATA_FORMAT_R32_UINT') });
  });

  it('leaves a program that reads a multisample texture to the CPU path', () => {
    const declarations = IMAGES.replace('sampler2D source', 'sampler2DMS source');
    const plan = webgl2Plan(programOf(declarations, STORE.replace('texel, 0)', 'texel, 1)')));
    expect(plan).toEqual({
      reason: 'source (set 0, binding 1) is a sampler2DMS, which WebGL2 cannot read in a pass',
    });
  });

  it('leaves a program that reads a multisample array texture to the CPU path', () => {
    const declarations = IMAGES.replace('sampler2D source', 'sampler2DMSArray source');
    const body = '  imageStore(dest, ivec2(0), texelFetch(source, ivec3(0), 1));\n';
    expect(webgl2Plan(programOf(declarations, body))).toEqual({
      reason: 'source (set 0, binding 1) is a sampler2DMSArray, which WebGL2 cannot read in a pass',
    });
  });

  it('leaves a program whose stores at distinct offsets pass the compile work to the CPU path', () => {
    const stores = Array.from(
      { length: 2000 },
      (_, index) => `  imageStore(dest, texel + ivec2(${index}, 0), vec4(1.0));\n`
    ).join('');
    const body = `  ivec2 texel = ivec2(gl_GlobalInvocationID.xy);\n${stores}`;
    expect(webgl2Plan(programOf(IMAGES, body))).toEqual({
      reason: expect.stringContaining('compile work'),
    });
  });

  it('leaves a program whose writer tiles pass the compile work to the CPU path', () => {
    const locals = Array.from({ length: 1100 }, (_, index) => `  float t${index} = 1.0;\n`).join('');
    const body = `${locals}  cache[gl_LocalInvocationIndex] = t0;\n  barrier();\n  barrier();
  imageStore(dest, ivec2(gl_GlobalInvocationID.xy), vec4(cache[1023 - gl_LocalInvocationIndex]));\n`;
    const text = `#version 450\nlayout(local_size_x = 32, local_size_y = 32) in;\n${IMAGES}shared float cache[1024];
void main() {\n${body}}\n`;
    const { program } = compileComputeStage({ path: 'shader.glsl', text });
    expect(webgl2Plan(program!)).toEqual({ reason: expect.stringContaining('compile work') });
  });

  it('leaves a program whose writer fill takes more layers than WebGL2 draw buffers to the CPU path', () => {
    const writes = Array.from(
      { length: 9 },
      (_, write) => `  cache[gl_LocalInvocationIndex + ${write * 64}u] = vec4(gl_GlobalInvocationID.x);\n`
    );
    const body = `${writes.join('')}  barrier();
  imageStore(dest, ivec2(gl_GlobalInvocationID.xy), cache[gl_LocalInvocationIndex + 512u]);\n`;
    expect(webgl2Plan(programOf(`${IMAGES}shared vec4 cache[576];\n`, body))).toEqual({
      reason: 'a pass that stores 9 colours, past the 8 draw buffers a WebGL2 browser gives',
    });
  });

  describe('an image that an invocation loads', () => {
    const COUNTER = 'layout(set = 0, binding = 0, r32f) uniform image2D img;\n';

    it('leaves a program that loads an image after it stores to it to the CPU path', () => {
      const body = `  ivec2 p = ivec2(gl_GlobalInvocationID.xy);
  imageStore(img, p, vec4(2.0));
  memoryBarrierImage();
  vec4 v = imageLoad(img, p);
  imageStore(img, p, v + vec4(1.0));
`;
      expect(webgl2Plan(programOf(COUNTER, body))).toEqual({
        reason:
          'img is loaded after a store to it in one invocation, which a WebGL2 pass reads from before the dispatch',
      });
    });

    it('leaves a program that stores to an image in a loop that loads it to the CPU path', () => {
      const body = `  for (int i = 0; i < 2; i++) {
    vec4 v = imageLoad(img, ivec2(gl_GlobalInvocationID.xy));
    imageStore(img, ivec2(gl_GlobalInvocationID.xy), v + vec4(1.0));
  }
`;
      expect(webgl2Plan(programOf(COUNTER, body))).toMatchObject({
        reason: expect.stringContaining('img is loaded after'),
      });
    });

    it('leaves a program that loads the image in a helper after a store to the CPU path', () => {
      const helper = 'vec4 read(ivec2 p) { return imageLoad(img, p); }\n';
      const body = `  ivec2 p = ivec2(gl_GlobalInvocationID.xy);
  imageStore(img, p, vec4(2.0));
  imageStore(img, p, read(p));
`;
      expect(webgl2Plan(programOf(COUNTER + helper, body))).toMatchObject({
        reason: expect.stringContaining('img is loaded after'),
      });
    });

    it('reads many calls and nested loops in a time that grows with the program, not with its paths', () => {
      const helpers = Array.from({ length: 4000 }, (_, index) => `void h${index}() {}\n`).join('');
      const calls = Array.from({ length: 4000 }, (_, index) => `  h${index}();\n`).join('');
      const depth = 22;
      const loops = Array.from(
        { length: depth },
        (_, index) => `for (int i${index} = 0; i${index} < 1; i${index}++) {\n`
      );
      const body = `  ivec2 p = ivec2(gl_GlobalInvocationID.xy);
${calls}${loops.join('')}  imageStore(img, p, imageLoad(source, p));
${'}\n'.repeat(depth)}`;
      const source = 'layout(set = 0, binding = 1, r32f) uniform readonly image2D source;\n';
      expect(webgl2Plan(programOf(COUNTER + source + helpers, body))).toMatchObject({ draws: [{}] });
    });

    it('plans a program that loads each texel before it stores to it', () => {
      const body =
        '  ivec2 p = ivec2(gl_GlobalInvocationID.xy);\n  imageStore(img, p, imageLoad(img, p) + vec4(1.0));\n';
      expect(webgl2Plan(programOf(COUNTER, body))).toMatchObject({ draws: [{ target: { kind: 'image' } }] });
    });
  });

  it('leaves a program with a push constant block to the CPU path', () => {
    const params = 'layout(push_constant, std430) uniform Params { float scale; } params;\n';
    const plan = webgl2Plan(programOf(IMAGES + params, STORE));
    expect(plan).toEqual({ reason: 'a push constant block, which the WebGL2 path does not bind' });
  });

  it('leaves a program that asks an image its size to the CPU path', () => {
    const plan = webgl2Plan(programOf(IMAGES, '  ivec2 size = imageSize(dest);\n' + STORE));
    expect(plan).toEqual({ reason: 'a call to imageSize, which the WebGL2 passes do not emit' });
  });

  it('plans a program whose uncalled helper asks an image its size', () => {
    const helper = 'ivec2 sizeOfDest() { return imageSize(dest); }\n';
    const plan = webgl2Plan(programOf(IMAGES + helper, STORE));
    expect(plan).toMatchObject({ draws: [{ target: { kind: 'image', name: 'dest' } }] });
  });

  it('plans a program that builds, folds, multiplies and transposes non-square matrices', () => {
    const body = `  mat2x3 a = mat2x3(2.0) + mat2x3(1.0, 2.0, 3.0, 4.0, 5.0, 6.0);
  mat3x2 b = transpose(a) / 3.0;
  mat3x2 c = matrixCompMult(b, mat3x2(1.0)) - b;
  mat4x2 d = outerProduct(vec2(1.0), vec4(2.0));
  vec3 picked = a * vec2(1.0) + vec3(c * vec3(1.0), 1.0) + vec3((d * vec4(1.0)).xy, float(a == a));
  imageStore(dest, ivec2(gl_GlobalInvocationID.xy), vec4(picked, (b * a)[1].y));
`;
    expect(webgl2Plan(programOf(IMAGES, body))).toMatchObject({ draws: [{ target: { kind: 'image' } }] });
  });

  it('leaves a program whose two images share one binding to the CPU path', () => {
    const shared = `layout(set = 0, binding = 0, r32f) uniform image2D a;
layout(set = 0, binding = 0, r32f) uniform image2D b;
`;
    const body = '  imageStore(a, ivec2(0), vec4(2.0));\n  imageStore(b, ivec2(1, 0), vec4(9.0));\n';
    expect(webgl2Plan(programOf(shared, body))).toEqual({
      reason: 'a and b share set 0, binding 0, which the WebGL2 path draws as two targets',
    });
  });

  describe('a loop', () => {
    const looped = (loop: string) => webgl2Plan(programOf(IMAGES, `${loop} {\n${STORE}  }\n`));
    const UNBOUNDED = { reason: expect.stringContaining('a loop at line 6 that no constant bounds') };

    it.each([
      ['a for that counts up to a constant', 'for (int i = 0; i < 4; i++)'],
      ['a for that counts down by a constant step', 'for (int i = 8; i >= 0; i -= 2)'],
    ])('plans %s', (_, loop) => {
      expect(looped(loop)).toMatchObject({ draws: [{}] });
    });

    const loopedBody = (body: string) => webgl2Plan(programOf(IMAGES, body));

    it('leaves sibling loops whose trips add past what a draw takes to the CPU path', () => {
      const loops = 'for (int i = 0; i < 40000; i++) {}\n'.repeat(2);
      expect(loopedBody(loops + STORE)).toEqual({
        reason: expect.stringContaining('a loop at line 7 that no constant bounds'),
      });
    });

    it('leaves a loop whose calls loop too, past what a draw takes, to the CPU path', () => {
      const helper = `${IMAGES}void fill() {\nfor (int j = 0; j < 300; j++) {\n${STORE}}\n}\n`;
      const plan = webgl2Plan(programOf(helper, 'for (int i = 0; i < 300; i++) {\n  fill();\n}\n'));
      expect(plan).toEqual({ reason: expect.stringContaining('a loop at line 12 that no constant bounds') });
    });

    it.each([
      ['a while', `while (texelFetch(source, ivec2(0), 0).x > 0.5) {\n${STORE}}\n`],
      ['a do', `do {\n${STORE}} while (texelFetch(source, ivec2(0), 0).x > 0.5);\n`],
      [
        'a for whose bound a texture gives',
        `for (int i = 0; i < int(texelFetch(source, ivec2(0), 0).x); i++) {\n${STORE}}\n`,
      ],
      ['a for that steps away from its bound', `for (int i = 0; i < 4; i--) {\n${STORE}}\n`],
      ['a for with no condition', `for (int i = 0; ; i++) {\n${STORE}}\n`],
      ['a for whose uint counter wraps below its bound', `for (uint i = 8u; i >= 0u; i--) {\n${STORE}}\n`],
      [
        'a for whose int counter wraps past its bound',
        `for (int i = 0; i <= 2147483647; i++) {\n${STORE}}\n`,
      ],
      [
        'a for whose float step can round to nothing',
        `for (float x = 0.0; x < 1.0; x += 1e-30) {\n${STORE}}\n`,
      ],
      ['a for of more trips than a draw takes', `for (int i = 0; i < 2147483646; i++) {\n${STORE}}\n`],
      [
        'nested fors whose trips multiply past what a draw takes',
        `for (int i = 0; i < 300; i++) {\nfor (int j = 0; j < 300; j++) {\n${STORE}}\n}\n`,
      ],
      ['a for whose body writes its counter', `for (int i = 0; i < 4; i++) {\n${STORE}  i = 0;\n}\n`],
    ])('leaves %s to the CPU path', (_, body) => {
      expect(loopedBody(body)).toEqual(UNBOUNDED);
    });
  });
});

describe('dispatchReason', () => {
  const program = programOf(IMAGES, STORE);
  const plan = webgl2Plan(program);
  const draws = 'draws' in plan ? plan.draws : [];

  it('runs an image pass whose dispatch is one invocation deep', () => {
    expect(dispatchReason(draws, program, { groups: [4, 4, 1], bindings: [] })).toBeUndefined();
  });

  it('leaves an image pass whose dispatch runs invocations along z to the CPU path', () => {
    expect(dispatchReason(draws, program, { groups: [4, 4, 2], bindings: [] })).toBe(
      'dest is stored by 2 invocations along z, of which a pass per texel runs the first'
    );
  });
});
