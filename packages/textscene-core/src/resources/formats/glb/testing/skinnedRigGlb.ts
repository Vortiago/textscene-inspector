import { binChunk, glbOfChunks, jsonChunk } from './triangleGlb';

const POSITIONS = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
const JOINTS = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const WEIGHTS = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);

/** Armature, at `offset`, holds the joint Hip and the skinned mesh Body. Godot adds a Skeleton3D between. */
export function skinnedRigGlb(
  offset: readonly [number, number, number],
  {
    bodyChild = false,
    carrier,
    isBare = false,
    primitives = 1,
    unskinnedModes = [],
  }: {
    /** Body also holds the node Cap, so Body stands for two Godot nodes. */
    bodyChild?: boolean;
    carrier?: 'root' | 'child';
    /** Hip and Body stand at the root with no Armature, which Godot builds as Skeleton3D/Body. */
    isBare?: boolean;
    /** How many skinned surfaces Body has. All of them draw the one triangle. */
    primitives?: number;
    /** The glTF mode of each further surface, which has no weights. Body then stands at x 1. */
    unskinnedModes?: readonly number[];
  } = {}
): ArrayBuffer {
  // Column-major, so the translation sits in the last column.
  const inverseBind = new Float32Array([
    1,
    0,
    0,
    0,
    0,
    1,
    0,
    0,
    0,
    0,
    1,
    0,
    -offset[0],
    -offset[1],
    -offset[2],
    1,
  ]);
  const chunks = [POSITIONS, JOINTS, WEIGHTS, inverseBind].map(
    (array) => new Uint8Array(array.buffer, array.byteOffset, array.byteLength)
  );
  const offsets = chunks.map((_, i) => chunks.slice(0, i).reduce((sum, chunk) => sum + chunk.byteLength, 0));
  const bin = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0));
  chunks.forEach((chunk, i) => bin.set(chunk, offsets[i]));
  const armature = { name: 'Armature', translation: [...offset], children: carrier ? [2] : [1, 2] };
  const hip = isBare ? 0 : 1;
  const body = {
    name: 'Body',
    mesh: 0,
    skin: 0,
    children: carrier ? [hip] : bodyChild ? [hip + 2] : undefined,
    ...((carrier || unskinnedModes.length > 0) && { translation: [1, 0, 0] }),
  };
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: isBare ? [0, 1] : [0] }],
    ...(carrier === 'root' && { extensionsUsed: ['GODOT_single_root'] }),
    nodes:
      carrier === 'root'
        ? [body, { name: 'Hip' }]
        : [...(isBare ? [] : [armature]), { name: 'Hip' }, body, ...(bodyChild ? [{ name: 'Cap' }] : [])],
    skins: [{ joints: [hip], inverseBindMatrices: 3 }],
    meshes: [
      {
        primitives: [
          ...Array(primitives).fill({ attributes: { POSITION: 0, JOINTS_0: 1, WEIGHTS_0: 2 } }),
          ...unskinnedModes.map((mode) => ({ mode, attributes: { POSITION: 0 } })),
        ],
      },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] },
      { bufferView: 1, componentType: 5121, count: 3, type: 'VEC4' },
      { bufferView: 2, componentType: 5126, count: 3, type: 'VEC4' },
      { bufferView: 3, componentType: 5126, count: 1, type: 'MAT4' },
    ],
    bufferViews: chunks.map((chunk, i) => ({
      buffer: 0,
      byteOffset: offsets[i],
      byteLength: chunk.byteLength,
    })),
    buffers: [{ byteLength: bin.byteLength }],
  };
  return glbOfChunks([jsonChunk(json), binChunk(bin)]);
}
