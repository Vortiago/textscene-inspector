import { useLayoutEffect, useRef } from 'react';
import type { WebGLRenderer } from 'three';
import type { UniformNode } from '../../shaders/language/shaderTree.js';
import type { InstanceUniforms } from '../../shaders/uniforms/instanceUniforms.js';
import type { MaterialOrder } from '../../shaders/uniforms/materialOrder.js';
import type { nodeInstanceUniformsOf } from '../../shaders/uniforms/nodeInstanceUniforms.js';
import type { NodeInstanceValues } from '../../shaders/uniforms/nodeInstanceValues.js';
import type { TranspiledUniform } from '../../shaders/uniforms/transpiledUniform.js';
import { useOptionalHierarchy } from '../contexts/HierarchyContext.js';
import { holdInstanceDefaults } from './drawnDefaults.js';

interface InstanceModule {
  readonly nodeInstanceUniformsOf: typeof nodeInstanceUniformsOf;
}

/** A material without instance uniforms needs no slots, declaration list or deferred update. */
export function useInstanceMaterial(
  module: InstanceModule | null,
  node: NodeInstanceValues | null,
  path: string | null,
  parameters: ReadonlyMap<string, TranspiledUniform> | undefined,
  gl: WebGLRenderer,
  invalidate: () => void,
  order?: MaterialOrder
): void {
  const graph = useOptionalHierarchy()?.sceneGraph;
  const bound = useRef<InstanceUniforms | null>(null);
  useLayoutEffect(() => {
    if (!module || !node || !parameters) return;
    let declarations: UniformNode[] | undefined;
    for (const { declaration } of parameters.values()) {
      if (declaration.scope === 'instance') (declarations ??= []).push(declaration);
    }
    if (!declarations) return;
    const instance = module.nodeInstanceUniformsOf(node, gl.getContext() as WebGL2RenderingContext);
    const remove = instance.addMaterial(declarations, order);
    bound.current = instance.uniforms;
    invalidate();
    return () => {
      bound.current = null;
      remove();
    };
  }, [module, node, parameters, gl, invalidate, order]);

  // A reparse moves the lookup to the new graph even when the material stays bound.
  useLayoutEffect(() => {
    if (bound.current && graph && path != null) return holdInstanceDefaults(graph, path, bound.current);
  }, [module, node, parameters, gl, invalidate, order, graph, path]);
}
