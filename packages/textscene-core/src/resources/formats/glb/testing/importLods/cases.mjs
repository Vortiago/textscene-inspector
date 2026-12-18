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
  const { positions, normals, indices } = surface;
  return { positions, normals, indices };
}

export const CASES = [
  { name: 'sphere', ...sphere(16, 32) },
  { name: 'sphere-without-uvs', ...withoutUvs(sphere(16, 32)) },
  { name: 'wavy-grid', ...wavyGrid(16) },
];
