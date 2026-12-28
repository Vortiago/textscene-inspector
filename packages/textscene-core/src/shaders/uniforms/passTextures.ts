import { truncate } from '@textscene/utils/truncate';
import type { Texture } from 'three';
import type { TextureNode } from 'three/webgpu';

export type BindTexture = (node: TextureNode, texture: Texture) => void;

/** @perFrame */
export const bindTexture: BindTexture = (node, texture) => {
  node.value = texture;
};

/** The textures the scene supplies to one material. A hook can replace any of them for a draw. */
export class PassTextures {
  private readonly nodes: TextureNode[] = [];
  private readonly values: Texture[] = [];
  private count = 0;

  /** @perFrame */
  readonly bind: BindTexture = (node, texture) => {
    this.nodes[this.count] = node;
    this.values[this.count++] = texture;
    node.value = texture;
  };

  /** @perFrame */
  begin(): void {
    this.count = 0;
  }

  /** @perFrame */
  releaseUnused(): void {
    truncate(this.nodes, this.count);
    truncate(this.values, this.count);
  }

  /** @perFrame */
  clear(): void {
    this.begin();
    this.releaseUnused();
  }

  /** Restore only a changed sampler. The scene can compute its textures on demand. @perFrame */
  restore(): void {
    for (let i = 0; i < this.count; i++) {
      const node = this.nodes[i]!;
      const texture = this.values[i]!;
      if (node.value !== texture) node.value = texture;
    }
  }
}
