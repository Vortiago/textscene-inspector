import { useLayoutEffect } from 'react';
import type { WebGLRenderer } from 'three';
import type { UniformNode } from '../../shaders/language/shaderTree.js';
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
  useLayoutEffect(() => {
    if (!module || !node || !parameters) return;
    let declarations: UniformNode[] | undefined;
    for (const { declaration } of parameters.values()) {
      if (declaration.scope === 'instance') (declarations ??= []).push(declaration);
    }
    if (!declarations) return;
    const instance = module.nodeInstanceUniformsOf(node, gl.getContext() as WebGL2RenderingContext);
    const remove = instance.addMaterial(declarations, order);
    const release = graph && path != null ? holdInstanceDefaults(graph, path, instance.uniforms) : undefined;
    invalidate();
    return () => {
      release?.();
      remove();
    };
  }, [module, node, parameters, gl, invalidate, order, graph, path]);
}
