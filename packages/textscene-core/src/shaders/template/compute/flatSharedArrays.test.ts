import { describe, expect, it } from 'vitest';
import { parseTemplateStage } from '../parseTemplate.js';
import { preprocess } from '../preprocess.js';
import { printTemplateStage } from '../printTemplate.js';
import { variantLines } from '../variant.js';
import { withFlatSharedArrays } from './flatSharedArrays.js';

const NO_DEFINES = { general: '', variant: '', custom: [], hasUniforms: false, codeSections: [] };

function stageOf(text: string) {
  const lines = text.split('\n').map((line, index) => ({ text: line, file: 't.glsl', line: index + 1 }));
  return parseTemplateStage('compute', preprocess(variantLines(lines, NO_DEFINES)));
}

describe('withFlatSharedArrays', () => {
  it('declares a shared array of arrays as one array of every element', () => {
    const stage = stageOf('shared float cache[4][8][2];\nvoid main() {\ncache[1][2][1] = 1.0;\n}');
    expect(printTemplateStage(withFlatSharedArrays(stage))).toContain('shared float cache[64];');
  });

  it('reads and writes an element at its row-major index', () => {
    const stage = stageOf(
      'shared vec4 cache[16][16];\nvoid main() {\nint x = 1;\ncache[x][2] = cache[x + 1][3];\n}'
    );
    expect(printTemplateStage(withFlatSharedArrays(stage))).toContain(
      '(cache[((x * 16) + 2)] = cache[(((x + 1) * 16) + 3)]);'
    );
  });

  it('reads an element of a uint index as an int index', () => {
    const stage = stageOf('shared float cache[2][2];\nvoid main() {\nuint i = 1u;\ncache[i][i] = 0.0;\n}');
    expect(printTemplateStage(withFlatSharedArrays(stage))).toContain('cache[((int(i) * 2) + int(i))]');
  });

  it('leaves a stage whose shared arrays have one dimension as it is', () => {
    const stage = stageOf('shared float cache[4];\nvoid main() {\ncache[1] = 1.0;\n}');
    expect(withFlatSharedArrays(stage)).toBe(stage);
  });

  it('refuses a read of a whole inner array, which no flat index names', () => {
    const stage = stageOf('shared float cache[2][2];\nvoid main() {\nfloat row[2] = cache[1];\n}');
    expect(() => withFlatSharedArrays(stage)).toThrow(
      'expected an element of the shared array cache at line 3, found a read of an inner array'
    );
  });
});
