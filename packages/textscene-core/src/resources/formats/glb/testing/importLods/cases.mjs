/** A sphere of `rings` by `segments`, its seam and poles kept as separate vertices. */
function sphere(rings, segments, radius = 1) {
  const positions = [];
  const uvs = [];
  for (let ring = 0; ring <= rings; ring++) {
    const polar = (Math.PI * ring) / rings;
    for (let segment = 0; segment <= segments; segment++) {
      const around = (2 * Math.PI * segment) / segments;
      positions.push(Math.sin(polar) * Math.cos(around), Math.cos(polar), Math.sin(polar) * Math.sin(around));
      uvs.push(segment / segments, ring / rings);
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
  return { positions: positions.map((lane) => lane * radius), normals: positions, uvs, indices };
}

/** A grid of `size` by `size` quads under a wave, its edge an open border. */
function wavyGrid(size) {
  const height = (x, y) => Math.sin(x * 0.9) * Math.cos(y * 0.7) * 0.6;
  const positions = [];
  const normals = [];
  const uvs = [];
  for (let row = 0; row <= size; row++) {
    for (let column = 0; column <= size; column++) {
      const [x, y] = [column - size / 2, row - size / 2];
      positions.push(x, height(x, y), y);
      const dx = Math.cos(x * 0.9) * Math.cos(y * 0.7) * 0.54;
      const dy = -Math.sin(x * 0.9) * Math.sin(y * 0.7) * 0.42;
      const length = Math.hypot(dx, 1, dy);
      normals.push(-dx / length, 1 / length, -dy / length);
      uvs.push(column / size, row / size);
    }
  }
  const indices = [];
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const a = row * (size + 1) + column;
      const b = a + size + 1;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  return { positions, normals, uvs, indices };
}

function withoutUvs(surface) {
  return { ...surface, uvs: undefined };
}

function withoutNormals(surface) {
  return { ...surface, normals: undefined };
}

/** Red by height and green by U, so the colour error weighs on the collapses. */
function coloured(surface) {
  const colors = [];
  for (let vertex = 0; vertex < surface.positions.length / 3; vertex++)
    colors.push((surface.positions[vertex * 3 + 1] + 1) / 2, surface.uvs[vertex * 2], 0.3, 1);
  return { ...surface, colors };
}

/** Every triangle with corners of its own, as a glTF primitive without indices. */
function deindexed({ indices, ...surface }) {
  const corners = (lanes, width) =>
    indices.flatMap((vertex) => lanes.slice(vertex * width, (vertex + 1) * width));
  return {
    positions: corners(surface.positions, 3),
    normals: corners(surface.normals, 3),
    uvs: corners(surface.uvs, 2),
  };
}

/** `count` vertices no triangle uses ahead of the surface's own, which the import drops. */
function withUnusedVertices(surface, count) {
  const unused = (lanes, width) => [
    ...Array.from({ length: count * width }, (_, lane) => lane * 0.25),
    ...lanes,
  ];
  return {
    positions: unused(surface.positions, 3),
    normals: unused(surface.normals, 3).map((lane, at) => (at < count * 3 ? (at % 3 === 1 ? 1 : 0) : lane)),
    uvs: unused(surface.uvs, 2),
    indices: surface.indices.map((vertex) => vertex + count),
  };
}

/** The surfaces as one, each with its own vertices. */
function joined(...surfaces) {
  let vertexCount = 0;
  return surfaces.reduce(
    (joint, surface) => {
      const indices = surface.indices.map((vertex) => vertex + vertexCount);
      vertexCount += surface.positions.length / 3;
      return {
        positions: [...joint.positions, ...surface.positions],
        normals: [...joint.normals, ...surface.normals],
        uvs: [...joint.uvs, ...surface.uvs],
        indices: [...joint.indices, ...indices],
      };
    },
    { positions: [], normals: [], uvs: [], indices: [] }
  );
}

function moved(surface, [x, y, z]) {
  return { ...surface, positions: surface.positions.map((lane, at) => lane + [x, y, z][at % 3]) };
}

/** A large sphere among small ones, which a coarse LOD prunes. */
function scatteredSpheres() {
  const small = Array.from({ length: 12 }, (_, at) =>
    moved(sphere(4, 6, 0.08), [1.6 * Math.cos(at), 0.2 * at - 1, 1.6 * Math.sin(at)])
  );
  return joined(sphere(16, 32), ...small);
}

/** One target that bulges the sphere's top, which makes the surface deformable. */
function withBulge(surface) {
  const bulge = [];
  for (let vertex = 0; vertex < surface.positions.length / 3; vertex++) {
    const y = surface.positions[vertex * 3 + 1];
    bulge.push(0, Math.max(0, y) * 0.5, 0);
  }
  return { ...surface, targets: [{ POSITION: bulge }] };
}

/** Column-major rotation about Z by `angle`, translated by `at`, inverted. */
function inverseRotationAbout(angle, [x, y, z]) {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0, -(c * x + s * y), -(-s * x + c * y), -z, 1];
}

/** A grid on two joints whose rest pose bends Knee away from its bind pose, so the import poses the grid. */
function skinnedColumn(size) {
  const grid = wavyGrid(size);
  const positions = [];
  const joints = [];
  const weights = [];
  for (let vertex = 0; vertex < grid.positions.length / 3; vertex++) {
    const [x, , z] = grid.positions.slice(vertex * 3, vertex * 3 + 3);
    const y = z + size / 2;
    positions.push(x * 0.2, y * 0.2, grid.positions[vertex * 3 + 1] * 0.2);
    const knee = Math.min(1, Math.max(0, (y - size / 2) / 4 + 0.5));
    joints.push(0, 1, 0, 0);
    weights.push(1 - knee, knee, 0, 0);
  }
  const kneeAngle = Math.PI / 3;
  return {
    ...grid,
    positions,
    skin: {
      joints,
      weights,
      nodes: [
        { name: 'Armature', translation: [0.5, 0, 0], children: [1] },
        { name: 'Hip', children: [2] },
        {
          name: 'Knee',
          translation: [0, size * 0.1, 0],
          rotation: [0, 0, Math.sin(kneeAngle / 2), Math.cos(kneeAngle / 2)],
        },
      ],
      jointNodes: [1, 2],
      inverseBindMatrices: [
        ...inverseRotationAbout(0, [0.5, 0, 0]),
        ...inverseRotationAbout(Math.PI / 12, [0.5, size * 0.1, 0]),
      ],
    },
  };
}

export const CASES = [
  { name: 'sphere', ...sphere(16, 32) },
  { name: 'sphere-without-uvs', ...withoutUvs(sphere(16, 32)) },
  { name: 'sphere-without-normals', ...withoutNormals(sphere(16, 32)) },
  { name: 'wavy-grid', ...wavyGrid(16) },
  { name: 'coloured-sphere', ...coloured(sphere(16, 32)) },
  { name: 'non-indexed-sphere', ...deindexed(sphere(12, 24)) },
  { name: 'sphere-with-unused-vertices', ...withUnusedVertices(sphere(16, 32), 5) },
  { name: 'scattered-spheres', ...scatteredSpheres() },
  { name: 'bulging-sphere', ...withBulge(sphere(16, 32)) },
  { name: 'skinned-column', ...skinnedColumn(16) },
  { name: 'quad', ...wavyGrid(1) },
];
