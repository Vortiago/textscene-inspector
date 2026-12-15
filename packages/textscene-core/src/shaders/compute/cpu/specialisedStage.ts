import { convertedLane } from './lanes.js';
import { glslShapeOf } from '../../template/glslTypes.js';
import { parseTemplateStage } from '../../template/parseTemplate.js';
import type { Scalar } from '../../language/shaderTree.js';
import type { Preprocessed } from '../../template/preprocess.js';
import type { TemplateStageNode } from '../../template/templateTree.js';
import { specialisedWorkgroupSize, type ComputeProgram } from '../computeProgram.js';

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
  const lanes = new Map([...changedConstants(program, given), ...changedWorkgroupAxes(program, given)]);
  if (!preprocessed || lanes.size === 0) return program.stage;
  return parseTemplateStage('compute', preprocessed, undefined, lanes);
}

function changedConstants(program: ComputeProgram, given: ReadonlyMap<number, number | boolean>) {
  return program.specializationConstants
    .filter(({ id, defaultValue }) => given.has(id) && given.get(id) !== defaultValue)
    .map(({ id, type }): [number, Scalar] => {
      const value = given.get(id)!;
      const scalar = glslShapeOf(type)!.scalar;
      return [id, convertedLane(typeof value === 'boolean' ? 'bool' : scalar, scalar, value)];
    });
}

/** The `local_size_*_id` axes the dispatch resizes, as an array may take its size from `gl_WorkGroupSize`. */
function changedWorkgroupAxes(program: ComputeProgram, given: ReadonlyMap<number, number | boolean>) {
  const sizes = specialisedWorkgroupSize(program, (id) => given.get(id));
  return program.workgroup
    .map(({ size, id }, axis): [number, Scalar] | undefined =>
      id === undefined || sizes[axis] === size ? undefined : [id, sizes[axis]!]
    )
    .filter((entry) => entry !== undefined);
}
