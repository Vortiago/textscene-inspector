import { orderedLanes } from '../cases.mjs';

/** The issue's ordered workload as a raw stage, with no file marker. */
export const ORDERED_LANES = orderedLanes().replace('#[compute]\n', '');

const LANES_PER_GROUP = 8;
const WORD_BYTES = 4;

/** The issue's three sizes, each with the SHA-256 Godot 4.6.3 gives its ordered output on llvmpipe. */
export const ORDERED_SIZES = [
  { groups: 16, sha256: '77f0686600c013a6629e4805c7956abadb3fd580ee76361bdaf9a2431b5f1ecb' },
  { groups: 1_024, sha256: '491a14516fe6173f36a9f4fabc8565ea0de62a5fbd97681858b9cbf66c30c08f' },
  { groups: 16_384, sha256: '43418c0bbc75a521470f914ceee9e1cc7ee2cfc1fe7d8beef38d348c92661b1c' },
].map((size) => ({ ...size, bytes: size.groups * LANES_PER_GROUP * WORD_BYTES }));
