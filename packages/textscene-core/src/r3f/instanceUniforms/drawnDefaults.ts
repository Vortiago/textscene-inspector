import { perObject } from '@textscene/utils/perObject';
import type { SceneGraph } from '../../core/SceneGraph.js';
import { componentsOf, isStructVariant } from '../../godot/variant/value/mathLayout.js';
import type { Variant } from '../../godot/variant/value/variant.js';
import { VARIANT_TYPE as T } from '../../godot/variant/variantType.js';
import type { VariantValue } from '../../godot/variant/variantValue.js';
import type { InstanceUniforms } from '../../shaders/uniforms/instanceUniforms.js';

/** Each scene text has its own paths. A path can have several views and several materials per view. */
const instancesOf = perObject((_graph: SceneGraph) => new Map<string, InstanceUniforms[]>());

/** Lets a host read the same declarations a draw sees, until this material leaves. */
export function holdInstanceDefaults(
  graph: SceneGraph,
  path: string,
  uniforms: InstanceUniforms
): () => void {
  const paths = instancesOf(graph);
  let views = paths.get(path);
  if (!views) paths.set(path, (views = []));
  views.push(uniforms);
  return () => {
    const index = views.indexOf(uniforms);
    if (index < 0) return;
    views.splice(index, 1);
    if (views.length === 0) paths.delete(path);
  };
}

/** A shader's scalar, flags, vector or colour in the form the live scene's property getters read. */
export function drawnInstanceDefault(
  graph: SceneGraph,
  path: string,
  name: string
): VariantValue | undefined {
  const views = instancesOf(graph).get(path);
  if (!views) return undefined;
  for (const instance of views) {
    const value = instance.defaultOf(name);
    if (value) return instanceDefaultValue(value);
  }
  return undefined;
}

/** @canonical The scene property value of a shader's instance default */
export function instanceDefaultValue(value: Variant): VariantValue | undefined {
  if (value.type === 'BOOL') return { type: T.BOOL, value: value.value };
  if (value.type === 'INT') return { type: T.INT, value: Number(value.value) };
  if (value.type === 'FLOAT') return { type: T.FLOAT, value: value.value };
  if (isStructVariant(value)) return { type: T[value.type], value: componentsOf(value) };
  return undefined;
}
