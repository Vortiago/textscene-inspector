import { withCompileWork } from '../../language/compileWork.js';
import { describe, expect, it } from 'vitest';
import { parseTemplateStage } from '../parseTemplate.js';
import { preprocess } from '../preprocess.js';
import { printTemplateStage } from '../printTemplate.js';
import { variantLines } from '../variant.js';
import { withGroupCallsInlined } from './groupCalls.js';

/** The steps a compile may take, as `compileWork.ts` sets them. */
const STEPS_AT_MOST = 1_048_576;

const NO_DEFINES = { general: '', variant: '', custom: [], hasUniforms: false, codeSections: [] };

function stageOf(text: string) {
  const lines = text.split('\n').map((line, index) => ({ text: line, file: 't.glsl', line: index + 1 }));
  return parseTemplateStage('compute', preprocess(variantLines(lines, NO_DEFINES)));
}

const IMAGE = 'layout(r16f) uniform restrict writeonly image2D dest;\nshared float cache[4];\n';

/** Helpers that write `n` themselves or through a callee, `hits` by an atomic, or their `inout` operand. */
const TOUCHES = [
  'int n = 0;',
  'shared int hits;',
  'bool count() {\natomicAdd(hits, 1);\nreturn gl_GlobalInvocationID.x == 0u;\n}',
  'bool touch() {\nn++;\nreturn gl_GlobalInvocationID.x == 0u;\n}',
  'void bump() {\nn++;\n}',
  'bool touchByCallee() {\nbump();\nreturn gl_GlobalInvocationID.x == 0u;\n}',
  'bool mark(inout int k) {\nk++;\nreturn gl_GlobalInvocationID.x == 0u;\n}',
  '',
].join('\n');

const mainText = (text: string) =>
  printTemplateStage(withGroupCallsInlined(stageOf(IMAGE + text))).split('void main()')[1]!;

/** A sum of `read` calls from `first` to `end`, bracketed in halves so its tree stays shallow. */
function balancedSum(first: number, end: number): string {
  if (end - first === 1) return `read(${first % 4})`;
  const middle = Math.floor((first + end) / 2);
  return `(${balancedSum(first, middle)} + ${balancedSum(middle, end)})`;
}

describe('withGroupCallsInlined', () => {
  it("splices a void call that stores into main, each parameter a local set to the call's operand", () => {
    const text = mainText(
      'void put(vec4 v, ivec2 p) {\nv = v * 2.0;\nimageStore(dest, p, v);\n}\nvoid main() {\nput(vec4(1.0), ivec2(gl_GlobalInvocationID.xy));\n}'
    );
    expect(text).toContain('vec4 lowered_v_1 = vec4(1.0);');
    expect(text).toContain('(lowered_v_1 = (lowered_v_1 * 2.0));');
    expect(text).toContain('imageStore(dest, lowered_p_1, lowered_v_1);');
    expect(text).not.toMatch(/put\(/);
  });

  it('keeps the barrier of a spliced call at the top of main', () => {
    const text = mainText(
      'void fill() {\ncache[0] = 1.0;\nbarrier();\n}\nvoid main() {\nfill();\nimageStore(dest, ivec2(0), vec4(cache[0]));\n}'
    );
    expect(text).toMatch(/^ \{\n\t\(cache\[0\] = 1\.0\);\n\tbarrier\(\);/);
  });

  it("gives a value call's result through a local that its last return sets", () => {
    const text = mainText(
      'float twice(int i) {\nfloat c = cache[i];\nreturn c * 2.0;\n}\nvoid main() {\nimageStore(dest, ivec2(0), vec4(twice(1) + 1.0));\n}'
    );
    expect(text).toContain('float lowered_c_1 = cache[lowered_i_1];');
    expect(text).toContain('(lowered_twice_1 = (lowered_c_1 * 2.0));');
    expect(text).toContain('imageStore(dest, ivec2(0), vec4((lowered_twice_1 + 1.0)));');
  });

  it('splices a void call whose operand calls a spliced value function', () => {
    const text = mainText(
      'float load(int i) {\nreturn cache[i];\n}\nvoid put(float v) {\nimageStore(dest, ivec2(0), vec4(v));\n}\nvoid main() {\nput(load(1));\n}'
    );
    expect(text).toContain('float lowered_v_1 = lowered_load_1;');
    expect(text).not.toMatch(/(put|load)\(/);
  });

  it.each([
    'gl_GlobalInvocationID.x',
    'gl_LocalInvocationID.x',
    'gl_WorkGroupID.x',
    'gl_LocalInvocationIndex',
  ])('splices a call that reads %s, which a pass may redeclare in main', (id) => {
    const text = mainText(
      `float id() {\nreturn float(${id});\n}\nvoid main() {\nimageStore(dest, ivec2(0), vec4(id()));\n}`
    );
    expect(text).not.toMatch(/id\(\)/);
  });

  it.each([
    ['the right of &&', 'bool b = gl_GlobalInvocationID.x != 0u && touch();'],
    ['a branch of ?:', 'bool b = gl_GlobalInvocationID.x != 0u ? touch() : false;'],
    ['a write before it', 'bool b = (n++ == 0) == touch();'],
    ['a read before it of state it writes', 'bool b = (n == 0) == touch();'],
    ['a read before it of state its callee writes', 'bool b = (n == 0) == touchByCallee();'],
    ['a read before it of its inout operand', 'int k = 0;\nbool b = (k == 0) == mark(k);'],
    ['an atomic before it', 'bool b = (atomicAdd(hits, 1) == 0) == touch();'],
    ['a read before it of memory its atomic writes', 'bool b = (hits == 0) == count();'],
  ])('refuses to splice a call in %s, which would run it out of turn', (_, line) => {
    expect(() =>
      mainText(`${TOUCHES}void main() {\n${line}\nimageStore(dest, ivec2(0), vec4(float(n)));\n}`)
    ).toThrow(/to splice it into main|beside a spliced call/);
  });

  it.each([
    ['after it', 'bool b = touch() == (n == 0);'],
    ['before it, of state it leaves alone', 'int k = 0;\nbool b = (k == 0) == touch();'],
  ])('splices a call with a read %s', (_, line) => {
    const text = mainText(`${TOUCHES}void main() {\n${line}\nimageStore(dest, ivec2(0), vec4(float(n)));\n}`);
    expect(text).not.toMatch(/touch\(\)/);
  });

  it.each([
    ['', 'return g + float(gl_GlobalInvocationID.x);'],
    [
      ' past a block that declares its own',
      '{\nfloat g = 1.0;\n}\nreturn g + float(gl_GlobalInvocationID.x);',
    ],
  ])('refuses to splice a call whose global a local of main hides%s', (_, body) => {
    expect(() =>
      mainText(
        `float g = 7.0;\nfloat id() {\n${body}\n}\nvoid main() {\nfloat g = 3.0;\nimageStore(dest, ivec2(0), vec4(id()));\n}`
      )
    ).toThrow(/hides the global g/);
  });

  it('splices a call whose local shares a name with a local of main', () => {
    const text = mainText(
      'float id() {\nfloat g = 1.0;\nreturn g + float(gl_GlobalInvocationID.x);\n}\nvoid main() {\nfloat g = 3.0;\nimageStore(dest, ivec2(0), vec4(id() + g));\n}'
    );
    expect(text).not.toMatch(/id\(\)/);
  });

  it("renames an else branch's read to the local before the if, not the then branch's local of its name", () => {
    const text = mainText(
      'void put(int k) {\nfloat v = 1.0;\nif (k == 0) float v = 2.0; else imageStore(dest, ivec2(0), vec4(v));\n}\nvoid main() {\nput(0);\n}'
    );
    expect(text).toContain('float lowered_v_1 = 1.0;');
    expect(text).toContain('imageStore(dest, ivec2(0), vec4(lowered_v_1));');
  });

  it("renames a later switch label's read of an earlier label's local", () => {
    const text = mainText(
      'void put(int k) {\nswitch (k) {\ncase 0: float v = 1.0;\ncase 1: imageStore(dest, ivec2(0), vec4(v)); break;\n}\n}\nvoid main() {\nput(0);\n}'
    );
    expect(text).toMatch(/float (lowered_v_\d+) = 1\.0;[^]*imageStore\(dest, ivec2\(0\), vec4\(\1\)\);/);
  });

  it('gives a spliced local a name that no global the call reads takes', () => {
    const text = mainText(
      'float lowered_g_1 = 7.0;\nfloat id() {\nfloat g = 1.0;\nreturn lowered_g_1 + float(gl_GlobalInvocationID.x);\n}\nvoid main() {\nimageStore(dest, ivec2(0), vec4(id()));\n}'
    );
    expect(text).not.toMatch(/float lowered_g_1 = 1\.0/);
  });

  it('splices a call in a later declarator after the declarators before it', () => {
    const text = mainText(
      'int n = 0;\nint id() {\nreturn n + int(gl_GlobalInvocationID.x);\n}\nvoid main() {\nint a = n++, b = id();\nimageStore(dest, ivec2(0), vec4(float(b)));\n}'
    );
    expect(text.indexOf('int a = n++;')).toBeGreaterThanOrEqual(0);
    expect(text.indexOf('int a = n++;')).toBeLessThan(text.indexOf('lowered_id_1 ='));
  });

  it('leaves a call of a function that touches no group state', () => {
    const text = mainText(
      'float half_of(float v) {\nreturn v * 0.5;\n}\nvoid main() {\nimageStore(dest, ivec2(0), vec4(half_of(1.0)));\n}'
    );
    expect(text).toContain('half_of(1.0)');
  });

  it('splices many calls in one statement in a time that grows with the calls, not their square', () => {
    const calls = balancedSum(0, 3000);
    const text = mainText(
      `float read(int i) {\nreturn cache[i];\n}\nvoid main() {\nimageStore(dest, ivec2(0), vec4(${calls}));\n}`
    );
    expect(text).not.toMatch(/read\(/);
  });

  it('refuses calls whose splices pass the compile work, before it builds them', () => {
    const chain = Array.from(
      { length: 20 },
      (_, index) => `void f${19 - index}() {\nf${20 - index}();\nf${20 - index}();\n}\n`
    ).join('');
    const last = 'void f20() {\nimageStore(dest, ivec2(0), vec4(1.0));\n}\n';
    expect(() => withCompileWork(() => mainText(`${last}${chain}void main() {\nf0();\n}`))).toThrow(
      `compile work: expected at most ${STEPS_AT_MOST} steps`
    );
  });

  it('refuses a call with an early return, which a splice cannot end', () => {
    expect(() =>
      mainText('void put(int i) {\nif (i > 0) {\nreturn;\n}\ncache[i] = 1.0;\n}\nvoid main() {\nput(1);\n}')
    ).toThrow('expected put to return only at its end, to splice it into main, found a return at line 5');
  });

  it('splices a chain of calls whose last stores, though each is declared before the one it calls', () => {
    const text = mainText(
      'void a();\nvoid b();\nvoid a() {\nb();\n}\nvoid b() {\nimageStore(dest, ivec2(0), vec4(1.0));\n}\nvoid main() {\na();\n}'
    );
    expect(text).toContain('imageStore(dest, ivec2(0), vec4(1.0));');
    expect(text).not.toMatch(/\b[ab]\(\)/);
  });
});
