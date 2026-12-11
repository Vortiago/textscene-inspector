import { binChunk, glbOfChunks, jsonChunk } from '../../../../godot/testing/glb.mjs';

const FLOAT = 5126;
const UNSIGNED_SHORT = 5123;
const WIDTHS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

/**
 * A GLB of one node drawing `surface` as its one primitive, for a unit test and for Godot's import.
 * @canonical A GLB of one surface with its own attributes and blend shape targets
 */
export function surfaceGlb({ positions, normals, uvs, tangents, indices, targets = [] }) {
  const views = [];
  const accessors = [];
  const parts = [];
  let byteOffset = 0;
  const accessor = (values, type, componentType = FLOAT) => {
    const typed = componentType === FLOAT ? new Float32Array(values) : new Uint16Array(values);
    const { bytes } = binChunk(new Uint8Array(typed.buffer));
    views.push({ buffer: 0, byteOffset, byteLength: typed.byteLength });
    parts.push(bytes);
    byteOffset += bytes.length;
    const bounds = type === 'VEC3' && {
      min: [0, 1, 2].map((lane) => Math.min(...values.filter((_, i) => i % 3 === lane))),
      max: [0, 1, 2].map((lane) => Math.max(...values.filter((_, i) => i % 3 === lane))),
    };
    accessors.push({
      bufferView: views.length - 1,
      componentType,
      count: values.length / WIDTHS[type],
      type,
      ...bounds,
    });
    return accessors.length - 1;
  };
  const attributes = { POSITION: accessor(positions, 'VEC3'), NORMAL: accessor(normals, 'VEC3') };
  if (uvs) attributes.TEXCOORD_0 = accessor(uvs, 'VEC2');
  if (tangents) attributes.TANGENT = accessor(tangents, 'VEC4');
  const primitive = { attributes };
  if (indices) primitive.indices = accessor(indices, 'SCALAR', UNSIGNED_SHORT);
  if (targets.length)
    primitive.targets = targets.map((target) =>
      Object.fromEntries(Object.entries(target).map(([name, values]) => [name, accessor(values, 'VEC3')]))
    );
  const bin = new Uint8Array(byteOffset);
  parts.reduce((offset, part) => (bin.set(part, offset), offset + part.length), 0);
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'Surface', mesh: 0 }],
    meshes: [{ primitives: [primitive] }],
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: bin.length }],
  };
  return glbOfChunks([jsonChunk(json), binChunk(bin)]);
}
