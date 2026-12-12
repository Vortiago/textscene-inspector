import { useMemo } from 'react';
import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import { Node } from '../../node/Component';
import { useSceneResources } from '../../../r3f/SceneResourcesContext';
import { usePublishGlobalOverrides } from '../../../r3f/shaderGlobals/ShaderGlobalsScope';
import { globalTextures, overrideVariants, withTextures } from '../../../r3f/shaderGlobals/globalOverrides';
import { useProjectGlobalBuffer } from '../../../r3f/shaderGlobals/useProjectGlobalBuffer';
import { useShaderTextures, type ShaderTextures } from '../../../r3f/shaderTextures/shaderTextures';
import { resourceRef } from '../../../godot/variant/resourceRef';
import { nodeReference } from '../../../resources/reading/scopedReference';
import type { ShaderGlobalsOverrideProperties } from './types';

/** Publishes its `params` to the tree's override nodes, of which the first in tree order applies. */
export function ShaderGlobalsOverride({ node, children }: NodeComponentProps) {
  const { params } = node.properties as ShaderGlobalsOverrideProperties;
  const variants = useMemo(() => overrideVariants(params), [params]);
  const [textures, slots] = useShaderTextures(useOverrideTextures(params));
  const overrides = useMemo(() => withTextures(variants, textures), [variants, textures]);
  usePublishGlobalOverrides(overrides);
  return (
    <Node node={node}>
      {slots}
      {children}
    </Node>
  );
}

/** The texture each param names, as its project global's sampler: a name the project lacks loads none. */
function useOverrideTextures(params: Readonly<Record<string, string>>): ShaderTextures {
  const scope = useSceneResources();
  const { globals } = useProjectGlobalBuffer();
  return useMemo(
    () =>
      globalTextures(globals, ({ name }) => {
        const text = params[name];
        return text !== undefined && resourceRef(text) ? nodeReference(text, scope) : undefined;
      }),
    [params, globals, scope]
  );
}
