import { perObject } from '@textscene/utils/perObject';
import { truncate } from '@textscene/utils/truncate';
import type { Texture } from 'three';
import type { TextureNode } from 'three/webgpu';
import type { LiveTexture } from './backBuffer.js';

export type BindTexture = (node: TextureNode, fallback: Texture, live?: LiveTexture) => void;

const reading = perObject((_node: TextureNode) => new Array<LiveTexture>());

/** Restoring a sampler during its own live read must not start that read again. @perFrame */
function textureOf(node: TextureNode, fallback: Texture, live?: LiveTexture): Texture {
  if (!live) return fallback;
  const sources = reading(node);
  if (sources.includes(live)) return node.value;
  sources.push(live);
  try {
    return live.texture ?? fallback;
  } finally {
    sources.pop();
  }
}

/**
 * @canonical Bind the current texture or its fallback to a shader sampler
 * @perFrame
 */
export const bindTexture: BindTexture = (node, fallback, live) => {
  node.value = textureOf(node, fallback, live);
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
      const texture = textureOf(node, this.fallbacks[i]!, this.live[i]);
      if (node.value !== texture) node.value = texture;
    }
  }
}
