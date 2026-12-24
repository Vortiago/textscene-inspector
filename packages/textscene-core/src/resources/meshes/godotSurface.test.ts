/**
 * godotSurfacesGeometry: Godot mesh surfaces into one THREE.BufferGeometry, one group per
 * surface, tested against the byte-exact wall.tres decode.
 */
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { decodeArrayMeshTres } from '../testing/decodeArrayMeshTres';
import type { ArrayMeshData } from './arraymesh/types';
import {
  geometryPrimitive,
  godotSurfaceParts,
  godotSurfacesGeometry,
  godotTriangleVertices,
  hasInstanceVertices,
  surfaceSkinBounds,
  type GodotSurface,
} from './godotSurface';
import { headlightsSurface, wallQuadSurfaces } from '../testing/arrayMeshSurfaces';
import { UV2_ATTRIBUTE } from './uv2';
import { VERTEX_ID_ATTRIBUTE } from '../../shaders/template/surfaceAttributes';
import {
  VERTEX_STAGE_BONES_ATTRIBUTE,
  VERTEX_STAGE_WEIGHTS_ATTRIBUTE,
  withGodotAttributes,
} from '../../shaders/spatial/meshAttributes';

const WALL_TRES = `[gd_resource type="ArrayMesh" format=4 uid="uid://bett1yahcwe25"]

[ext_resource type="Material" path="res://stage/tile_material.tres" id="1_a5mma"]

[resource]
_surfaces = ${wallQuadSurfaces({ material: 'ExtResource("1_a5mma")' })}
blend_shape_mode = 0
`;

/**
 * The wall quad (uncompressed) followed by truck_cab.tres's `headlights` surface
 * (ARRAY_FLAG_COMPRESS_ATTRIBUTES). Godot writes both layouts into one mesh, and
 * every surface merges into one geometry, so a surface read at the wrong stride
 * does not merely draw wrong, it takes the merged bounds down with it.
 */
const MIXED_LAYOUT_TRES = WALL_TRES.replace(
  '}]\nblend_shape_mode = 0',
  `}, ${headlightsSurface({ name: 'headlights' })}]
blend_shape_mode = 0`
);

/** The single-triangle surface these tests vary one field of at a time. */
function triangle(overrides: Partial<ArrayMeshData['surfaces'][number] & GodotSurface> = {}) {
  return {
    surfaceIndex: 0,
    format: 0,
    vertexCount: 3,
    indexCount: 3,
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
    indices: new Uint32Array([0, 1, 2]),
    materialPath: 'res://a.tres',
    ...overrides,
  };
}

describe('godotSurfacesGeometry', () => {
  it('retains the independent surface and bone boxes in draw order', () => {
    const left = { position: { x: -1, y: 0, z: 0 }, size: { x: 1, y: 1, z: 1 } };
    const right = { position: { x: 2, y: 0, z: 0 }, size: { x: 3, y: 1, z: 1 } };
    const stored = [
      { surface: left, bones: [left, right] },
      { surface: right, bones: [] },
    ];
    const geometry = godotSurfacesGeometry(
      stored.map((bounds) =>
        triangle({ bounds, bones: { indices: new Uint16Array(12), weights: new Float32Array(12) } })
      )
    );
    expect(surfaceSkinBounds(geometry)).toEqual(stored);
  });

  it('keeps the slot of a generated surface before a saved rigid surface', () => {
    const surface = { position: { x: 5, y: 0, z: 0 }, size: { x: 1, y: 1, z: 1 } };
    const bounds = { surface, bones: [] };
    const geometry = godotSurfacesGeometry([triangle(), triangle({ surfaceIndex: 1, bounds })]);
    expect(surfaceSkinBounds(geometry)).toStrictEqual([undefined, bounds]);
    expect(hasInstanceVertices(geometry)).toBe(false);
  });

  it('leaves generated and unsaved meshes without stored boxes', () => {
    const skinned = triangle({ bones: { indices: new Uint16Array(12), weights: new Float32Array(12) } });
    expect(surfaceSkinBounds(godotSurfacesGeometry([skinned]))).toBeUndefined();
    expect(surfaceSkinBounds(godotSurfacesGeometry([triangle()]))).toBeUndefined();
    expect(surfaceSkinBounds(new THREE.BufferGeometry())).toBeUndefined();
  });

  it('builds a BufferGeometry with position, uv, index and Godot normals', () => {
    const geo = godotSurfacesGeometry(decodeArrayMeshTres(WALL_TRES, 'res://mesh.tres').surfaces);

    expect(geo).toBeInstanceOf(THREE.BufferGeometry);
    expect(geo.getAttribute('position').count).toBe(4);
    expect(geo.getAttribute('uv').count).toBe(4);
    expect(geo.getIndex()!.count).toBe(6);
    // Godot's decoded per-vertex normals flow through: the planar quad → +Z.
    const normal = geo.getAttribute('normal');
    expect(normal.count).toBe(4);
    expect(normal.getZ(0)).toBeCloseTo(1, 3);
  });

  it('falls back to computeVertexNormals when a surface has no decoded normals', () => {
    const data: ArrayMeshData = {
      surfaces: [
        {
          surfaceIndex: 0,
          format: 0, // no NORMAL bit → surface.normals undefined
          vertexCount: 3,
          indexCount: 3,
          // Godot-style CW winding from +Z. The builder reverses it to CCW so
          // computeVertexNormals() yields the outward +Z normal.
          positions: new Float32Array([0, 0, 0, 0, 1, 0, 1, 0, 0]),
          indices: new Uint32Array([0, 1, 2]),
        },
      ],
    };
    const geo = godotSurfacesGeometry(data.surfaces);
    expect(geo.getAttribute('normal').count).toBe(3);
    expect(geo.getAttribute('normal').getZ(0)).toBeCloseTo(1, 3);
  });

  it("flips V so Godot's top-left-origin UVs match the app's flipY=true textures", () => {
    // Godot writes V from the image top. three.js uploads textures bottom-up by
    // default (as spriteFrame.ts and tileGeometry.ts assume), so a pass-through V
    // samples an atlas mirrored. V=0 (Godot's top edge) must become V=1 here.
    const uv = godotSurfacesGeometry([
      triangle({ uvs: new Float32Array([0, 0, 1, 0.25, 0.5, 1]) }),
    ]).getAttribute('uv');

    // U is untouched. Only V is mirrored.
    expect([uv.getX(0), uv.getY(0)]).toEqual([0, 1]);
    expect([uv.getX(1), uv.getY(1)]).toEqual([1, 0.75]);
    expect([uv.getX(2), uv.getY(2)]).toEqual([0.5, 0]);
  });

  it('reads the image top-left where no surface has a UV, as Godot samples (0, 0)', () => {
    const uv = godotSurfacesGeometry([triangle({ uvs: undefined })]).getAttribute('uv');

    expect(Array.from(uv.array)).toEqual([0, 1, 0, 1, 0, 1]);
  });

  it('converts a UV-less surface too, so one geometry never holds two V spaces', () => {
    const uv = godotSurfacesGeometry([triangle(), triangle({ uvs: undefined })]).getAttribute('uv');

    expect(uv.getY(0)).toBe(1); // written 0 → image top
    expect(uv.getY(3)).toBe(1); // unwritten 0 → same edge, not the opposite one
    expect(uv.getY(4)).toBe(1);
  });

  it("writes UV2 in Godot's top-down V, which the UV2 binding samples", () => {
    const uv2 = godotSurfacesGeometry([
      triangle({ uv2s: new Float32Array([0, 0.25, 1, 0.5, 0.5, 1]) }),
    ]).getAttribute(UV2_ATTRIBUTE);

    expect(Array.from(uv2.array)).toEqual([0, 0.25, 1, 0.5, 0.5, 1]);
  });

  it('gives a mesh without UV2 no UV2 attribute', () => {
    const geometry = godotSurfacesGeometry([triangle()]);

    expect(geometry.getAttribute(UV2_ATTRIBUTE)).toBeUndefined();
  });

  it('leaves a surface without UV2 at (0, 0), where Godot samples it (edge case)', () => {
    const uv2 = godotSurfacesGeometry([
      triangle({ uv2s: new Float32Array([1, 1, 1, 1, 1, 1]) }),
      triangle(),
    ]).getAttribute(UV2_ATTRIBUTE);

    expect(Array.from(uv2.array).slice(6)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it("carries Godot's tangents as a four-component tangent attribute", () => {
    const tangents = new Float32Array([1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 0, -1]);
    const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]);

    const tangent = godotSurfacesGeometry([triangle({ normals, tangents })]).getAttribute('tangent');

    expect(tangent.itemSize).toBe(4);
    expect(Array.from(tangent.array)).toEqual([1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 0, -1]);
  });

  it('draws the normals and tangents a surface reads from its stored lanes, not its arrays', () => {
    const normals = new Float32Array(9).fill(1);
    const tangents = new Float32Array(12).fill(1);
    const drawnFrame = { normals: new Float32Array(9).fill(2), tangents: new Float32Array(12).fill(2) };

    const geometry = godotSurfacesGeometry([triangle({ normals, tangents, drawnFrame })]);

    expect(Array.from(geometry.getAttribute('normal').array)).toEqual(Array(9).fill(2));
    expect(Array.from(geometry.getAttribute('tangent').array)).toEqual(Array(12).fill(2));
  });

  it('leaves the tangents to three when a surface has none (edge case)', () => {
    const tangents = new Float32Array(12).fill(1);

    const geometry = godotSurfacesGeometry([triangle({ tangents }), triangle()]);

    expect(geometry.getAttribute('tangent')).toBeUndefined();
  });

  it("writes Godot's bone indices and weights as three's skin attributes", () => {
    const boneIndices = new Uint16Array([0, 1, 0, 0, 1, 2, 0, 0, 2, 2, 0, 0]);
    const boneWeights = new Float32Array([1, 0, 0, 0, 0.25, 0.75, 0, 0, 1, 0, 0, 0]);

    const geometry = godotSurfacesGeometry([
      triangle({ bones: { indices: boneIndices, weights: boneWeights } }),
    ]);

    expect(Array.from(geometry.getAttribute('skinIndex').array)).toEqual(Array.from(boneIndices));
    expect(Array.from(geometry.getAttribute('skinWeight').array)).toEqual(Array.from(boneWeights));
    expect(geometry.getAttribute('skinIndex').itemSize).toBe(4);
  });

  it("keeps each surface's bones at its own vertices when surfaces merge", () => {
    const first = triangle({
      bones: { indices: new Uint16Array(12).fill(3), weights: new Float32Array(12).fill(0.5) },
    });
    const second = triangle({
      bones: { indices: new Uint16Array(12).fill(7), weights: new Float32Array(12).fill(0.25) },
    });

    const geometry = godotSurfacesGeometry([first, second]);

    expect(geometry.getAttribute('skinIndex').getX(0)).toBe(3);
    expect(geometry.getAttribute('skinIndex').getX(3)).toBe(7);
    expect(geometry.getAttribute('skinWeight').getX(5)).toBe(0.25);
  });

  it('writes no skin attribute unless every surface has bones, so a mesh never skins half (edge case)', () => {
    const skinned = triangle({
      bones: { indices: new Uint16Array(12), weights: new Float32Array(12) },
    });

    const geometry = godotSurfacesGeometry([skinned, triangle()]);

    expect(geometry.getAttribute('skinIndex')).toBeUndefined();
    expect(geometry.getAttribute('skinWeight')).toBeUndefined();
  });

  it('gives the vertex stage the bones of a skinned surface and zeros for one without (edge case)', () => {
    const skinned = triangle({
      bones: { indices: new Uint16Array(12).fill(4), weights: new Float32Array(12).fill(0.5) },
    });

    const geometry = godotSurfacesGeometry([skinned, triangle()]);

    expect(geometry.getAttribute(VERTEX_STAGE_BONES_ATTRIBUTE).getX(2)).toBe(4);
    expect(geometry.getAttribute(VERTEX_STAGE_BONES_ATTRIBUTE).getX(3)).toBe(0);
    expect(geometry.getAttribute(VERTEX_STAGE_WEIGHTS_ATTRIBUTE).getW(2)).toBe(0.5);
  });

  it('gives the vertex stage its own bones where a surface has them', () => {
    const geometry = godotSurfacesGeometry([
      triangle({
        bones: { indices: new Uint16Array(12).fill(1), weights: new Float32Array(12).fill(0.25) },
        vertexStageBones: { indices: new Uint16Array(12).fill(9), weights: new Float32Array(12).fill(0.75) },
      }),
    ]);

    expect(geometry.getAttribute('skinIndex').getX(0)).toBe(1);
    expect(geometry.getAttribute(VERTEX_STAGE_BONES_ATTRIBUTE).getX(0)).toBe(9);
    expect(geometry.getAttribute(VERTEX_STAGE_WEIGHTS_ATTRIBUTE).getX(0)).toBe(0.75);
  });

  it('leaves the vertex stage to the skin attributes when every surface skins with its own bones', () => {
    const skinned = triangle({
      bones: { indices: new Uint16Array(12).fill(4), weights: new Float32Array(12).fill(0.5) },
    });

    const geometry = godotSurfacesGeometry([skinned, skinned]);

    expect(geometry.getAttribute('skinIndex').getX(3)).toBe(4);
    expect(geometry.getAttribute(VERTEX_STAGE_BONES_ATTRIBUTE)).toBeUndefined();
  });

  it('writes each custom array a surface has, and zeros for a surface without it', () => {
    const custom = new Float32Array(12).fill(0.5);

    const geometry = godotSurfacesGeometry([triangle(), triangle({ customs: [undefined, custom] })]);

    expect(geometry.getAttribute('custom0')).toBeUndefined();
    expect(geometry.getAttribute('custom1').getX(0)).toBe(0);
    expect(geometry.getAttribute('custom1').getW(3)).toBe(0.5);
  });

  it('gives a surface without bones no skin attribute', () => {
    const geometry = godotSurfacesGeometry([triangle()]);

    expect(geometry.getAttribute('skinIndex')).toBeUndefined();
  });

  it('adds one draw group per surface for per-surface materials', () => {
    const geo = godotSurfacesGeometry(decodeArrayMeshTres(WALL_TRES, 'res://mesh.tres').surfaces);

    expect(geo.groups).toHaveLength(1);
    expect(geo.groups[0]).toMatchObject({ start: 0, count: 6, materialIndex: 0 });
  });

  it('computes a finite bounding sphere for a mesh mixing compressed and uncompressed surfaces', () => {
    // A compressed surface read at the uncompressed stride gives NaN positions,
    // a NaN bounding sphere for the whole geometry, and a camera that cannot frame it.
    const geo = godotSurfacesGeometry(decodeArrayMeshTres(MIXED_LAYOUT_TRES, 'res://mesh.tres').surfaces);

    geo.computeBoundingSphere();
    geo.computeBoundingBox();
    expect(Number.isFinite(geo.boundingSphere!.radius)).toBe(true);
    expect(geo.boundingSphere!.radius).toBeGreaterThan(0);
    for (const v of [geo.boundingBox!.min, geo.boundingBox!.max]) {
      expect([v.x, v.y, v.z].every(Number.isFinite)).toBe(true);
    }
    expect(geo.groups).toHaveLength(2);
  });

  it("merges multiple surfaces, re-basing each surface's indices and grouping them", () => {
    const data: ArrayMeshData = {
      surfaces: [triangle(), triangle({ materialPath: 'res://b.tres' })],
    };

    const geo = godotSurfacesGeometry(data.surfaces);

    expect(geo.getAttribute('position').count).toBe(6);
    expect(geo.groups).toHaveLength(2);
    expect(geo.groups[1]).toMatchObject({ start: 3, count: 3, materialIndex: 1 });
    // Surface 1's indices [0,1,2] are re-based by +3 AND winding-reversed
    // (Godot CW → three.js CCW), so [0,1,2] → [3, 5, 4] in the merged buffer.
    expect(Array.from(geo.getIndex()!.array).slice(3)).toEqual([3, 5, 4]);
    // The V flip must follow surface 1 to its offset, not stop at surface 0:
    // a flip that forgot `vertexBase` passes the single-surface test above.
    const uv = geo.getAttribute('uv');
    expect(uv.getY(3)).toBe(1);
    expect(uv.getY(5)).toBe(0);
  });
});

describe('godotSurfacesGeometry of several surfaces', () => {
  const surfaceOf = (vertexCount: number): GodotSurface => ({
    positions: new Float32Array(vertexCount * 3),
    indices: Array.from({ length: vertexCount }, (_, vertex) => vertex),
    primitive: 'points',
  });

  // Godot gives each surface its own vertex array, so `gl_VertexIndex` counts from 0 in each.
  const vertexIds = (geometry: THREE.BufferGeometry) => [
    ...withGodotAttributes(geometry, 'points').getAttribute(VERTEX_ID_ATTRIBUTE).array,
  ];

  it("counts each vertex from 0 in its own surface's part of the merged arrays", () => {
    const geometry = godotSurfacesGeometry([surfaceOf(3), surfaceOf(2), surfaceOf(1)]);
    expect(vertexIds(geometry)).toEqual([0, 1, 2, 0, 1, 0]);
  });

  it('counts every vertex of one surface (edge case)', () => {
    expect(vertexIds(godotSurfacesGeometry([surfaceOf(3)]))).toEqual([0, 1, 2]);
  });
});

describe('godotSurfacesGeometry for a points surface', () => {
  const POINT: GodotSurface = { positions: new Float32Array([1, 2, 3]), indices: [0], primitive: 'points' };

  it('draws each vertex through its index, in one draw group', () => {
    const geometry = godotSurfacesGeometry([POINT]);
    expect(Array.from(geometry.getIndex()!.array)).toEqual([0]);
    expect(geometry.groups).toHaveLength(1);
    expect(Array.from(geometry.getAttribute('position').array)).toEqual([1, 2, 3]);
  });

  // Godot lights a surface with no ARRAY_NORMAL as a normal of +Z in node space, measured with
  // `pnpm ref:godot` under a light from each of ten directions.
  it('gives a point the normal Godot lights it with, +Z', () => {
    const normal = godotSurfacesGeometry([POINT]).getAttribute('normal');
    expect(Array.from(normal.array)).toEqual([0, 0, 1]);
  });
});

describe('godotSurfacesGeometry of points surfaces', () => {
  const points = (positions: number[], extra: Partial<GodotSurface> = {}): GodotSurface => ({
    positions: new Float32Array(positions),
    indices: new Uint32Array([0]),
    primitive: 'points',
    ...extra,
  });

  it('merges points surfaces into one geometry, a draw group each, with indices offset', () => {
    const geometry = godotSurfacesGeometry([
      points([0, 0, 0, 1, 0, 0], { indices: new Uint32Array([1, 0]) }),
      points([0, 2, 0]),
    ]);

    expect(geometry.getAttribute('position').count).toBe(3);
    expect(Array.from(geometry.getIndex()!.array)).toEqual([1, 0, 2]);
    expect(geometry.groups.map((g) => [g.start, g.count, g.materialIndex])).toEqual([
      [0, 2, 0],
      [2, 1, 1],
    ]);
  });

  it('tags the geometry as drawn by points, and a triangle geometry as triangles', () => {
    expect(geometryPrimitive(godotSurfacesGeometry([points([0, 0, 0])]))).toBe('points');
    expect(geometryPrimitive(godotSurfacesGeometry([triangle()]))).toBe('triangles');
  });
});

describe('godotSurfaceParts', () => {
  it('preserves original surface indices when the body needs a skinned draw', () => {
    const rigid = triangle({ surfaceIndex: 0 });
    const skin = triangle({
      surfaceIndex: 1,
      bones: { indices: new Uint16Array(12), weights: new Float32Array(12) },
    });
    const parts = godotSurfaceParts([rigid, skin]);
    expect(parts.map((p) => p.surfaces.map((s) => s.surfaceIndex))).toEqual([[1], [0]]);
    expect(parts.map((p) => hasInstanceVertices(p.geometry))).toEqual([true, false]);
  });

  it('recognizes vertex deformation from blend shapes alone', () => {
    expect(hasInstanceVertices(godotSurfacesGeometry([triangle({ hasBlendShapes: true })]))).toBe(true);
  });

  const point = (tag: string): GodotSurface & { tag: string } => ({
    positions: new Float32Array([0, 0, 0]),
    indices: [0],
    primitive: 'points',
    tag,
  });
  const tri = (tag: string): GodotSurface & { tag: string } => ({ ...triangle(), tag });

  it('draws a mesh of only triangles as one part', () => {
    const parts = godotSurfaceParts([tri('a'), tri('b')]);

    expect(parts).toHaveLength(1);
    expect(parts[0]!.surfaces.map((s) => s.tag)).toEqual(['a', 'b']);
    expect(geometryPrimitive(parts[0]!.geometry)).toBe('triangles');
  });

  it('draws a mesh of only points as one points part', () => {
    const parts = godotSurfaceParts([point('a')]);

    expect(parts).toHaveLength(1);
    expect(geometryPrimitive(parts[0]!.geometry)).toBe('points');
  });

  it('splits triangle and points surfaces into a part each, triangles first, keeping each surface', () => {
    const parts = godotSurfaceParts([point('dots'), tri('wall'), point('more dots')]);

    expect(parts.map((part) => geometryPrimitive(part.geometry))).toEqual(['triangles', 'points']);
    expect(parts.map((part) => part.surfaces.map((s) => s.tag))).toEqual([['wall'], ['dots', 'more dots']]);
    expect(parts[1]!.geometry.groups.map((g) => g.materialIndex)).toEqual([0, 1]);
  });

  it('draws no part for a mesh with no surface', () => {
    expect(godotSurfaceParts([])).toEqual([]);
  });
});

describe('godotTriangleVertices', () => {
  const quad = (indices: number[]): GodotSurface => ({
    positions: new Float32Array(12),
    indices,
  });

  it("gives each triangle's vertices in the order Godot stored them", () => {
    const geometry = godotSurfacesGeometry([quad([0, 1, 2, 0, 2, 3])]);
    expect(Array.from(godotTriangleVertices(geometry))).toEqual([0, 1, 2, 0, 2, 3]);
  });

  it('offsets the vertices of a later surface into the merged geometry', () => {
    const geometry = godotSurfacesGeometry([quad([0, 1, 2]), quad([0, 1, 2])]);
    expect(Array.from(godotTriangleVertices(geometry))).toEqual([0, 1, 2, 4, 5, 6]);
  });

  it('leaves out the LODs after the full surface', () => {
    const lods = [{ edgeLength: 0.5, indices: [0, 2, 3] }];
    const geometry = godotSurfacesGeometry([{ ...quad([0, 1, 2, 0, 2, 3]), lods }]);
    expect(Array.from(godotTriangleVertices(geometry))).toEqual([0, 1, 2, 0, 2, 3]);
  });

  it('reads a geometry with no index three vertices at a time, in the stored winding', () => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    expect(Array.from(godotTriangleVertices(geometry))).toEqual([0, 2, 1]);
  });

  it('gives the stored order once the vertex stage has turned each triangle', () => {
    const geometry = withGodotAttributes(godotSurfacesGeometry([quad([0, 1, 2, 0, 2, 3])]));
    expect(Array.from(godotTriangleVertices(geometry))).toEqual([0, 1, 2, 0, 2, 3]);
  });

  it('drops the vertices of an incomplete triangle', () => {
    const geometry = godotSurfacesGeometry([quad([0, 1, 2, 3])]);
    expect(Array.from(godotTriangleVertices(geometry))).toEqual([0, 1, 2]);
  });
});

describe('godotSurfacesGeometry vertex colours', () => {
  const RED_GREEN_BLUE = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 127, 0, 0, 255, 255]);

  it('carries the stored RGBA8 bytes as a normalised four-wide colour attribute', () => {
    const geo = godotSurfacesGeometry([triangle({ colors: RED_GREEN_BLUE })]);
    const color = geo.getAttribute('color') as THREE.BufferAttribute;

    expect(color.itemSize).toBe(4);
    expect(color.normalized).toBe(true);
    expect(Array.from(color.array)).toEqual(Array.from(RED_GREEN_BLUE));
  });

  it('adds no colour attribute for surfaces that carry none', () => {
    expect(godotSurfacesGeometry([triangle()]).hasAttribute('color')).toBe(false);
  });

  it('reads white for a surface with no colour beside one that has colours', () => {
    const geo = godotSurfacesGeometry([triangle({ colors: RED_GREEN_BLUE }), triangle({ surfaceIndex: 1 })]);

    expect(Array.from(geo.getAttribute('color').array).slice(12)).toEqual(Array(12).fill(255));
  });
});

describe('godotSurfacesGeometry of lines surfaces', () => {
  const SEGMENTS = triangle({ primitive: 'lines', indices: new Uint32Array([0, 1, 1, 2]) });

  it('keeps the segments in order, with no winding to swap', () => {
    const geo = godotSurfacesGeometry([SEGMENTS]);

    expect(Array.from(geo.getIndex()!.array)).toEqual([0, 1, 1, 2]);
  });

  it('names the primitive the geometry draws, and triangles for none', () => {
    expect(geometryPrimitive(godotSurfacesGeometry([SEGMENTS]))).toBe('lines');
    expect(geometryPrimitive(godotSurfacesGeometry([triangle()]))).toBe('triangles');
  });

  it("gives every vertex Godot's default normal, as a points surface gets", () => {
    const normals = godotSurfacesGeometry([{ ...SEGMENTS, normals: undefined }]).getAttribute('normal');

    expect(Array.from(normals.array)).toEqual([0, 0, 1, 0, 0, 1, 0, 0, 1]);
  });

  it('draws the lines of a mesh after its triangles and points, as a part of their own', () => {
    const parts = godotSurfaceParts([
      SEGMENTS,
      triangle({ surfaceIndex: 1, primitive: 'points' }),
      triangle({ surfaceIndex: 2 }),
    ]);

    expect(parts.map((part) => part.surfaces.map((surface) => surface.surfaceIndex))).toEqual([
      [2],
      [1],
      [0],
    ]);
    expect(parts.map((part) => geometryPrimitive(part.geometry))).toEqual(['triangles', 'points', 'lines']);
  });
});
