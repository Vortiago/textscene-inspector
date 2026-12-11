/** A binary glTF of one node drawing one triangle surface, its arrays given whole. */

import { binChunk, glbOfChunks, jsonChunk } from './triangleGlb';

export interface SurfaceGlb {
  readonly positions: number[];
  readonly normals: number[];
  readonly uvs?: number[];
  readonly tangents?: number[];
  readonly indices?: number[];
  readonly targets?: { POSITION?: number[]; NORMAL?: number[] }[];
}

const FLOAT = 5126;
const UNSIGNED_SHORT = 5123;
const WIDTHS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 } as const;

export function surfaceGlb({
  positions,
  normals,
  uvs,
  tangents,
  indices,
  targets = [],
}: SurfaceGlb): ArrayBuffer {
  const views: object[] = [];
  const accessors: object[] = [];
  const parts: Uint8Array[] = [];
  let byteOffset = 0;
  const accessor = (values: number[], type: keyof typeof WIDTHS, componentType = FLOAT) => {
    const typed = componentType === FLOAT ? new Float32Array(values) : new Uint16Array(values);
    const bytes = new Uint8Array(Math.ceil(typed.byteLength / 4) * 4);
    bytes.set(new Uint8Array(typed.buffer));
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
  const attributes: Record<string, number> = {
    POSITION: accessor(positions, 'VEC3'),
    NORMAL: accessor(normals, 'VEC3'),
  };
  if (uvs) attributes['TEXCOORD_0'] = accessor(uvs, 'VEC2');
  if (tangents) attributes['TANGENT'] = accessor(tangents, 'VEC4');
  const primitive: Record<string, unknown> = { attributes };
  if (indices) primitive['indices'] = accessor(indices, 'SCALAR', UNSIGNED_SHORT);
  if (targets.length)
    primitive['targets'] = targets.map((target) =>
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
