import { truncate } from '@textscene/utils/truncate';
import type { Texture } from 'three';
import type { TextureNode } from 'three/webgpu';
import type { LiveTexture } from './backBuffer.js';

export type BindTexture = (node: TextureNode, fallback: Texture, live?: LiveTexture) => void;

/**
 * @canonical Bind the current texture or its fallback to a shader sampler
 * @perFrame
 */
export const bindTexture: BindTexture = (node, fallback, live) => {
  node.value = live?.texture ?? fallback;
};

/** The textures the scene supplies to one material. A hook can replace any of them for a draw. */
export class PassTextures {
  private readonly nodes: TextureNode[] = [];
  private readonly fallbacks: Texture[] = [];
  private readonly live: (LiveTexture | undefined)[] = [];
  private count = 0;

  /** @perFrame */
  readonly bind: BindTexture = (node, fallback, live) => {
    this.nodes[this.count] = node;
    this.fallbacks[this.count] = fallback;
    this.live[this.count++] = live;
    bindTexture(node, fallback, live);
  };

  /** @perFrame */
  begin(): void {
    this.count = 0;
  }

  /** A new declaration must keep the earlier samplers without reading their live sources again. @perFrame */
  continueFrom(previous: PassTextures): void {
    this.count = previous.count;
    for (let i = 0; i < this.count; i++) {
      this.nodes[i] = previous.nodes[i]!;
      this.fallbacks[i] = previous.fallbacks[i]!;
      this.live[i] = previous.live[i];
    }
  }

  /** @perFrame */
  releaseUnused(): void {
    truncate(this.nodes, this.count);
    truncate(this.fallbacks, this.count);
    truncate(this.live, this.count);
  }

  /** @perFrame */
  clear(): void {
    this.begin();
    this.releaseUnused();
  }

  /** @perFrame */
  forEach(visit: (node: TextureNode) => void): void {
    for (let i = 0; i < this.count; i++) visit(this.nodes[i]!);
  }

  /** Restore only a changed sampler. The scene can compute its textures on demand. @perFrame */
  restore(): void {
    for (let i = 0; i < this.count; i++) {
      const node = this.nodes[i]!;
      const texture = this.live[i]?.texture ?? this.fallbacks[i]!;
      if (node.value !== texture) node.value = texture;
    }
  }
}
