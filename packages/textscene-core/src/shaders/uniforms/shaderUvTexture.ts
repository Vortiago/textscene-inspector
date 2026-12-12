import type { Texture } from 'three';
import { nodeObject } from 'three/tsl';
import { TextureNode } from 'three/webgpu';

export class ShaderUvTextureNode extends TextureNode {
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
