import type { Texture } from 'three';
import { nodeObject, vec2 } from 'three/tsl';
import { TextureNode, type Node, type NodeBuilder, type UniformNode } from 'three/webgpu';
import type { UniformNode as ShaderUniform } from '../language/shaderTree.js';
import type { TargetRows } from '../template/vulkanStage.js';
import type { Vec4 } from '../tslTypes.js';
import { defaultTexture } from './defaultTextures.js';
import type { TranspiledUniform } from './transpiledUniform.js';

/** Where Godot's viewport lies in the target's texture, and how the target holds its rows. */
interface ScreenPlace {
  readonly inTarget: UniformNode<'vec4', unknown>;
  readonly rows: TargetRows;
}

/** Rows as stored: three's flip of a render target read (r187 `TextureNode.js:412`) is left out. */
class ScreenTextureNode extends TextureNode {
  place: ScreenPlace | null = null;

  setupUV(_builder: NodeBuilder, uvNode: Node): Node {
    const place = (this.getBase() as ScreenTextureNode).place;
    if (!place) return uvNode;
    const inTarget = place.inTarget as unknown as Vec4;
    const uv = inTarget.xy.add((uvNode as unknown as Vec4).xy.mul(inTarget.zw));
    return (place.rows === 'godot' ? uv : vec2(uv.x, uv.y.oneMinus())) as unknown as Node;
  }
}

/** Its own filter and repeat stand in for the uniform's (`shader_compiler.cpp:928`). */
export class ScreenTextureBinding implements TranspiledUniform {
  readonly isDrawable = true;
  /** The texture an unallocated back buffer reads (`renderer_canvas_render_rd.cpp:436`). */
  private readonly white = defaultTexture('flat', 'white');
  private readonly node = nodeObject(new ScreenTextureNode(this.white)) as unknown as ScreenTextureNode;

  constructor(readonly declaration: ShaderUniform) {}

  /** What a function of the shader reads. */
  get value(): TextureNode {
    return this.node;
  }

  /** The texture node, which the program key reads. */
  get textureNodes(): readonly TextureNode[] {
    return [this.node];
  }

  /** The material never sets the screen texture (`material_storage.cpp:886`). */
  set(): void {}

  /** Reads Godot's viewport where `inTarget` places it in a target of `rows`. */
  place(inTarget: ScreenPlace['inTarget'], rows: TargetRows): void {
    this.node.place = { inTarget, rows };
  }

  /** Binds `texture`, or the white default for null. */
  bind(texture: Texture | null): void {
    this.node.value = texture ?? this.white;
  }

  dispose(): void {
    this.white.dispose();
  }
}
