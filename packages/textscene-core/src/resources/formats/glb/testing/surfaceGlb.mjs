import { TextEncoder } from 'node:util';

const FLOAT = 5126;
const UNSIGNED_SHORT = 5123;
const WIDTHS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const GLB_MAGIC = 0x46546c67;
const GLB_JSON_CHUNK = 0x4e4f534a;
const GLB_BIN_CHUNK = 0x004e4942;

function padded(bytes, fill) {
  const out = new Uint8Array(Math.ceil(bytes.length / 4) * 4).fill(fill);
  out.set(bytes);
  return out;
}

function glbOfChunks(chunks) {
  const total = chunks.reduce((length, { bytes }) => length + 8 + bytes.length, 12);
  const glb = new ArrayBuffer(total);
  const view = new DataView(glb);
  view.setUint32(0, GLB_MAGIC, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  let offset = 12;
  for (const { type, bytes } of chunks) {
    view.setUint32(offset, bytes.length, true);
    view.setUint32(offset + 4, type, true);
    new Uint8Array(glb, offset + 8, bytes.length).set(bytes);
    offset += 8 + bytes.length;
  }
  return glb;
}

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
    const bytes = padded(new Uint8Array(typed.buffer), 0);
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
  return glbOfChunks([
    { type: GLB_JSON_CHUNK, bytes: padded(new TextEncoder().encode(JSON.stringify(json)), 0x20) },
    { type: GLB_BIN_CHUNK, bytes: bin },
  ]);
}
