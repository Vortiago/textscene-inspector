import { attribute, float, instanceIndex, int, length, max, vec2 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { emitTemplateStage, type StageResult } from '../template/emitTemplate.js';
import type { LinkedProgram } from '../template/linkedProgram.js';
import { StageLocals } from '../template/stageVaryings.js';
import { VERTEX_ID_ATTRIBUTE } from '../template/surfaceAttributes.js';
import type { TemplateStageNode } from '../template/templateTree.js';
import { vertexAttributes, type ClipStep } from '../template/vulkanStage.js';
import type { Float, Stacked, Vec2, Vec4 } from '../tslTypes.js';
import { LINE_SIDE_ATTRIBUTE, towardAttribute } from './rectangularLines.js';

/** The shortest line length that still has a direction, in viewport pixels. */
const SHORTEST_ALONG = 1e-6;

/** `gl_VertexIndex` and `gl_InstanceIndex` of a `rectangularLines` corner's end, as Godot counts them. */
export const lineIndices = (attributeOf: (name: string) => string = (name) => name): [string, Node][] => [
  ['gl_VertexIndex', int(attribute(attributeOf(VERTEX_ID_ATTRIBUTE), 'float')) as unknown as Node],
  ['gl_InstanceIndex', int(instanceIndex) as unknown as Node],
];

/** Moves each `rectangularLines` corner half a viewport pixel across the line both vertex stages place. */
export function rectangularLineStep(
  { resources, parameterValues }: Pick<LinkedProgram, 'resources' | 'parameterValues'>,
  vertexStage: TemplateStageNode,
  viewportPixels: Vec2,
  position: StageResult
): ClipStep {
  const toward = emitTemplateStage(
    vertexStage,
    new Map([
      ...parameterValues,
      ...vertexAttributes(vertexStage, towardAttribute),
      ...lineIndices(towardAttribute),
    ]),
    position,
    { ...resources, varyings: new StageLocals() }
  ).result as unknown as Vec4;
  const side = attribute(LINE_SIDE_ATTRIBUTE, 'float') as unknown as Float;
  return (clip) => {
    const along = toward.xy.div(toward.w).sub(clip.xy.div(clip.w)).mul(viewportPixels);
    const across = vec2(along.y.negate(), along.x).div(max(length(along), float(SHORTEST_ALONG)));
    (clip.xy.addAssign(across.mul(side).div(viewportPixels).mul(clip.w)) as unknown as Stacked).toStack();
  };
}
