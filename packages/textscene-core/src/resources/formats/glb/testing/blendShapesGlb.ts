import { binChunk, glbOfChunks, jsonChunk } from '../../../../godot/testing/glb.mjs';

const POSITIONS = [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0];
const NORMALS = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1];
const DELTAS = [0, 0, 0, 0, 0, 0, 1, 1, 0, 1, 1, 0];
const INDICES = [0, 1, 2, 0, 2, 3];

export interface BlendShapesGlbOptions {
  meshWeights?: number[];
  nodeWeights?: number[];
  targetNames?: unknown[];
  targetCount?: number;
  primitiveCount?: number;
  singleRoot?: boolean;
  animated?: boolean;
  camera?: boolean;
  deltaScale?: number;
}

export function blendShapesGlb({
  meshWeights,
  nodeWeights,
  targetNames,
  targetCount = 1,
  primitiveCount = 1,
  singleRoot = false,
  animated = false,
  camera = false,
  deltaScale = 1,
}: BlendShapesGlbOptions = {}): ArrayBuffer {
  const chunks = [
    new Float32Array(POSITIONS),
    new Float32Array(NORMALS),
    new Float32Array(DELTAS.map((delta) => delta * deltaScale)),
    new Uint16Array(INDICES),
  ];
  if (animated) chunks.push(new Float32Array([0, 1]), new Float32Array(targetCount * 2).fill(1, targetCount));
  const bufferViews: { buffer: number; byteOffset: number; byteLength: number }[] = [];
  let byteLength = 0;
  for (const chunk of chunks) {
    bufferViews.push({ buffer: 0, byteOffset: byteLength, byteLength: chunk.byteLength });
    byteLength += chunk.byteLength;
  }
  const data = new Uint8Array(byteLength);
  chunks.forEach((chunk, index) => data.set(new Uint8Array(chunk.buffer), bufferViews[index]!.byteOffset));

  const primitive = {
    attributes: { POSITION: 0, NORMAL: 1 },
    indices: 3,
    material: 0,
    targets: Array.from({ length: targetCount }, () => ({ POSITION: 2 })),
  };
  const vec3 = { componentType: 5126, count: 4, type: 'VEC3' };
  const accessors = [
    { ...vec3, bufferView: 0, min: [-0.5, -0.5, 0], max: [0.5, 0.5, 0] },
    { ...vec3, bufferView: 1 },
    { ...vec3, bufferView: 2, min: [0, 0, 0], max: [deltaScale, deltaScale, 0] },
    { bufferView: 3, componentType: 5123, count: INDICES.length, type: 'SCALAR' },
  ];
  if (animated) {
    accessors.push(
      { bufferView: 4, componentType: 5126, count: 2, type: 'SCALAR', min: [0], max: [1] },
      { bufferView: 5, componentType: 5126, count: targetCount * 2, type: 'SCALAR' }
    );
  }
  return glbOfChunks([
    jsonChunk({
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ name: 'Quad', mesh: 0, weights: nodeWeights, camera: camera ? 0 : undefined }],
      cameras: camera ? [{ type: 'perspective', perspective: { yfov: 1, znear: 0.1 } }] : undefined,
      meshes: [
        {
          name: 'QuadMesh',
          primitives: Array.from({ length: primitiveCount }, () => primitive),
          weights: meshWeights,
          extras: targetNames && { targetNames },
        },
      ],
      materials: [
        {
          name: 'red',
          pbrMetallicRoughness: { baseColorFactor: [1, 0.2, 0.2, 1], metallicFactor: 0, roughnessFactor: 1 },
          doubleSided: true,
        },
      ],
      buffers: [{ byteLength }],
      bufferViews,
      accessors,
      extensionsUsed: singleRoot ? ['GODOT_single_root'] : undefined,
      animations: animated
        ? [
            {
              name: 'Raise',
              samplers: [{ input: 4, output: 5 }],
              channels: [{ sampler: 0, target: { node: 0, path: 'weights' } }],
            },
          ]
        : undefined,
    }),
    binChunk(data),
  ]);
}
