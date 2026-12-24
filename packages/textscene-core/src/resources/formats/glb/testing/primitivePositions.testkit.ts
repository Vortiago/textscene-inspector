import { binChunk, glbOfChunks, jsonChunk } from './triangleGlb';
import { skinnedRigGlb } from './skinnedRigGlb';

export const positionCases = [
  'trailing',
  'blend',
  'indexed',
  'line',
  'skinned',
  'points',
  'lines',
  'loop',
  'strip',
  'fan',
] as const;

/** In each pair the bad file lacks only the POSITION of the last primitive. */
export function positionGlb(kind: (typeof positionCases)[number], complete: boolean): ArrayBuffer {
  if (kind === 'skinned') return skinnedRigGlb([0, 0, 0], { missingPositions: !complete });
  const position = complete ? { POSITION: 0 } : {};
  const primitives = {
    trailing: [{ attributes: { POSITION: 0, NORMAL: 1 } }, { attributes: { ...position, TEXCOORD_0: 2 } }],
    blend: [
      {
        attributes: { ...position, NORMAL: 1, TANGENT: 3 },
        targets: [{ NORMAL: 4, TANGENT: 4 }, { NORMAL: 4 }],
      },
    ],
    indexed: [{ attributes: { ...position, NORMAL: 1 }, indices: 5 }],
    points: [{ attributes: { ...position, TEXCOORD_0: 2 }, mode: 0 }],
    lines: [{ attributes: { ...position, TEXCOORD_0: 2 }, mode: 1, indices: 6 }],
    loop: [{ attributes: { ...position, TEXCOORD_0: 2 }, mode: 2, indices: 6 }],
    // With indices a line strip never asks for the vertex count while expanding to segments.
    line: [{ attributes: { ...position, TEXCOORD_0: 2 }, mode: 3, indices: 5 }],
    strip: [{ attributes: { ...position, NORMAL: 1 }, mode: 5 }],
    fan: [{ attributes: { ...position, NORMAL: 1 }, mode: 6 }],
  };
  const arrays = [
    new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    new Float32Array([0, 0, 1, 0, 0, 1]),
    new Float32Array([1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1]),
    new Uint8Array([0, 1, 2]),
  ];
  const bytes = new Uint8Array(arrays.reduce((size, array) => size + array.byteLength, 0));
  let offset = 0;
  const bufferViews = arrays.map(({ buffer, byteLength }) => {
    const byteOffset = offset;
    bytes.set(new Uint8Array(buffer), byteOffset);
    offset += byteLength;
    return { buffer: 0, byteOffset, byteLength };
  });
  const attribute = (type: string, bufferView: number) => ({
    bufferView,
    componentType: 5126,
    count: 3,
    type,
  });
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: primitives[kind] }],
    accessors: [
      { ...attribute('VEC3', 0), min: [0, 0, 0], max: [1, 1, 0] },
      attribute('VEC3', 1),
      attribute('VEC2', 2),
      attribute('VEC4', 3),
      { componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 4, componentType: 5121, count: 3, type: 'SCALAR' },
      { bufferView: 4, componentType: 5121, count: 2, type: 'SCALAR' },
    ],
    bufferViews,
    buffers: [{ byteLength: bytes.byteLength }],
  };
  return glbOfChunks([jsonChunk(json), binChunk(bytes)]);
}
