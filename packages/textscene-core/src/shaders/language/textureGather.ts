import * as TSL from 'three/tsl';
import type { Node, TextureNode } from 'three/webgpu';
import { cubeFaceOf, directionOf, footprintOf } from './cubeFaces.js';
import { isWindowed, SizeNode } from './textureSize.js';
import { textureKindOf } from './types.js';
import { untyped } from './compositeParts.js';

/** Channel `channel` of the four texel centres around `st`, in Vulkan's order, each read by `read`. */
function centresGathered(st: Node, size: Node, channel: Node, read: (centre: Node) => Node): Node {
  const { centre } = footprintOf(st, size);
  const texel = (s: number, t: number): never =>
    untyped(TSL.element(untyped(read(centre(s, t))), untyped(channel)));
  return TSL.vec4(texel(0, 1), texel(1, 1), texel(1, 0), texel(0, 0)) as unknown as Node;
}

const levelZero = (textureNode: TextureNode, coordinate: Node): Node =>
  textureNode.sample(coordinate).level(TSL.float(0) as never) as unknown as Node;

/** A cube gather, which three lacks: the texel centres of the face the direction picks. */
function cubeGathered(textureNode: TextureNode, direction: Node, channel: Node): Node {
  const face = cubeFaceOf(direction);
  const size = TSL.vec2(untyped(new SizeNode(textureNode, TSL.int(0) as never, 'ivec2')));
  return centresGathered(face.st, size as unknown as Node, channel, (st) =>
    levelZero(textureNode, directionOf(face, st))
  );
}

// Inline, not three's `tsl_textureGather`: a compiler drops each texel no swizzle reads.
function planeGathered(textureNode: TextureNode, coordinate: Node, channel: Node): Node {
  const level = TSL.int(0) as unknown as Node;
  const texels = isWindowed(textureNode)
    ? textureNode.windowSize(level)
    : (new SizeNode(textureNode, level, 'ivec2') as unknown as Node);
  const size = TSL.vec2(untyped(texels)) as unknown as Node;
  return centresGathered(coordinate, size, channel, (st) => levelZero(textureNode, st));
}

/** `textureGather` of channel `channel`, 0 when the call names none. */
export function gathered(sampler: string, sampledNode: TextureNode, coordinate: Node, channel?: Node): Node {
  const component = channel ?? (TSL.int(0) as unknown as Node);
  const kind = textureKindOf(sampler);
  if (kind === 'cube') return cubeGathered(sampledNode, coordinate, component);
  if (kind === 'flat' && !sampler.endsWith('Shadow'))
    return planeGathered(sampledNode, coordinate, component);
  return sampledNode.gather(component as never) as unknown as Node;
}
