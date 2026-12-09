import { context } from 'three/tsl';
import type { Node, NodeMaterial } from 'three/webgpu';
import type { TemplateStageNode } from '../template/templateTree.js';

/** A stage pair of one variant: the clip position, and the fragment's colour, emitted when asked. */
export interface EmittedStages {
  readonly position: Node;
  readonly isPositionInvariant: boolean;
  /** The fragment stage's colour under the variant's defines or `defines`, with `inputs` over its globals. */
  readonly fragment: (defines?: string, inputs?: ReadonlyMap<string, Node>) => Node;
  /** The fragment stage's Godot depth: its `DEPTH`, or the fragment's own where the shader writes none. */
  readonly depth: () => Node;
  /** The fragment stage's `normal_roughness_output_buffer`, in a variant that writes one. */
  readonly normalRoughness: () => Node;
  /** `specular_buffer`'s light with `diffuse_buffer`'s strength, in a variant that writes them apart. */
  readonly separateSpecular: () => Node;
}

/** Whether `stage` declares `invariant gl_Position;` (`scene_forward_clustered.glsl:185`). */
export const declaresInvariantPosition = (stage: TemplateStageNode): boolean =>
  stage.declarations.some(
    (declaration) => declaration.kind === 'invariant' && declaration.names.includes('gl_Position')
  );

/** Draws `material` at the clip position of `stages`, kept invariant where the template asks. */
export function setPosition(material: NodeMaterial, stages: EmittedStages): void {
  material.vertexNode = stages.position;
  if (stages.isPositionInvariant) material.contextNode = context({ invariant: true });
}
