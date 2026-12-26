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
import { equal, float, nodeObject, select } from 'three/tsl';
import { opaqueTypeInfo, textureKindOf, type TextureKind, type ValueType } from '../language/types.js';
import { CubeArrayReadNode } from '../language/cubeArray.js';
import type { ReadSampler } from '../language/textureBuiltNode.js';
import { IntegerReadNode } from '../language/textureCalls.js';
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
export function samplerNodeOf(declared: ValueType, value: Texture): ReadSampler {
  const kind = textureKindOf(declared);
  const node = nodeObject(NODE_OF_KIND[kind](value)) as unknown as ReadSampler;
  node.mergeable = false;
  if (kind === 'cubes') node.textureBuildKey = CubeArrayReadNode.keyOf;
  else if ((opaqueTypeInfo(declared)?.scalar ?? 'float') !== 'float')
    node.textureBuildKey = IntegerReadNode.keyOf;
  return node;
}

/** The level a read names by a literal, or nothing for a level only the draw knows. */
function literalLevel(levelNode: Node): number | undefined {
  const node = levelNode as { isConstNode?: boolean; value?: unknown };
  return node.isConstNode && typeof node.value === 'number' ? node.value : undefined;
}

/** A texture's levels, a texture each: SwiftShader samples a mipmapped texture at 1.8 times the cost. */
class LevelTexturesNode extends FollowingTextureNode {
  /** Set once by `levelTexturesOf` on the first level's node, which is the base of every read. */
  levels: readonly TextureNode[] = [];

  override level(levelNode: Node): this {
    const { levels } = this.getBase() as LevelTexturesNode;
    const literal = literalLevel(levelNode);
    // A level past the last reads the last, as a sampler clamps its level.
    if (literal !== undefined) return this.readOf(levels[Math.min(literal, levels.length - 1)]!) as this;
    return levels
      .slice(0, -1)
      .reduceRight<Node>(
        (picked, texture, level) =>
          select(equal(levelNode as never, float(level)), this.readOf(texture) as never, picked as never),
        this.readOf(levels.at(-1)!)
      ) as this;
  }

  /** This read, of level 0 of `texture`. */
  private readOf(texture: TextureNode): TextureNode {
    const read = super.level(float(0) as never);
    read.referenceNode = texture;
    return read;
  }
}

/** `count` textures a read takes as the levels of the first: level `n` reads level 0 of texture `n`. */
export function levelTexturesOf(value: Texture, count: number): TextureNode[] {
  const levels = Array.from({ length: count }, () => {
    const node = nodeObject(new LevelTexturesNode(value)) as unknown as LevelTexturesNode;
    node.mergeable = false;
    return node;
  });
  levels[0]!.levels = levels;
  return levels;
}
