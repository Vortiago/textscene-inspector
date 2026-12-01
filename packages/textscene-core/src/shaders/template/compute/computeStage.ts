import { ownTemplateStage } from '../link.js';
import type { TemplateStageNode } from '../templateTree.js';

/** The compute stage of `file` under the variant `defines`, as Godot's `ShaderRD` builds it. */
export function computeStage(file: string, defines: string): TemplateStageNode {
  return ownTemplateStage(file, 'compute', defines);
}
