import { useMemo } from 'react';
import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import { useSceneResources } from '../../../r3f/SceneResourcesContext';
import { usePublishGlobalOverrides } from '../../../r3f/shaderGlobals/ShaderGlobalsScope';
import { overrideVariants, withTextures } from '../../../r3f/shaderGlobals/globalOverrides';
import { useProjectGlobalBuffer } from '../../../r3f/shaderGlobals/useProjectGlobalBuffer';
import { useShaderTextures, type ShaderTextures } from '../../../r3f/shaderTextures/shaderTextures';
import { resourceRef } from '../../../godot/variant/resourceRef';
import { isTextureParameterType } from '../../../godot/rendering/globalShaderBuffer';
import { nodeReference } from '../../../resources/reading/scopedReference';
import { textureKindOf, type ValueType } from '../../../shaders/language/types';
import type { ShaderTextureReference } from '../../../resources/materials/shadermaterial/types';
import type { ShaderSampler } from '../../../shaders/uniforms/shaderSamplers';
import type { ShaderGlobalsOverrideProperties } from './types';

/** Publishes its `params` to the tree's override nodes, of which the first in tree order applies. */
export function ShaderGlobalsOverride({ node, children }: NodeComponentProps) {
  const { params } = node.properties as ShaderGlobalsOverrideProperties;
  const variants = useMemo(() => overrideVariants(params), [params]);
  const [textures, slots] = useShaderTextures(useOverrideTextures(params));
  const overrides = useMemo(() => withTextures(variants, textures), [variants, textures]);
  usePublishGlobalOverrides(overrides);
  return (
    <group name={node.name}>
      {slots}
      {children}
    </group>
  );
}

/** The texture each param names, as a sampler of its project global's kind; a name the project lacks loads none. */
function useOverrideTextures(params: Readonly<Record<string, string>>): ShaderTextures {
  const scope = useSceneResources();
  const { globals } = useProjectGlobalBuffer();
  return useMemo(() => {
    const references: Record<string, ShaderTextureReference> = {};
    const samplers: Record<string, ShaderSampler> = {};
    for (const { name, type } of globals) {
      const text = params[name];
      if (text === undefined || !isTextureParameterType(type) || !resourceRef(text)) continue;
      references[name] = nodeReference(text, scope);
      samplers[name] = { kind: textureKindOf(type as ValueType), isColor: false };
    }
    return { references, samplers };
  }, [params, globals, scope]);
}
