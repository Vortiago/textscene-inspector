import type { UniformNode } from '../../shaders/language/shaderTree';
import { parameterVariants } from '../../shaders/uniforms/materialParameters';
import type { GlobalShaderUniforms } from '../../shaders/uniforms/globalShaderUniforms';
import { InstanceUniforms } from '../../shaders/uniforms/instanceUniforms';
import type { Variant } from '../../godot/variant/value/variant';

/** One node's instance uniforms over the materials its surfaces draw, in the order they mount. */
export class NodeInstanceUniforms {
  readonly uniforms: InstanceUniforms;
  /** Written only by `addMaterial` and its remover: an entry per add, so each surface holds its own. */
  private readonly materials = new Set<{ readonly declarations: readonly UniformNode[] }>();
  /** Written only by `setValues`: the names the node gave a value. */
  private valueNames: readonly string[] = [];

  constructor(storage?: GlobalShaderUniforms) {
    this.uniforms = new InstanceUniforms(storage);
  }

  /** The node's `instance_shader_parameters`, as texts: a dropped name resets to its default. */
  setValues(texts: Readonly<Record<string, string>>): void {
    const values = parameterVariants(texts) as Record<string, Variant>;
    for (const name of this.valueNames)
      if (!(name in values)) this.uniforms.set(name, this.uniforms.defaultOf(name));
    // A node's NIL resets the uniform to its default (`visual_instance_3d.cpp:397-400`).
    for (const [name, value] of Object.entries(values))
      this.uniforms.set(name, value.type === 'NIL' ? this.uniforms.defaultOf(name) : value);
    this.valueNames = Object.keys(values);
  }

  /** Adds one material's uniforms (`materials_append`), until the returned function removes them. */
  addMaterial(declarations: readonly UniformNode[]): () => void {
    const material = { declarations };
    this.materials.add(material);
    this.refresh();
    return () => {
      this.materials.delete(material);
      this.refresh();
    };
  }

  /** `_update_instance_shader_uniforms_from_material` (`renderer_scene_cull.cpp:4062-4198`). */
  private refresh(): void {
    this.uniforms.materialsStart();
    for (const { declarations } of this.materials) this.uniforms.materialsAppend(declarations);
    this.uniforms.materialsFinish();
  }
}
