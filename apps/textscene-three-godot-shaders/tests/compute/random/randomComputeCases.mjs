import {
  BITS_OF,
  LANE_COUNT,
  parameterBits,
  PROBE_TYPES,
  probeSignature,
  readArgument,
  resultLane,
} from '../../../../../scripts/godot-probes/probeShader.mjs';
import { WORD_BYTES, wordsHex } from '../caseResources.mjs';
import { floatLaneTolerance, hasFloatLanes, integerLaneTolerance } from './callClassTolerance.mjs';
import { RANDOM_PROGRAMS } from '../../random/randomSet.mjs';

const SHADER = 'random.glsl';

/** The probe's `probe` function as a compute program: one invocation per input row, each lane's bits out. */
function computeText(program) {
  const { returns, parameters } = probeSignature(program.source);
  const size = LANE_COUNT[returns];
  const inputs = parameters.map(
    (_type, index) =>
      `layout(set = 0, binding = ${index + 1}, std430) buffer P${index} { uint p${index}[]; };`
  );
  const argumentList = parameters.map((type, index) => readArgument(type, index)).join(', ');
  return `#[compute]
#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0, std430) buffer Results { uint words[]; } results;
${inputs.join('\n')}
${program.source}
void main() {
  int row = int(gl_GlobalInvocationID.x);
  ${returns} result = probe(${argumentList});
  for (int lane = 0; lane < ${size}; lane++) results.words[row * ${size} + lane] = ${BITS_OF[PROBE_TYPES[returns].scalar](resultLane(returns))};
}
`;
}

const laneTolerance = (program) =>
  hasFloatLanes(program.source)
    ? floatLaneTolerance(program.callClasses)
    : integerLaneTolerance(program.callClasses);

/** One random program of the shading language transpiler's tests, run as a compute dispatch. */
export function randomComputeCase(program) {
  const { returns } = probeSignature(program.source);
  const rows = program.inputs.length;
  const results = {
    set: 0,
    binding: 0,
    type: 'storage buffer',
    bytes: '00'.repeat(rows * LANE_COUNT[returns] * WORD_BYTES),
  };
  const inputs = parameterBits(program).map((bits, index) => ({
    set: 0,
    binding: index + 1,
    type: 'storage buffer',
    bytes: wordsHex(bits.map((text) => Number.parseInt(text, 16))),
  }));
  return {
    name: `random ${program.name}`,
    files: { [SHADER]: computeText(program) },
    shader: SHADER,
    resources: [results, ...inputs],
    dispatches: [{ groups: [rows, 1, 1] }],
    compare: { '0:0': laneTolerance(program) },
  };
}

export const COMPUTE_CASES = RANDOM_PROGRAMS.map(randomComputeCase);
