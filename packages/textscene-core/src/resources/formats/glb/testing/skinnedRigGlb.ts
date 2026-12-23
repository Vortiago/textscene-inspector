/**
 * A binary glTF of a skinned rig: the node Armature, at `offset`, holds the joint Hip
 * and the skinned mesh Body, whose three vertices all follow Hip. Its inverse bind matrix undoes
 * the offset, so the triangle draws where its vertices are. Godot builds Armature > Skeleton3D > Body.
 * With `bodyChild`, Body also holds the node Cap, which makes Body stand for two Godot nodes.
 */

import { binChunk, glbOfChunks, jsonChunk } from './triangleGlb';

const POSITIONS = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
const JOINTS = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const WEIGHTS = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);

interface RigOptions {
  bodyChild?: boolean;
  missingPositions?: boolean;
  carrier?: 'root' | 'child';
  /** A rigid copy shares the indexed triangle's accessor. Both skip a vertex 80 units behind it. */
  unusedVertex?: boolean;
}

export function skinnedRigGlb(
  offset: readonly [number, number, number],
  { bodyChild = false, carrier, unusedVertex = false, missingPositions = false }: RigOptions = {}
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
  const positions = unusedVertex ? new Float32Array([...POSITIONS, 0, 0, -80]) : POSITIONS;
  const count = positions.length / 3;
  const joints = unusedVertex ? new Uint8Array(count * 4) : JOINTS;
  const weights = unusedVertex ? new Float32Array([...WEIGHTS, 1, 0, 0, 0]) : WEIGHTS;
  const indices = unusedVertex ? [new Uint32Array([0, 1, 2])] : [];
  const chunks = [positions, joints, weights, inverseBind, ...indices].map(
    (array) => new Uint8Array(array.buffer, array.byteOffset, array.byteLength)
  );
  const offsets = chunks.map((_, i) => chunks.slice(0, i).reduce((sum, chunk) => sum + chunk.byteLength, 0));
  const bin = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0));
  chunks.forEach((chunk, i) => bin.set(chunk, offsets[i]));
  const body = {
    name: 'Body',
    mesh: 0,
    skin: 0,
    children: carrier ? [1] : bodyChild ? [3] : undefined,
    ...(carrier && { translation: [1, 0, 0] }),
  };
  const rig =
    carrier === 'root'
      ? [body, { name: 'Hip' }]
      : [
          { name: 'Armature', translation: [...offset], children: carrier ? [2] : [1, 2] },
          { name: 'Hip' },
          body,
          ...(bodyChild ? [{ name: 'Cap' }] : []),
        ];
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: unusedVertex ? [0, rig.length] : [0] }],
    ...(carrier === 'root' && { extensionsUsed: ['GODOT_single_root'] }),
    nodes: unusedVertex ? [...rig, { name: 'Rigid', mesh: 1 }] : rig,
    skins: [{ joints: [1], inverseBindMatrices: 3 }],
    meshes: [
      {
        primitives: [
          {
            attributes: { ...(!missingPositions && { POSITION: 0 }), JOINTS_0: 1, WEIGHTS_0: 2 },
            ...(unusedVertex && { indices: 4 }),
          },
        ],
      },
      ...(unusedVertex ? [{ primitives: [{ attributes: { POSITION: 0 }, indices: 4 }] }] : []),
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count,
        type: 'VEC3',
        min: [0, 0, unusedVertex ? -80 : 0],
        max: [1, 1, 0],
      },
      { bufferView: 1, componentType: 5121, count, type: 'VEC4' },
      { bufferView: 2, componentType: 5126, count, type: 'VEC4' },
      { bufferView: 3, componentType: 5126, count: 1, type: 'MAT4' },
      ...(unusedVertex ? [{ bufferView: 4, componentType: 5125, count: 3, type: 'SCALAR' }] : []),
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
