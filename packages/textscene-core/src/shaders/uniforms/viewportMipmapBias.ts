import { uniform } from 'three/tsl';
import type { Node, TextureNode } from 'three/webgpu';
import { casterCameraNow } from '../pipeline/shadowCasters.js';

/** The bias of the world draw under way: Godot's scene samplers carry it (`material_storage.cpp:2478`). */
export const viewportMipmapBias = { value: 0 };

/**
 * Runs `draw` on `arg` with `bias` as the viewport's mipmap bias. Only a world draw calls it.
 * @perFrame
 */
export function drawAtMipmapBias<A>(bias: number, draw: (arg: A) => void, arg: A): void {
  const previous = viewportMipmapBias.value;
  viewportMipmapBias.value = bias;
  try {
    draw(arg);
  } finally {
    viewportMipmapBias.value = previous;
  }
}

/** A shadow pass reads the default samplers, which carry no bias (`render_forward_clustered.cpp:2843`). */
export const viewportMipmapBiasNode = uniform(0)
  .setName('viewportMipmapBias')
  .onObjectUpdate(() => (casterCameraNow() ? 0 : viewportMipmapBias.value)) as unknown as Node;

/** Written only by `readThroughSceneSampler`. An entry goes with its node. */
const sceneSamplerReads = new WeakSet<TextureNode>();

/** Marks `node` as a material texture that a scene sampler with mipmaps reads. */
export function readThroughSceneSampler(node: TextureNode): void {
  sceneSamplerReads.add(node);
}

/** Whether a read of `node` takes the viewport's mipmap bias. */
export const readsViewportMipmapBias = (node: TextureNode): boolean => sceneSamplerReads.has(node);
