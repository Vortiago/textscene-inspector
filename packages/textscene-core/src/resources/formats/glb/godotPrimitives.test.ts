import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { createGLBMesh } from './glbProcessing';
import { binChunk, glbOfChunks, jsonChunk } from './testing/triangleGlb';
import { meshInstanceSurfaces, type MeshSurface } from './meshInstances';
import { NO_SIDECAR } from './testing/noSidecar';
import { surfaceGlb } from './testing/surfaceGlb.mjs';
import { positionCases, positionGlb } from './testing/primitivePositions.testkit';
import { geometryPrimitive } from '../../meshes/godotSurface';

const NAMING = {
  ...NO_SIDECAR,
  importOptions: { namingVersion: 2, importAsSkeletonBones: false, importsAnimations: true, fileName: 'fan' },
};

/** Six vertices around a hub, as float32 xyz. */
const DISC = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, -1, 1, 0, -1, 0, 0];

/** A GLB of one mesh whose primitives each take `positions` and their own fields, and `document`'s. */
function primitivesGlb(
  primitives: Record<string, unknown>[],
  indices: number[] = [],
  document: Record<string, unknown> = {}
): ArrayBuffer {
  const floats = new Uint8Array(new Float32Array(DISC).buffer);
  const indexBytes = new Uint8Array(new Uint16Array(indices).buffer);
  // A buffer view may not be empty, so a GLB without indices still carries two bytes.
  const indexByteLength = Math.max(indexBytes.length, 2);
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'Disc', mesh: 0 }],
    meshes: [
      { name: 'Disc', primitives: primitives.map((fields) => ({ attributes: { POSITION: 0 }, ...fields })) },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 6, type: 'VEC3', min: [-1, 0, 0], max: [1, 1, 0] },
      { bufferView: 1, componentType: 5123, count: indices.length, type: 'SCALAR' },
      { bufferView: 0, componentType: 5126, count: 6, type: 'VEC3' },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: floats.length },
      { buffer: 0, byteOffset: floats.length, byteLength: indexByteLength },
    ],
    buffers: [{ byteLength: floats.length + indexByteLength }],
    ...document,
  };
  const bin = new Uint8Array(floats.length + indexByteLength);
  bin.set(floats);
  bin.set(indexBytes, floats.length);
  return glbOfChunks([jsonChunk(json), binChunk(bin)]);
}

async function surfaces(glb: ArrayBuffer): Promise<MeshSurface[]> {
  const found: MeshSurface[] = [];
  (await createGLBMesh(glb, NAMING)).traverse((node) => {
    found.push(...meshInstanceSurfaces(node));
  });
  return found;
}

describe('godotPrimitives: required positions', () => {
  it.each(positionCases)(
    'refuses only the file without base positions for the %s primitive',
    async (kind) => {
      const valid = await surfaces(positionGlb(kind, true));
      expect(valid.map((mesh) => mesh.geometry.getAttribute('position').count)).toEqual(
        kind === 'trailing' ? [3, 3] : [3]
      );
      await expect(createGLBMesh(positionGlb(kind, false), NAMING)).rejects.toThrow(/\bPOSITION\b/);
    }
  );
});

describe('godotPrimitives: triangle fans', () => {
  it("reads an indexed fan's indices as a triangle list, as Godot does", async () => {
    const [fan] = await surfaces(primitivesGlb([{ mode: 6, indices: 1 }], [0, 1, 2, 3, 4, 5]));

    expect(Array.from(fan!.geometry.index!.array)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('reads a fan without indices as its vertices in threes', async () => {
    const [fan] = await surfaces(primitivesGlb([{ mode: 6 }]));

    expect(fan!.geometry.index).toBeNull();
  });

  it('fails the load on a fan Godot refuses, as its import fails (edge case)', async () => {
    await expect(surfaces(primitivesGlb([{ mode: 6, indices: 1 }], [0, 1, 2, 3]))).rejects.toThrow(
      'glTF: mesh 0 surface 0 lists 4 triangle indices, not a multiple of 3, so Godot refuses it'
    );
  });

  it('fails the load on a triangle list Godot refuses (edge case)', async () => {
    await expect(surfaces(primitivesGlb([{ indices: 1 }], [0, 1, 2, 3]))).rejects.toThrow(
      'lists 4 triangle indices'
    );
  });

  it('fails the load on a bad list in a surface Godot then refuses, as Godot reads it first', async () => {
    const glb = primitivesGlb([{}, { targets: [{ POSITION: 2 }], indices: 1 }], [0, 1, 2, 3]);

    await expect(surfaces(glb)).rejects.toThrow('mesh 0 surface 1 lists 4 triangle indices');
  });
});

describe('godotPrimitives: refused surfaces', () => {
  it('removes a surface whose target count differs from the first primitive', async () => {
    const found = await surfaces(primitivesGlb([{}, { targets: [{ POSITION: 2 }] }, {}]));

    expect(found).toHaveLength(2);
  });

  it('keeps every surface of a mesh whose primitives agree', async () => {
    const found = await surfaces(primitivesGlb([{}, {}]));

    expect(found).toHaveLength(2);
  });
});

describe('godotPrimitives: points and lines', () => {
  async function drawn(glb: ArrayBuffer): Promise<MeshSurface> {
    const [found] = await surfaces(glb);
    if (!found) throw new Error('expected a drawn glTF surface, found none');
    return found;
  }

  it('marks a POINTS surface as Godot points', async () => {
    const points = await drawn(primitivesGlb([{ mode: 0 }]));

    expect(geometryPrimitive(points.geometry)).toBe('points');
  });

  it('marks a LINES surface as Godot lines', async () => {
    const lines = await drawn(primitivesGlb([{ mode: 1 }]));

    expect(geometryPrimitive(lines.geometry)).toBe('lines');
  });

  it('reads a LINE_LOOP as a line list, as Godot does', async () => {
    const loop = await drawn(primitivesGlb([{ mode: 2 }]));

    expect((loop as THREE.LineSegments).isLineSegments).toBe(true);
    expect(geometryPrimitive(loop.geometry)).toBe('lines');
  });

  it('draws a LINE_STRIP as the line list of its segments', async () => {
    const strip = await drawn(primitivesGlb([{ mode: 3 }]));

    expect((strip as THREE.LineSegments).isLineSegments).toBe(true);
    expect(geometryPrimitive(strip.geometry)).toBe('lines');
    expect(Array.from(strip.geometry.index!.array)).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4, 5]);
  });

  it('draws a LINE_STRIP that is the single root as the line list of its segments', async () => {
    const singleRoot = { extensionsUsed: ['GODOT_single_root'] };

    const root = await createGLBMesh(primitivesGlb([{ mode: 3 }], [], singleRoot), NAMING);

    expect((root as THREE.LineSegments).isLineSegments).toBe(true);
    expect(geometryPrimitive((root as THREE.LineSegments).geometry)).toBe('lines');
  });
});

describe('godotPrimitives: blend shape targets', () => {
  const TRIANGLE = { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1] };
  const MOVED = [0, 0, 1, 0, 0, 1, 0, 0, 1];

  async function shapeOffsets(targets: { POSITION?: number[]; NORMAL?: number[] }[]) {
    const [mesh] = await surfaces(surfaceGlb({ ...TRIANGLE, targets }));
    const { position = [], normal = [] } = mesh!.geometry.morphAttributes;
    return {
      positions: position.map((shape) => Array.from(shape.array)),
      normals: normal.map((shape) => Array.from(shape.array)),
    };
  }

  it("keeps the base's normals for a target without NORMAL, as Godot does", async () => {
    const { normals } = await shapeOffsets([{ POSITION: MOVED }, { NORMAL: MOVED }]);

    expect(normals[0]).toEqual(Array(9).fill(0));
  });

  it("keeps the base's positions for a target without POSITION, as Godot does", async () => {
    const { positions } = await shapeOffsets([{ NORMAL: MOVED }]);

    expect(positions[0]).toEqual(Array(9).fill(0));
  });

  it('moves the base by a target that holds both (edge case)', async () => {
    const { positions, normals } = await shapeOffsets([{ POSITION: MOVED, NORMAL: MOVED }]);

    expect([positions[0], normals[0]]).toEqual([MOVED, MOVED]);
  });
});
