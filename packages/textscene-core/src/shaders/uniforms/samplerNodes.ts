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
import { followSource } from './textureCopies.js';

/** Brings the copy that `texture` reads up to date before the first draw of a render. */
function prepare(frame: NodeFrame, texture: Texture): void {
  followSource(texture);
  uploadLevels(frame.renderer as unknown as WebGLRenderer, texture);
}

// FRAME, not RENDER: three counts a render for each draw (`WebGLNodesHandler.js:598`).
/** A clone keeps the class, and so the update: three derives a node for each level or offset. */
class FollowingTextureNode extends TextureNode {
  override updateType = NodeUpdateType.FRAME;
  // Off, as Godot has no UV matrix: three turns it on for a node with no UV (r187 `TextureNode.js:190`).
  override updateMatrix = false;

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

/** Unmergeable: three gives one sampler to nodes of one texture, so two unset samplers would stay one. */
export function samplerNodeOf(kind: TextureKind, value: Texture): TextureNode {
  const node = nodeObject(NODE_OF_KIND[kind](value)) as unknown as TextureNode;
  node.mergeable = false;
  return node;
}

class ShaderUvTextureNode extends TextureNode {
  // Off, as Godot has no UV matrix: three turns it on for a node with no UV (r187 `TextureNode.js:190`).
  override updateMatrix = false;
}

/**
 * A node over a texture the renderer owns, read at the UV the shader gives.
 * @canonical A texture node with no UV matrix, for a texture that follows no source
 */
export function shaderUvTexture(value: Texture): TextureNode {
  return nodeObject(new ShaderUvTextureNode(value)) as unknown as TextureNode;
}
