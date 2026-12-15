import { convertedLane } from './lanes.js';
import { glslShapeOf } from '../../template/glslTypes.js';
import { parseTemplateStage } from '../../template/parseTemplate.js';
import type { Preprocessed } from '../../template/preprocess.js';
import type { TemplateStageNode } from '../../template/templateTree.js';
import type { ComputeProgram } from '../computeProgram.js';

/** A program that keeps the tokens of its stage, so a dispatch can parse them with its own constants. */
export interface SpecialisableProgram extends ComputeProgram {
  readonly preprocessed?: Preprocessed;
}

/** The stage with each specialisation constant at the dispatch's value, where an array size reads it. */
export function specialisedStage(
  program: SpecialisableProgram,
  given: ReadonlyMap<number, number | boolean>
): TemplateStageNode {
  const { preprocessed } = program;
  const changed = program.specializationConstants.filter(
    (constant) => given.has(constant.id) && given.get(constant.id) !== constant.defaultValue
  );
  if (!preprocessed || changed.length === 0) return program.stage;
  const lanes = new Map(
    changed.map(({ id, type }) => {
      const value = given.get(id)!;
      const scalar = glslShapeOf(type)!.scalar;
      return [id, convertedLane(typeof value === 'boolean' ? 'bool' : scalar, scalar, value)];
    })
  );
  return parseTemplateStage('compute', preprocessed, undefined, lanes);
}
