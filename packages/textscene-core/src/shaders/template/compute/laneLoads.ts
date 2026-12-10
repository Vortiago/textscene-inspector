/** A pass that loads the `r32ui` images a texel pass adds into reads them from that pass's lanes. */
import { variable } from '../../language/lowering/nodes.js';
import type { CallNode, Expression } from '../../language/shaderTree.js';
import { everyExpressionIn, isCall, withExpressionsMapped } from '../../language/treeWalk.js';
import type { TemplateDeclaration, TemplateStageNode } from '../templateTree.js';
import { constructed, glslCall, scalar } from './computeCalls.js';
import { COMPUTE_IMAGE_SIZE, COMPUTE_LANE_IMAGES, COMPUTE_LAYERS_ACROSS } from './texelNames.js';
import { atlasTexel, declaredLanes, lanePick, uniformGlobal } from './texelPasses.js';

/** `stage` with each `imageLoad` of an `r32ui` image on its lane of `compute_lane_images`. */
export function withLaneImageLoads(stage: TemplateStageNode): TemplateStageNode {
  const lanes = declaredLanes(stage);
  const isLaneLoad = (part: Expression): part is CallNode =>
    isCall(part) &&
    part.function === 'imageLoad' &&
    part.operands[0]!.kind === 'variable' &&
    lanes.includes(part.operands[0]!.name);
  const functions = stage.declarations.flatMap((part) => (part.kind === 'function' ? [part] : []));
  if (!functions.some((part) => [...everyExpressionIn(part.body)].some(isLaneLoad))) return stage;
  const loaded = (part: Expression): Expression =>
    isLaneLoad(part) ? laneLoad(part, lanes.indexOf((part.operands[0] as { name: string }).name)) : part;
  const mapped = stage.declarations.map((part): TemplateDeclaration =>
    part.kind === 'function' ? { ...part, body: withExpressionsMapped(part.body, loaded) } : part
  );
  const position = stage.declarations[0]!.position;
  const globals = [
    uniformGlobal('usampler2D', COMPUTE_LANE_IMAGES, position),
    uniformGlobal('ivec3', COMPUTE_IMAGE_SIZE, position),
    uniformGlobal('int', COMPUTE_LAYERS_ACROSS, position),
  ];
  const at = mapped.findIndex((part) => part.kind === 'function');
  return { ...stage, declarations: [...mapped.slice(0, at), ...globals, ...mapped.slice(at)] };
}

/** The lane's value as `imageLoad` reads an `r32ui` texel: `uvec4(value, 0, 0, 1)`. */
function laneLoad(call: CallNode, lane: number): Expression {
  const position = call.position;
  const fetched = glslCall(
    'texelFetch',
    [
      variable(COMPUTE_LANE_IMAGES, 'usampler2D', position),
      atlasTexel(call.operands[1]!, position),
      scalar('int', 0, position),
    ],
    position
  );
  const uint = (value: number) => scalar('uint', value, position);
  return constructed('uvec4', [lanePick(fetched, lane), uint(0), uint(0), uint(1)], position);
}
