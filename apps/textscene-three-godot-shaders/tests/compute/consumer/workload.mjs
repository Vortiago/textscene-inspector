import { orderedLanes } from '../cases.mjs';
import { WORD_BYTES } from '../caseResources.mjs';

/** The issue's ordered workload as a raw stage, with no file marker. */
export const ORDERED_LANES = orderedLanes().replace('#[compute]\n', '');

export const LANES_PER_GROUP = 8;

/** The issue's three sizes, each with the SHA-256 Godot 4.6.3 gives its ordered output on llvmpipe. */
export const ORDERED_SIZES = [
  { groups: 16, sha256: '77f0686600c013a6629e4805c7956abadb3fd580ee76361bdaf9a2431b5f1ecb' },
  { groups: 1_024, sha256: '491a14516fe6173f36a9f4fabc8565ea0de62a5fbd97681858b9cbf66c30c08f' },
  { groups: 16_384, sha256: '43418c0bbc75a521470f914ceee9e1cc7ee2cfc1fe7d8beef38d348c92661b1c' },
].map((size) => ({ ...size, bytes: size.groups * LANES_PER_GROUP * WORD_BYTES }));

/** An image program both paths run, with exact float texels, to time WebGL2 upload, draws and readback. */
export const IMAGE_GRID = `#version 450
layout(local_size_x = 8, local_size_y = 8) in;
layout(rgba32f, set = 0, binding = 0) uniform restrict image2D grid;
void main() {
  ivec2 texel = ivec2(gl_GlobalInvocationID.xy);
  vec4 previous = imageLoad(grid, texel);
  imageStore(grid, texel, previous + vec4(texel, texel.x * 3 + texel.y, 1.0));
}
`;

/** Square image sides: 16,384 and 262,144 invocations. */
export const IMAGE_SIDES = [128, 512];
