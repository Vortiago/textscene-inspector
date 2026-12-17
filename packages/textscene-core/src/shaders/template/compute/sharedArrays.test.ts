import { describe, expect, it } from 'vitest';
import { parseTemplateStage } from '../parseTemplate.js';
import { preprocess } from '../preprocess.js';
import { stageLinesOf } from '../stages.js';
import { variantLines } from '../variant.js';
import { isSharedGlobal, sharedNamesOf } from './sharedArrays.js';

const NO_DEFINES = { general: '', variant: '', custom: [], hasUniforms: false, codeSections: [] };

const stageOf = (text: string) =>
  parseTemplateStage('compute', preprocess(variantLines(stageLinesOf(text, 't.glsl'), NO_DEFINES)));

describe('sharedNamesOf', () => {
  it('names each variable of every shared declaration', () => {
    const stage = stageOf('shared float a[4], b[2];\nshared vec4 c[8];\nvoid main() {}');
    expect([...sharedNamesOf(stage)]).toEqual(['a', 'b', 'c']);
  });

  it('names no private global', () => {
    const stage = stageOf('float scratch[4];\nvoid main() {}');
    expect(sharedNamesOf(stage).size).toBe(0);
  });
});

describe('isSharedGlobal', () => {
  it('holds for a shared global and not for a function', () => {
    const stage = stageOf('shared float a[4];\nvoid main() {}');
    expect(stage.declarations.map(isSharedGlobal)).toEqual([true, false]);
  });
});
