import type { InstanceColourRule } from '../../godot/rendering/globalShaderBuffer.js';
import type { UniformNode } from '../language/shaderTree.js';
import { parameterVariants } from './materialParameters.js';
import {
  globalShaderUniformsFor,
  type GlobalShaderUniforms,
  type InstanceUpdate,
} from './globalShaderUniforms.js';
import { InstanceUniforms } from './instanceUniforms.js';
import type { Variant } from '../../godot/variant/value/variant.js';
import type { NodeInstanceValues } from './nodeInstanceValues.js';
import { FIRST_MATERIAL, type MaterialOrder } from './materialOrder.js';

interface DrawnMaterial {
  readonly declarations: readonly UniformNode[];
  readonly order: MaterialOrder;
}

const byAppendOrder = ({ order: first }: DrawnMaterial, { order: second }: DrawnMaterial) =>
  first.surface - second.surface || first.pass - second.pass;

/** One node's instance uniforms over the materials its surfaces draw. */
export class NodeInstanceUniforms implements InstanceUpdate {
  readonly uniforms: InstanceUniforms;
  /** Written only by `addMaterial` and its remover: an entry per add, so each surface holds its own. */
  private readonly materials = new Set<DrawnMaterial>();
  /** Written only by `setValues`: the node's values, without a NIL, which resets a name to its default. */
  private values: ReadonlyMap<string, Variant> = new Map();

  constructor(
    private readonly storage: GlobalShaderUniforms,
    colourRule: InstanceColourRule
  ) {
    this.uniforms = new InstanceUniforms(storage, colourRule);
  }

  /** The node's `instance_shader_parameters`, as texts. */
  setValues(texts: Readonly<Record<string, string>>): void {
    const values = Object.entries(parameterVariants(texts) as Record<string, Variant>);
    // A node's NIL resets the uniform to its default (`visual_instance_3d.cpp:397-400`).
    this.values = new Map(values.filter(([, value]) => value.type !== 'NIL'));
    this.storage.queueUpdate(this);
  }

  /** Adds the uniforms of the material at `order`, until the returned function removes them. */
  addMaterial(declarations: readonly UniformNode[], order = FIRST_MATERIAL): () => void {
    const material = { declarations, order };
    this.materials.add(material);
    this.storage.queueUpdate(this);
    return () => {
      this.materials.delete(material);
      this.storage.queueUpdate(this);
    };
  }

  free(): void {
    this.storage.dequeue(this);
    this.uniforms.free();
  }

  /** Rebuilt whole, as Godot loads a node with every material at once (`renderer_scene_cull.cpp:4062`). */
  update(): void {
    this.uniforms.clear();
    for (const [name, value] of this.values) this.uniforms.set(name, value);
    this.uniforms.materialsStart();
    const inAppendOrder = [...this.materials].sort(byAppendOrder);
    for (const { declarations } of inAppendOrder) this.uniforms.materialsAppend(declarations);
    this.uniforms.materialsFinish();
  }
}

/** The slots of `node`, made by the first shader module that reads them, in the buffer `context` reads. */
export function nodeInstanceUniformsOf(
  node: NodeInstanceValues,
  context: WebGL2RenderingContext
): NodeInstanceUniforms {
  if (node.uniforms) return node.uniforms;
  node.uniforms = new NodeInstanceUniforms(globalShaderUniformsFor(context, node.buffer), node.buffer);
  node.uniforms.setValues(node.values);
  return node.uniforms;
}
