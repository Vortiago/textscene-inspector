import { describe, expect, it } from 'vitest';
import { parseTemplateStage } from '../parseTemplate.js';
import { preprocess } from '../preprocess.js';
import { printTemplateStage } from '../printTemplate.js';
import { variantLines } from '../variant.js';
import { computePasses } from './computePasses.js';

const NO_DEFINES = { general: '', variant: '', custom: [], hasUniforms: false, codeSections: [] };

/** The compute stage of `main`, over a buffer of items of two texels after a header of one. */
function stageOf(main: string) {
  const text = [
    'layout(local_size_x = 64, local_size_y = 1, local_size_z = 1) in;',
    'struct Item {\n\tvec4 colour;\n\tvec3 speed;\n\tuint flags;\n};',
    'layout(set = 0, binding = 0, std430) restrict buffer Items {\n\tuint count;\n\tItem data[];\n} items;',
    `void main() {\n${main}\n}`,
  ].join('\n');
  const lines = text.split('\n').map((line, index) => ({ text: line, file: 't.glsl', line: index + 1 }));
  return parseTemplateStage('compute', preprocess(variantLines(lines, NO_DEFINES)));
}

const mainText = (stage: ReturnType<typeof stageOf>) => printTemplateStage(stage).split('void main()')[1]!;

const OWN_ELEMENT = 'uint i = gl_GlobalInvocationID.x;\nif (i >= 8u) {\nreturn;\n}';

describe('computePasses of a stage that writes its own element of a buffer', () => {
  it('draws one point pass, which a uniform points at each texel of the element in turn', () => {
    const stage = stageOf(`${OWN_ELEMENT}\nitems.data[i].colour = vec4(1.0);`);
    expect(computePasses(stage).map((pass) => pass.target)).toEqual([
      { kind: 'element', buffer: 'items', texels: 2, firstTexel: 1 },
    ]);
  });

  it('reads and writes the element through one local, loaded where the stage first reaches it', () => {
    const stage = stageOf(`${OWN_ELEMENT}\nitems.data[i].speed += items.data[i].colour.xyz;`);
    const text = mainText(computePasses(stage)[0]!.stage);
    expect(text).toContain('items_element = items.data[i];');
    expect(text).toContain('(items_element.speed += items_element.colour.xyz)');
    expect(text).not.toContain('items.data[i].speed');
  });

  it('keeps the words of the texel the uniform names, from the members that lie in it', () => {
    const stage = stageOf(`${OWN_ELEMENT}\nitems.data[i].flags = 1u;`);
    const text = mainText(computePasses(stage)[0]!.stage);
    const words =
      'uvec4(floatBitsToUint(items_element.speed.x), floatBitsToUint(items_element.speed.y), floatBitsToUint(items_element.speed.z), items_element.flags)';
    expect(text.replace(/\s+/g, ' ')).toContain(`if ((compute_texel == 1)) { (compute_value = ${words});`);
  });

  it('places an invocation that returns before it reaches the element off the target', () => {
    const stage = stageOf(`${OWN_ELEMENT}\nitems.data[i].flags = 1u;`);
    const text = mainText(computePasses(stage)[0]!.stage);
    expect(text).toMatch(/if \(items_touched\) \{/);
  });

  it('reads an element other than its own from the buffer as it was', () => {
    const stage = stageOf(`${OWN_ELEMENT}\nitems.data[i].colour = items.data[0].colour;`);
    expect(mainText(computePasses(stage)[0]!.stage)).toContain(
      '(items_element.colour = items.data[0].colour)'
    );
  });

  it('refuses writes into two elements of the buffer', () => {
    const stage = stageOf(`${OWN_ELEMENT}\nitems.data[i].flags = 1u;\nitems.data[i + 1u].flags = 2u;`);
    expect(() => computePasses(stage)).toThrow(
      'expected each write of the buffer items into one element, found items.data[i] and items.data[(i + 1u)]'
    );
  });

  it('refuses an element whose index changes after the stage first reaches it', () => {
    const stage = stageOf(`${OWN_ELEMENT}\nitems.data[i].flags = 1u;\ni += 1u;\nitems.data[i].flags = 2u;`);
    expect(() => computePasses(stage)).toThrow(
      'expected the index i of the element of items to hold from its first read, at line 17'
    );
  });
});
