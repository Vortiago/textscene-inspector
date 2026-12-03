import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import { useSceneResources } from '../../../r3f/SceneResourcesContext';
import { useNodeReference } from '../../../resources/reading';
import { SpriteBase3DQuad } from '../sprites/shared/SpriteBase3DQuad';
import type { Sprite3DProperties } from './types';

export function Sprite3D({ node, children }: NodeComponentProps) {
  const properties = node.properties as Sprite3DProperties;
  const textureReference = useNodeReference(properties.texture, useSceneResources());
  return (
    <SpriteBase3DQuad
      name={node.name}
      properties={properties}
      textureReference={textureReference}
      frameProps={properties}
      framing="posed"
    >
      {children}
    </SpriteBase3DQuad>
  );
}
