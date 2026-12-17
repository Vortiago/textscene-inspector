import { preprocess } from '../preprocess.js';
import { stageLinesOf } from '../stages.js';
import { parseTemplateStage } from '../parseTemplate.js';
import { variantLines } from '../variant.js';

/** The defines of a template that sets none. */
export const NO_DEFINES = { general: '', variant: '', custom: [], hasUniforms: false, codeSections: [] };

/** Parses `text` as a compute stage with no defines. */
export const computeStageOf = (text: string) =>
  parseTemplateStage('compute', preprocess(variantLines(stageLinesOf(text, 't.glsl'), NO_DEFINES)));
