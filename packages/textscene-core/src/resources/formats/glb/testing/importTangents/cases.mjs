/** The triangle surfaces `measure.mjs` imports through Godot: each glTF primitive's own arrays. */

const QUAD_POSITIONS = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0];
const QUAD_UVS = [0, 1, 1, 1, 1, 0, 0, 0];
const QUAD_INDICES = [0, 1, 2, 0, 2, 3];
const facing = (x, y, z, count) => Array.from({ length: count }, () => [x, y, z]).flat();

/** A sphere of `rings` by `segments`, its seam and poles kept as separate vertices. */
function sphere(rings, segments, uvOf) {
  const positions = [];
  const uvs = [];
  for (let ring = 0; ring <= rings; ring++) {
    const polar = (Math.PI * ring) / rings;
    for (let segment = 0; segment <= segments; segment++) {
      const around = (2 * Math.PI * segment) / segments;
      positions.push(Math.sin(polar) * Math.cos(around), Math.cos(polar), Math.sin(polar) * Math.sin(around));
      uvs.push(...uvOf(segment / segments, ring / rings));
    }
  }
  const indices = [];
  for (let ring = 0; ring < rings; ring++) {
    for (let segment = 0; segment < segments; segment++) {
      const a = ring * (segments + 1) + segment;
      const b = a + segments + 1;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  return { positions, normals: positions, uvs, indices };
}

/** A bumpy grid with UVs that fold back on themselves, so mikktspace splits vertices and mixes orientations. */
function foldedGrid(size) {
  const wave = (x, y) => Math.sin(x * 1.3 + y * 0.7) * 0.4;
  const positions = [];
  const normals = [];
  const uvs = [];
  for (let row = 0; row <= size; row++) {
    for (let column = 0; column <= size; column++) {
      const [x, y] = [column - size / 2, row - size / 2];
      positions.push(x, y, wave(x, y));
      const [dx, dy] = [Math.cos(x * 1.3 + y * 0.7) * 0.52, Math.cos(x * 1.3 + y * 0.7) * 0.28];
      const length = Math.hypot(dx, dy, 1);
      normals.push(-dx / length, -dy / length, 1 / length);
      uvs.push(Math.abs(Math.sin(column * 0.9)), row / size + 0.1 * Math.cos(column * 2.1));
    }
  }
  const indices = [];
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const a = row * (size + 1) + column;
      const b = a + size + 1;
      indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  return { positions, normals, uvs, indices };
}

export const CASES = [
  {
    name: 'quad',
    positions: QUAD_POSITIONS,
    normals: facing(0, 0, 1, 4),
    uvs: QUAD_UVS,
    indices: QUAD_INDICES,
  },
  {
    name: 'quad-mirrored-u',
    positions: QUAD_POSITIONS,
    normals: facing(0, 0, 1, 4),
    uvs: [1, 1, 0, 1, 0, 0, 1, 0],
    indices: QUAD_INDICES,
  },
  {
    name: 'quad-normals-against-winding',
    positions: QUAD_POSITIONS,
    normals: facing(0, 0, -1, 4),
    uvs: QUAD_UVS,
    indices: QUAD_INDICES,
  },
  {
    name: 'triangles-unindexed',
    positions: [0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 0.5, 0, 1, 0],
    normals: facing(0, 0, 1, 6),
    uvs: [0, 1, 1, 1, 0, 0, 1, 1, 1, 0, 0, 0],
  },
  {
    name: 'degenerate-uv',
    positions: [0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0],
    normals: facing(0, 0, 1, 4),
    uvs: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 1, 0],
    indices: [0, 1, 2, 1, 3, 2],
  },
  { name: 'sphere', ...sphere(8, 12, (u, v) => [u, v]) },
  {
    name: 'sphere-warped-uv',
    ...sphere(8, 12, (u, v) => [u * u * 1.7 + 0.3 * v, v + 0.2 * Math.sin(6 * u)]),
  },
  { name: 'folded-grid', ...foldedGrid(6) },
  {
    name: 'quad-blend-shape',
    positions: QUAD_POSITIONS,
    normals: facing(0, 0, 1, 4),
    uvs: QUAD_UVS,
    indices: QUAD_INDICES,
    targets: [
      { POSITION: [0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0], NORMAL: facing(-0.5, 0, 0, 4) },
      { POSITION: facing(0, 0, 0.5, 4) },
    ],
  },
];
