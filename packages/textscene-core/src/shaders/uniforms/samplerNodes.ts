import type { Texture, WebGLRenderer } from 'three';
import {
  CubeTextureNode,
  NodeUpdateType,
  Texture3DNode,
  TextureNode,
  type Node,
  type NodeBuilder,
  type NodeFrame,
} from 'three/webgpu';
import { nodeObject } from 'three/tsl';
import type { TextureKind } from '../language/types.js';
import { uploadLevels } from './levelUpload.js';
import { ShaderUvTextureNode } from './shaderUvTexture.js';
import { followSource } from './textureCopies.js';

/**
 * Brings the copy that `texture` reads up to date before the first draw of a render.
 * @perFrame
 */
function prepare(frame: NodeFrame, texture: Texture): void {
  followSource(texture);
  uploadLevels(frame.renderer as unknown as WebGLRenderer, texture);
}

// FRAME, not RENDER: three counts a render for each draw (`WebGLNodesHandler.js:598`).
/** A clone keeps the class, and so the update: three derives a node for each level or offset. */
class FollowingTextureNode extends ShaderUvTextureNode {
  override updateType = NodeUpdateType.FRAME;

  override update(frame: NodeFrame): undefined {
    prepare(frame, this.value);
    return undefined;
  }
}

class FollowingTexture3DNode extends Texture3DNode {
  override updateType = NodeUpdateType.FRAME;

  override update(frame: NodeFrame): undefined {
    prepare(frame, this.value);
    return undefined;
  }
}

/** A cube read with the direction as Vulkan and GL define it: three mirrors x for its own cubes. */
class GodotCubeNode extends CubeTextureNode {
  override updateType = NodeUpdateType.FRAME;

  override update(frame: NodeFrame): undefined {
    prepare(frame, this.value);
    return undefined;
  }

  /** three's `CubeTextureNode.setupUV`, which its types leave out. */
  setupUV(_builder: NodeBuilder, uvNode: Node): Node {
    return uvNode;
  }
}

const NODE_OF_KIND: Readonly<Record<TextureKind, (value: Texture) => TextureNode>> = {
  flat: (value) => new FollowingTextureNode(value),
  layers: (value) => new FollowingTextureNode(value),
  cubes: (value) => new FollowingTextureNode(value),
  volume: (value) => new FollowingTexture3DNode(value) as unknown as TextureNode,
  cube: (value) => new GodotCubeNode(value as never),
};

/** Unmergeable, as three shares a texture's sampler. It follows the texture held at a render's first draw. */
export function samplerNodeOf(kind: TextureKind, value: Texture): TextureNode {
  const node = nodeObject(NODE_OF_KIND[kind](value)) as unknown as TextureNode;
  node.mergeable = false;
  return node;
}
