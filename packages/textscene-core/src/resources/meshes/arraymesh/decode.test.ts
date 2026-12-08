/**
 * The ArrayMesh decode: a text ArrayMesh (.tres, format=4) into per-surface typed
 * arrays. The fixtures are byte-exact copies of converted demo meshes, so the
 * decoder meets the real layout: base64 PackedByteArray and the uint64 `format`.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as logger from '@textscene/utils/logger';
import { headlightsSurface, truncatedSurface, wallQuadSurfaces } from '../../testing/arrayMeshSurfaces';
import { decodeArrayMeshTres } from '../../testing/decodeArrayMeshTres';
import { godotSurfaceParts, surfaceBoneCounts } from '../godotSurface.js';

let warnSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  warnSpy.mockRestore();
});

/** Every vertex of `tangents` equals `expected` to 5 decimals, the uint16 grid's precision. */
function expectTangents(tangents: Float32Array | undefined, expected: number[]): void {
  expect(tangents).toBeDefined();
  for (let v = 0; v < tangents!.length / 4; v++) {
    expected.forEach((component, i) => expect(tangents![v * 4 + i]).toBeCloseTo(component, 5));
  }
}

/**
 * scenes/demos/3d/platformer/stage/meshes/wall.res: a 4-vertex quad, one
 * surface, one material. format 34359742487 = VERTEX|NORMAL|TANGENT|TEX_UV|INDEX,
 * uncompressed (no ARRAY_FLAG_COMPRESS_ATTRIBUTES). vertex 0 = (-1,-1,1).
 */
const WALL_TRES = `[gd_resource type="ArrayMesh" format=4 uid="uid://bett1yahcwe25"]

[ext_resource type="Material" path="res://stage/tile_material.tres" id="1_a5mma"]

[resource]
resource_name = "tiles_wall"
_surfaces = ${wallQuadSurfaces({ material: 'ExtResource("1_a5mma")', name: 'tile_material' })}
blend_shape_mode = 0
`;

/** Godot 4.6.3's save of one triangle added with no ARRAY_INDEX: no `index_count`, no `index_data`. */
const UNINDEXED_TRES = `[gd_resource type="ArrayMesh" format=3]

[resource]
_surfaces = [{
"aabb": AABB(0, 0, 0, 1, 1, 1e-05),
"format": 34359738369,
"primitive": 3,
"uv_scale": Vector4(0, 0, 0, 0),
"vertex_count": 3,
"vertex_data": PackedByteArray(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 128, 63, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 128, 63, 0, 0, 0, 0)
}]
`;

describe('decodeArrayMesh', () => {
  it('draws a surface saved with no indices in vertex order', () => {
    const surface = decodeArrayMeshTres(UNINDEXED_TRES, 'res://mesh.tres').surfaces[0]!;

    expect([...surface.indices]).toEqual([0, 1, 2]);
    expect(surface.indexCount).toBe(3);
  });

  it('parses surface metadata (count, format, vertex/index counts)', () => {
    const mesh = decodeArrayMeshTres(WALL_TRES, 'res://mesh.tres');

    expect(mesh.surfaces).toHaveLength(1);
    const surface = mesh.surfaces[0]!;
    expect(surface.format).toBe(34359742487);
    expect(surface.vertexCount).toBe(4);
    expect(surface.indexCount).toBe(6);
  });

  it('decodes vertex positions (3×float32, first in the vertex stride)', () => {
    const surface = decodeArrayMeshTres(WALL_TRES, 'res://mesh.tres').surfaces[0]!;

    expect(surface.positions).toHaveLength(4 * 3);
    // Vertex 0 = (-1, -1, 1) per the surface AABB(-1,-1,1, 2,2,~0).
    expect(surface.positions[0]).toBeCloseTo(-1, 4);
    expect(surface.positions[1]).toBeCloseTo(-1, 4);
    expect(surface.positions[2]).toBeCloseTo(1, 4);
    // Every vertex lies within the AABB: x,y ∈ [-1,1], z ≈ 1.
    for (let i = 0; i < 4; i++) {
      expect(surface.positions[i * 3 + 0]).toBeGreaterThanOrEqual(-1.001);
      expect(surface.positions[i * 3 + 0]).toBeLessThanOrEqual(1.001);
      expect(surface.positions[i * 3 + 2]).toBeCloseTo(1, 2);
    }
  });

  it('decodes 2-byte index_data into the one index width every surface carries', () => {
    const surface = decodeArrayMeshTres(WALL_TRES, 'res://mesh.tres').surfaces[0]!;

    expect(surface.indices).toBeInstanceOf(Uint32Array);
    expect(Array.from(surface.indices)).toEqual([2, 0, 3, 2, 1, 0]);
  });

  it('decodes UV1 from attribute_data when TEX_UV is present (2×float32)', () => {
    const surface = decodeArrayMeshTres(WALL_TRES, 'res://mesh.tres').surfaces[0]!;

    expect(surface.uvs).toBeDefined();
    expect(surface.uvs).toHaveLength(4 * 2);
    for (const v of surface.uvs!) expect(Number.isFinite(v)).toBe(true);
  });

  it('decodes Godot packed octahedral normals (wall quad faces +Z)', () => {
    const surface = decodeArrayMeshTres(WALL_TRES, 'res://mesh.tres').surfaces[0]!;

    expect(surface.normals).toBeDefined();
    expect(surface.normals).toHaveLength(4 * 3);
    for (let i = 0; i < 4; i++) {
      const nx = surface.normals![i * 3 + 0]!;
      const ny = surface.normals![i * 3 + 1]!;
      const nz = surface.normals![i * 3 + 2]!;
      // unit length
      expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1, 3);
      // planar quad in the XY plane at z=1 → normal (0, 0, 1)
      expect(nx).toBeCloseTo(0, 2);
      expect(ny).toBeCloseTo(0, 2);
      expect(nz).toBeCloseTo(1, 2);
    }
  });

  it("resolves each surface's material to its res:// path via the file's ext_resources", () => {
    const surface = decodeArrayMeshTres(WALL_TRES, 'res://mesh.tres').surfaces[0]!;
    // "material": ExtResource("1_a5mma") → the [ext_resource] with that id.
    expect(surface.materialPath).toBe('res://stage/tile_material.tres');
  });

  it('decodes multiple surfaces with per-surface groups-worth of data and materials', () => {
    const mesh = decodeArrayMeshTres(TWO_SURFACE_TRES, 'res://mesh.tres');
    expect(mesh.surfaces).toHaveLength(2);
    expect(mesh.surfaces[0]!.materialPath).toBe('res://a.tres');
    expect(mesh.surfaces[1]!.materialPath).toBe('res://b.tres');
    expect(mesh.surfaces[0]!.vertexCount).toBe(4);
    expect(mesh.surfaces[1]!.vertexCount).toBe(4);
  });

  it("addresses a surface material declared in the mesh's own .tres as a sub-resource path", () => {
    // Godot writes this form when the mesh carries its own materials. The
    // material lives in a different document from the previewed scene, so only
    // its owning file plus its id can find it.
    const mesh = decodeArrayMeshTres(OWN_MATERIAL_TRES, 'res://vehicles/meshes/wheel.tres');
    expect(mesh.surfaces[0]!.materialPath).toBe('res://vehicles/meshes/wheel.tres::StandardMaterial3D_shvqh');
  });

  it("resolves a surface's material named by the old-style integer index", () => {
    // `_parse_sub_resource` takes TK_NUMBER (`resource_format_text.cpp:107`), and
    // the header's `id=3` is read as the string "3" (`:1048`).
    const mesh = decodeArrayMeshTres(INDEXED_MATERIAL_TRES, 'res://vehicles/meshes/wheel.tres');
    expect(mesh.surfaces[0]!.materialPath).toBe('res://vehicles/meshes/wheel.tres::3');
  });
});

/** wheel.tres's shape: the surface's material is a `[sub_resource]` of the same file. */
const OWN_MATERIAL_TRES = WALL_TRES.replace(
  '"material": ExtResource("1_a5mma"),',
  '"material": SubResource("StandardMaterial3D_shvqh"),'
).replace(
  '[resource]',
  `[sub_resource type="StandardMaterial3D" id="StandardMaterial3D_shvqh"]
albedo_color = Color(0.2565747, 0.2565747, 0.2565747, 1)
roughness = 0.8

[resource]`
);

/** `OWN_MATERIAL_TRES` with the material declared and referenced by integer index. */
const INDEXED_MATERIAL_TRES = OWN_MATERIAL_TRES.replace(
  '"material": SubResource("StandardMaterial3D_shvqh"),',
  '"material": SubResource(3),'
).replace('id="StandardMaterial3D_shvqh"', 'id=3');

/** Two quads with the wall quad's positions but their own UVs, and distinct materials a/b. */
const TWO_SURFACE_TRES = `[gd_resource type="ArrayMesh" format=4 uid="uid://two"]

[ext_resource type="Material" path="res://a.tres" id="1_a"]
[ext_resource type="Material" path="res://b.tres" id="2_b"]

[resource]
_surfaces = [{
"attribute_data": PackedByteArray("AAAAAAAAgD4AAIA+AACAPgAAgD8AAAAAAABAPwAAAAA="),
"format": 34359742487,
"index_count": 6,
"index_data": PackedByteArray("AgAAAAMAAgABAAAA"),
"material": ExtResource("1_a"),
"primitive": 3,
"vertex_count": 4,
"vertex_data": PackedByteArray("AACAvwAAgL8AAIA/AACAPwAAgL8AAIA/AACAPwAAgD8AAIA/AACAvwAAgD8AAIA//3//f////7//f/9/////v/9//3////+//3//f////78=")
}, {
"attribute_data": PackedByteArray("AAAAAAAAgD4AAIA+AACAPgAAgD8AAAAAAABAPwAAAAA="),
"format": 34359742487,
"index_count": 6,
"index_data": PackedByteArray("AgAAAAMAAgABAAAA"),
"material": ExtResource("2_b"),
"primitive": 3,
"vertex_count": 4,
"vertex_data": PackedByteArray("AACAvwAAgL8AAIA/AACAPwAAgL8AAIA/AACAPwAAgD8AAIA/AACAvwAAgD8AAIA//3//f////7//f/9/////v/9//3////+//3//f////78=")
}]
blend_shape_mode = 0
`;

/**
 * truck_cab.tres's `headlights` surface alone. Expected values are Godot 4.6.3's own
 * ArrayMesh.surface_get_arrays() for these bytes.
 */
const COMPRESSED_TRES = `[gd_resource type="ArrayMesh" format=4]

[resource]
_surfaces = [${headlightsSurface({ name: 'headlights' })}]
blend_shape_mode = 0
`;

/**
 * Hand-built, compressed with NORMAL and no TANGENT: format 34896613379 = VERTEX|NORMAL|INDEX
 * + ARRAY_FLAG_COMPRESS_ATTRIBUTES + ARRAY_FLAG_FORMAT_VERSION_2. With no tangent the octahedral pair (the inverse of
 * `octToVec3`) is the normal itself, +Y, +X and +Z, and the angle slot stays zero. The
 * axis-angle path would read that zero as `abs(0 * 2 - 1) * PI`, a half-turn, and tilt them.
 */
const COMPRESSED_NO_TANGENT_TRES = `[gd_resource type="ArrayMesh" format=4]

[resource]
_surfaces = [{
"aabb": AABB(0, 0, 0, 1, 1, 1),
"format": 34896613379,
"index_count": 3,
"index_data": PackedByteArray("AAABAAIA"),
"name": "no_tangent",
"primitive": 3,
"uv_scale": Vector4(0, 0, 0, 0),
"vertex_count": 3,
"vertex_data": PackedByteArray("AAAAgP//AAAAAACA//8AAAAAAID//wAAAID/////AIAAgACA")
}]
blend_shape_mode = 0
`;

describe('compressed attribute layout', () => {
  it('decodes compressed positions as uint16 normalised into the surface aabb', () => {
    const surface = decodeArrayMeshTres(COMPRESSED_TRES, 'res://mesh.tres').surfaces[0]!;

    expect(surface.positions).toHaveLength(4 * 3);
    expect(Array.from(surface.positions).map((p) => Number(p.toFixed(6)))).toEqual([
      0.519531, 0.180053, 1.341797, 0.416992, 0.117615, 1.361328, 0.431884, 0.184692, 1.339844, 0.518555,
      0.114807, 1.363281,
    ]);
  });

  it('decodes a compressed normal from the axis-angle TBN, angle in the position record', () => {
    // Compressed surfaces do not store the normal. The octahedral pair in the
    // normal region is a rotation axis, and the angle is the 4th uint16 of the
    // 8-byte position record, the slot a VERTEX-only surface leaves zeroed.
    const surface = decodeArrayMeshTres(COMPRESSED_TRES, 'res://mesh.tres').surfaces[0]!;

    expect(surface.normals).toHaveLength(4 * 3);
    for (let v = 0; v < 4; v++) {
      expect(surface.normals![v * 3 + 0]).toBeCloseTo(-0.00742, 5);
      expect(surface.normals![v * 3 + 1]).toBeCloseTo(0.30958, 5);
      expect(surface.normals![v * 3 + 2]).toBeCloseTo(0.95085, 5);
    }
  });

  it('decodes a compressed normal whose frame angle is below the midpoint', () => {
    // The angle's stored sign carries the binormal's handedness, not the
    // rotation's direction, so Godot takes its absolute value. Read signed, it
    // flips the normal's x and y below the midpoint, which a fixture storing the
    // midpoint exactly cannot show.
    const surface = decodeArrayMeshTres(COMPRESSED_LOW_ANGLE_TRES, 'res://q.tres').surfaces[0]!;

    for (let v = 0; v < 4; v++) {
      expect(surface.normals![v * 3 + 0]).toBeCloseTo(0.113141, 5);
      expect(surface.normals![v * 3 + 1]).toBeCloseTo(0.197363, 5);
      expect(surface.normals![v * 3 + 2]).toBeCloseTo(0.97378, 5);
    }
  });

  it('reads a negative binormal sign from a compressed frame angle below the midpoint', () => {
    const surface = decodeArrayMeshTres(COMPRESSED_LOW_ANGLE_TRES, 'res://q.tres').surfaces[0]!;

    // Godot 4.6.3: ARRAY_TANGENT = (-0.065587, 0.979419, -0.190885, -1) per vertex.
    expectTangents(surface.tangents, [-0.065587, 0.979419, -0.190885, -1]);
  });

  it('reads no tangents from a surface without TANGENT', () => {
    const surface = decodeArrayMeshTres(COMPRESSED_NO_TANGENT_TRES, 'res://n.tres').surfaces[0]!;

    expect(surface.tangents).toBeUndefined();
  });

  it('reads a compressed NORMAL-without-TANGENT pair as the normal, not an axis-angle frame', () => {
    const surface = decodeArrayMeshTres(COMPRESSED_NO_TANGENT_TRES, 'res://n.tres').surfaces[0]!;
    const n = surface.normals!;
    // Tolerance 4: a "zero" component is stored as 32768, which decodes to
    // 1.5e-5 rather than 0. That is the uint16 grid, not a decode error.
    [0, 1, 0, 1, 0, 0, 0, 0, 1].forEach((expected, i) => {
      expect(n[i]).toBeCloseTo(expected, 4);
    });
  });

  it('drops a compressed surface that declares no aabb', () => {
    // The aabb is the position scale of a compressed surface. Without it this
    // only surface is dropped, and the decode fails rather than yield an empty
    // mesh that would cache as a success.
    const noAabb = COMPRESSED_TRES.replace(
      '"aabb": AABB(0.416992, 0.114807, 1.339844, 0.102539, 0.06988499, 0.023437023),\n',
      ''
    );

    expect(() => decodeArrayMeshTres(noAabb, 'res://mesh.tres')).toThrow();
    expect(String(warnSpy.mock.calls[0]![0])).toContain('no decodable positions');
  });

  it('decodes compressed UVs as unorm16 when uv_scale is zero', () => {
    const surface = decodeArrayMeshTres(COMPRESSED_UV_TRES, 'res://mesh.tres').surfaces[0]!;

    expect(surface.uvs).toHaveLength(24 * 2);
    expect(Array.from(surface.uvs!.slice(0, 8)).map((v) => Number(v.toFixed(7)))).toEqual([
      0.0028687, 0.6605783, 0.9963531, 0.1297017, 0.9963531, 0.6605783, 0.0028687, 0.1297017,
    ]);
  });

  it('reads compressed UV1 past the vertex colour', () => {
    // The attribute record is COLOR then UV1. Compression halves UV1 to 4 bytes
    // but leaves RGBA8 at 4, so the colour offset does not move.
    const surface = decodeArrayMeshTres(COMPRESSED_COLOR_UV_TRES, 'res://mesh.tres').surfaces[0]!;

    expect(Array.from(surface.uvs!)).toEqual([0, 1, 1, 1, 1, 0, 0, 0]);
  });

  it('dequantises compressed UVs through a non-zero uv_scale', () => {
    // Godot normalises UVs that leave [-1,1] into the uint16 range and records
    // the divisor in uv_scale. A zero uv_scale means the stored value is the UV.
    // This quad's UVs run 0..4, which Godot stored against uv_scale 8.
    const surface = decodeArrayMeshTres(COMPRESSED_UVSCALE_TRES, 'res://mesh.tres').surfaces[0]!;

    expect(Array.from(surface.uvs!).map((v) => Number(v.toFixed(6)))).toEqual([
      -0.000061, 4, 4, 4, 4, -0.000061, -0.000061, -0.000061,
    ]);
  });

  it('emits no UVs when attribute_data is not the size the format implies', () => {
    // An unmodelled CUSTOM0..3 channel widens the record, so UV1 is not where
    // the format says. That costs the UVs, not the surface.
    const truncated = COMPRESSED_UV_TRES.replace(
      /"attribute_data": PackedByteArray\("[^"]*"\)/,
      '"attribute_data": PackedByteArray("vAAbqRD/NCEQ/xupvAA0IQ==")'
    );
    const surface = decodeArrayMeshTres(truncated, 'res://mesh.tres').surfaces[0]!;

    expect(surface.uvs).toBeUndefined();
    for (const p of surface.positions) expect(Number.isFinite(p)).toBe(true);
  });
});

/**
 * A compressed quad saved by Godot 4.6.3 whose tangent handedness puts the stored
 * frame angle at uint16 15684, well below the midpoint, where reading the angle
 * signed instead of absolute gives a visibly wrong normal. Expected values are
 * Godot's own `surface_get_arrays()[ARRAY_NORMAL]` for these bytes.
 */
const COMPRESSED_LOW_ANGLE_TRES = `[gd_resource type="ArrayMesh" format=4]

[resource]
_surfaces = [{
"aabb": AABB(-1, -1, 1, 2, 2, 1e-05),
"format": 34896613383,
"index_count": 6,
"index_data": PackedByteArray("AgAAAAMAAgABAAAA"),
"name": "low_angle",
"primitive": 3,
"uv_scale": Vector4(0, 0, 0, 0),
"vertex_count": 4,
"vertex_data": PackedByteArray("AAAAAAAARD3//wAAAABEPf////8AAEQ9AAD//wAARD1t7wMEbe8DBG3vAwRt7wME")
}]
blend_shape_mode = 0
`;

/**
 * scenes/demos/3d/truck_town/vehicles/meshes/truck_trailer.res, its
 * `truck_trailer` surface verbatim: a compressed surface that also carries
 * TEX_UV. format 34896613399 adds TEX_UV to the compressed set, so
 * `attribute_data` is 4 B/vertex.
 */
const COMPRESSED_UV_TRES = `[gd_resource type="ArrayMesh" format=4]

[resource]
_surfaces = [{
"aabb": AABB(-0.625, -0.00771, -2.005859, 1.240234, 1.121968, 4.199218),
"attribute_data": PackedByteArray("vAAbqRD/NCEQ/xupvAA0IfnbeP/69pvO+vZ4//nbm87eABupuf/rILn/G6neAOsgVhqu+oMDN8hWGjfIgwOu+uB4ocfWHP791hyhx+B4/v3o2A/HS3zE/Ut8D8fo2MT9"),
"format": 34896613399,
"index_count": 36,
"index_data": PackedByteArray("AAABAAIAAAADAAEABAAFAAYABAAHAAUACAAJAAoACAALAAkADAANAA4ADAAPAA0AEAARABIAEAATABEAFAAVABYAFAAXABUA"),
"name": "truck_trailer",
"primitive": 3,
"uv_scale": Vector4(0, 0, 0, 0),
"vertex_count": 24,
"vertex_data": PackedByteArray("AAAAAAAA/78AAP//////vwAAAAD///+/AAD//wAA/7///wAAAAD//wAA//8AAP//AAAAAAAA////////AAD/////AAD///+//////wAA/7///wAAAAD/v/////////+/AAAAAP///7//////////v///AAD///+/AAD//////7///wAAAABU1QAAAAD//1TV//8AAP//VNUAAAAAAABU1QAA//8AAFTV////////VNUAAP////9U1f////8AAFTV/3////9//v//f/7//3////9/////f////3////9/////fwAA/38AAP9/AAD/fwAA/3//f/9//3//f/9//3//f1RVVFVVVVRVVVVUVVRVVFVU1aoqVNWqKlTVqipU1aoq")
}]
blend_shape_mode = 0
`;

/**
 * The unit quad re-saved by Godot 4.6.3 with ARRAY_FLAG_COMPRESS_ATTRIBUTES and
 * a vertex colour: format 34896613407, an 8 B attribute record of RGBA8 + 2×uint16.
 */
const COMPRESSED_COLOR_UV_TRES = `[gd_resource type="ArrayMesh" format=4]

[resource]
_surfaces = [{
"aabb": AABB(-1, -1, 1, 2, 2, 1e-05),
"attribute_data": PackedByteArray("/wAA/wAA//8A/wD//////wAA/////wAA/////wAAAAA="),
"format": 34896613407,
"index_count": 6,
"index_data": PackedByteArray("AgAAAAMAAgABAAAA"),
"name": "compressed_color_uv",
"primitive": 3,
"uv_scale": Vector4(0, 0, 0, 0),
"vertex_count": 4,
"vertex_data": PackedByteArray("AAAAAAAAAID//wAAAAAAgP////8AAACAAAD//wAAAID/f////3////9/////f///")
}]
blend_shape_mode = 0
`;

/** The same quad with its UVs running 0..4, which forces a non-zero uv_scale. */
const COMPRESSED_UVSCALE_TRES = `[gd_resource type="ArrayMesh" format=4]

[resource]
_surfaces = [{
"aabb": AABB(-1, -1, 1, 2, 2, 1e-05),
"attribute_data": PackedByteArray("/3////////////9//3//fw=="),
"format": 34896613399,
"index_count": 6,
"index_data": PackedByteArray("AgAAAAMAAgABAAAA"),
"name": "compressed_uvscale",
"primitive": 3,
"uv_scale": Vector4(8, 8, 0, 0),
"vertex_count": 4,
"vertex_data": PackedByteArray("AAAAAAAAAID//wAAAAAAgP////8AAACAAAD//wAAAID/f////3////9/////f///")
}]
blend_shape_mode = 0
`;

/** The truncated surface alone: 4 vertices declared, 2 vertices' worth of `vertex_data`. */
const TRUNCATED_TRES = `[gd_resource type="ArrayMesh" format=4]

[resource]
_surfaces = [${truncatedSurface({ name: 'truncated' })}]
`;

/** Same shape, full length, but vertex 0's x is a float32 NaN bit pattern. */
const NON_FINITE_TRES = `[gd_resource type="ArrayMesh" format=4]

[resource]
_surfaces = [{
"aabb": AABB(-1, -1, 1, 2, 2, 0),
"format": 4097,
"index_count": 3,
"index_data": PackedByteArray("AAABAAIA"),
"name": "not_finite",
"primitive": 3,
"uv_scale": Vector4(0, 0, 0, 0),
"vertex_count": 4,
"vertex_data": PackedByteArray("AADAfwAAgL8AAIA/AACAPwAAgL8AAIA/AACAPwAAgD8AAIA/AACAvwAAgD8AAIA/")
}]
`;

/** The wall quad followed by the truncated surface, in one `_surfaces` array. */
const GOOD_THEN_BAD_TRES = WALL_TRES.replace(
  '}]\nblend_shape_mode = 0',
  `}, ${truncatedSurface({ name: 'truncated' })}]
blend_shape_mode = 0`
);

/** The mirror image: the UNREADABLE surface first, so the survivor is Godot's surface 1. */
const BAD_THEN_GOOD_TRES = WALL_TRES.replace(
  '_surfaces = [{',
  `_surfaces = [${truncatedSurface({ name: 'truncated' })}, {`
);

describe('undecodable surfaces', () => {
  it('fails a mesh whose ONLY surface has vertex_data shorter than its format requires', () => {
    // With no readable surface left there is no mesh, and the failure earns the
    // consumer its magenta placeholder and a missing-resources row. An empty mesh
    // would cache as a success and render invisibly.
    expect(() => decodeArrayMeshTres(TRUNCATED_TRES, 'res://mesh.tres')).toThrow();
  });

  it('fails a mesh whose ONLY surface decodes to non-finite positions', () => {
    // A single NaN reaches THREE.BufferGeometry and NaNs the merged bounding
    // sphere for every surface above it, which also breaks camera framing.
    expect(() => decodeArrayMeshTres(NON_FINITE_TRES, 'res://mesh.tres')).toThrow();
  });

  it('fails a mesh whose ONLY surface has index_data shorter than its index_count', () => {
    // A short index buffer drops its surface, not the whole read with a RangeError.
    const shortIndices = GOOD_THEN_BAD_TRES.replace(
      '"index_data": PackedByteArray("AgAAAAMAAgABAAAA"),',
      '"index_data": PackedByteArray("AgAA"),'
    );

    expect(() => decodeArrayMeshTres(shortIndices, 'res://mesh.tres')).toThrow();
    expect(warnSpy.mock.calls.some((c: unknown[]) => String(c[0]).includes('index_data'))).toBe(true);
  });

  it('warns with the surface name and format when it drops a surface', () => {
    expect(() => decodeArrayMeshTres(TRUNCATED_TRES, 'res://mesh.tres')).toThrow();

    expect(warnSpy).toHaveBeenCalledTimes(1);
    const message = String(warnSpy.mock.calls[0]![0]);
    expect(message).toContain('[ArrayMesh]');
    expect(message).toContain('truncated');
    expect(message).toContain('4097');
  });

  it('keeps the surfaces it can read when a sibling surface is dropped', () => {
    const mesh = decodeArrayMeshTres(GOOD_THEN_BAD_TRES, 'res://mesh.tres');

    expect(mesh.surfaces).toHaveLength(1);
    expect(mesh.surfaces[0]!.materialPath).toBe('res://stage/tile_material.tres');
    for (const p of mesh.surfaces[0]!.positions) expect(Number.isFinite(p)).toBe(true);
  });

  it('reports each surface\u2019s ORIGINAL index, which a drop above it does not shift', () => {
    // `surface_material_override/N` names the index in `_surfaces`, so a survivor
    // that moved down the compacted list has to keep saying where it came from.
    const mesh = decodeArrayMeshTres(BAD_THEN_GOOD_TRES, 'res://mesh.tres');

    expect(mesh.surfaces).toHaveLength(1);
    expect(mesh.surfaces[0]!.surfaceIndex).toBe(1);
  });

  it('numbers surfaces from zero when nothing is dropped', () => {
    const mesh = decodeArrayMeshTres(TWO_SURFACE_TRES, 'res://mesh.tres');

    expect(mesh.surfaces.map((s) => s.surfaceIndex)).toEqual([0, 1]);
  });
});

const COLOR_UV_TRES = `[gd_resource type="ArrayMesh" format=4]

[resource]
_surfaces = [{
"aabb": AABB(0, 0, 0, 1, 1, 0),
"attribute_data": PackedByteArray("/wAA/wAAgD4AAAA/AP8A/wAAQD8AAIA/"),
"format": 4121,
"index_count": 0,
"primitive": 3,
"vertex_count": 2,
"vertex_data": PackedByteArray("AAAAAAAAAAAAAAAAAACAPwAAgD8AAAAA")
}]
`;

describe('attribute_data layout', () => {
  it('reads UV1 past the vertex colour instead of decoding the colour as u', () => {
    // Godot orders the attribute record COLOR, UV1, UV2: vertex colours put 4
    // RGBA8 bytes ahead of UV1, so reading from offset 0 decodes the colour as
    // `u`. godot_ball.res has such a surface (12-byte record).
    const surface = decodeArrayMeshTres(COLOR_UV_TRES, 'res://mesh.tres').surfaces[0]!;

    expect(Array.from(surface.uvs!)).toEqual([0.25, 0.5, 0.75, 1]);
  });
});

/**
 * One quad saved uncompressed (format 34359742487) and compressed (34896613399).
 * The blobs share no bytes, and Godot's `_unpack_vertex_attributes`
 * (`servers/rendering/renderer_rd/shaders/forward_clustered/scene_forward_clustered.glsl`)
 * decodes both to the same vertex, normal and UV, so a divergence is a decode bug.
 */
const SAME_QUAD_UNCOMPRESSED_TRES = `[gd_resource type="ArrayMesh" format=4]

[resource]
_surfaces = [{
"aabb": AABB(-1, -1, 1, 2, 2, 1.001358e-05),
"attribute_data": PackedByteArray("AAAAAAAAgD8AAIA/AACAPwAAgD8AAAAAAAAAAAAAAAA="),
"format": 34359742487,
"index_count": 6,
"index_data": PackedByteArray("AgAAAAMAAgABAAAA"),
"primitive": 3,
"uv_scale": Vector4(0, 0, 0, 0),
"vertex_count": 4,
"vertex_data": PackedByteArray("AACAvwAAgL8AAIA/AACAPwAAgL8AAIA/AACAPwAAgD8AAIA/AACAvwAAgD8AAIA//3//f////7//f/9/////v/9//3////+//3//f////78=")
}]
blend_shape_mode = 0
`;

const SAME_QUAD_COMPRESSED_TRES = `[gd_resource type="ArrayMesh" format=4]

[resource]
_surfaces = [{
"aabb": AABB(-1, -1, 1, 2, 2, 1e-05),
"attribute_data": PackedByteArray("AAD//////////wAAAAAAAA=="),
"format": 34896613399,
"index_count": 6,
"index_data": PackedByteArray("AgAAAAMAAgABAAAA"),
"primitive": 3,
"uv_scale": Vector4(0, 0, 0, 0),
"vertex_count": 4,
"vertex_data": PackedByteArray("AAAAAAAAAID//wAAAAAAgP////8AAACAAAD//wAAAID/f////3////9/////f///")
}]
blend_shape_mode = 0
`;

describe('one quad in both layouts', () => {
  // Godot 4.6.3 `ArrayMesh.surface_get_arrays()` over these exact bytes.
  const VERTEX = [-1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1];
  const TEX_UV = [0, 1, 1, 1, 1, 0, 0, 0];
  const INDEX = [2, 0, 3, 2, 1, 0];

  it('decodes the uncompressed layout to Godot’s own arrays', () => {
    const surface = decodeArrayMeshTres(SAME_QUAD_UNCOMPRESSED_TRES, 'res://q.tres').surfaces[0]!;

    expect(Array.from(surface.positions)).toEqual(VERTEX);
    expect(Array.from(surface.uvs!)).toEqual(TEX_UV);
    expect(Array.from(surface.indices)).toEqual(INDEX);
    // ARRAY_NORMAL = (-0.000015, -0.000015, 1.0) per vertex: a "zero" octahedral
    // component is stored as 32767, one step off the uint16 grid's midpoint.
    for (let v = 0; v < 4; v++) {
      expect(surface.normals![v * 3 + 0]).toBeCloseTo(-0.000015, 6);
      expect(surface.normals![v * 3 + 1]).toBeCloseTo(-0.000015, 6);
      expect(surface.normals![v * 3 + 2]).toBeCloseTo(1, 6);
    }
  });

  it('decodes the compressed layout to Godot’s own arrays', () => {
    const surface = decodeArrayMeshTres(SAME_QUAD_COMPRESSED_TRES, 'res://q.tres').surfaces[0]!;

    // Quantised positions land on the uint16 grid spanning the aabb, which for
    // this aabb reproduces the corners exactly.
    expect(Array.from(surface.positions).map((p) => Number(p.toFixed(6)))).toEqual([
      -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1,
    ]);
    expect(Array.from(surface.uvs!)).toEqual(TEX_UV);
    expect(Array.from(surface.indices)).toEqual(INDEX);
    // ARRAY_NORMAL = (-0.000048, 0.0, 1.0) per vertex. The octahedral pair in the
    // normal region is the rotation axis (0, 1, 0), and read as a normal it
    // would face the quad +Y rather than +Z.
    for (let v = 0; v < 4; v++) {
      expect(surface.normals![v * 3 + 0]).toBeCloseTo(-0.000048, 6);
      expect(surface.normals![v * 3 + 1]).toBeCloseTo(0, 6);
      expect(surface.normals![v * 3 + 2]).toBeCloseTo(1, 6);
    }
  });

  it('decodes the uncompressed octahedral tangent to Godot’s ARRAY_TANGENT', () => {
    const surface = decodeArrayMeshTres(SAME_QUAD_UNCOMPRESSED_TRES, 'res://q.tres').surfaces[0]!;

    // Godot 4.6.3: ARRAY_TANGENT = (1, 0, -0.000015, 1) per vertex.
    expectTangents(surface.tangents, [1, 0, -0.000015, 1]);
  });

  it('decodes the compressed tangent as row 0 of the axis-angle frame', () => {
    const surface = decodeArrayMeshTres(SAME_QUAD_COMPRESSED_TRES, 'res://q.tres').surfaces[0]!;

    // Godot 4.6.3: ARRAY_TANGENT = (1, 0, 0.000048, 1) per vertex.
    expectTangents(surface.tangents, [1, 0, 0.000048, 1]);
  });

  it('decodes both layouts to the same surface', () => {
    // The tolerance is the quantisation gap: float32 and uint16 positions over one
    // aabb differ by up to half a grid step, and the normals in the 5th decimal.
    // A flipped sign, an unnormalised vector or a wrong stride is orders of
    // magnitude larger.
    const plain = decodeArrayMeshTres(SAME_QUAD_UNCOMPRESSED_TRES, 'res://q.tres').surfaces[0]!;
    const packed = decodeArrayMeshTres(SAME_QUAD_COMPRESSED_TRES, 'res://q.tres').surfaces[0]!;

    expect(packed.vertexCount).toBe(plain.vertexCount);
    for (let i = 0; i < plain.positions.length; i++) {
      expect(packed.positions[i]).toBeCloseTo(plain.positions[i]!, 4);
    }
    for (let i = 0; i < plain.normals!.length; i++) {
      expect(packed.normals![i]).toBeCloseTo(plain.normals![i]!, 4);
    }
    expect(Array.from(packed.uvs!)).toEqual(Array.from(plain.uvs!));
    expect(Array.from(packed.indices)).toEqual(Array.from(plain.indices));
  });
});

/**
 * The second surface of TWO_SURFACE_TRES declared as LINES (primitive 1):
 * Godot's `Mesh.PRIMITIVE_LINES`, whose index_data pairs vertices rather than
 * tripling them.
 */
const LINES_SECOND_SURFACE_TRES = TWO_SURFACE_TRES.replace(
  '"material": ExtResource("2_b"),\n"primitive": 3,',
  '"material": ExtResource("2_b"),\n"primitive": 1,'
);

/** WALL_TRES's only surface declared as POINTS (primitive 0): Godot's `Mesh.PRIMITIVE_POINTS`. */
const POINTS_ONLY_TRES = WALL_TRES.replace('"primitive": 3,', '"primitive": 0,');

/** TWO_SURFACE_TRES with its second surface declared as POINTS. */
const POINTS_SECOND_SURFACE_TRES = TWO_SURFACE_TRES.replace(
  '"material": ExtResource("2_b"),\n"primitive": 3,',
  '"material": ExtResource("2_b"),\n"primitive": 0,'
);

/** WALL_TRES's only surface declared as LINES (primitive 1) and as a LINE_STRIP (primitive 2). */
const LINES_ONLY_TRES = WALL_TRES.replace('"primitive": 3,', '"primitive": 1,');
const LINE_STRIP_ONLY_TRES = WALL_TRES.replace('"primitive": 3,', '"primitive": 2,');

/** A primitive outside Godot's `Mesh.PrimitiveType`, which reads no way. */
const UNKNOWN_ONLY_TRES = WALL_TRES.replace('"primitive": 3,', '"primitive": 9,');
const UNKNOWN_SECOND_SURFACE_TRES = TWO_SURFACE_TRES.replace(
  '"material": ExtResource("2_b"),\n"primitive": 3,',
  '"material": ExtResource("2_b"),\n"primitive": 9,'
);

describe('POINTS primitive', () => {
  it('decodes a points surface, flagged, with the indices that pick its points', () => {
    const surface = decodeArrayMeshTres(POINTS_ONLY_TRES, 'res://mesh.tres').surfaces[0]!;

    expect(surface.primitive).toBe('points');
    expect(surface.vertexCount).toBe(4);
    expect([...surface.indices]).toEqual([2, 0, 3, 2, 1, 0]);
  });

  it('flags no triangle surface as points', () => {
    expect(decodeArrayMeshTres(WALL_TRES, 'res://mesh.tres').surfaces[0]!.primitive).toBeUndefined();
  });

  it('draws a points surface saved with no indices as every vertex, in order (edge case)', () => {
    const unindexed = POINTS_ONLY_TRES.replace('"index_count": 6,\n', '').replace(
      /"index_data": PackedByteArray\("[^"]*"\),\n/,
      ''
    );
    expect([...decodeArrayMeshTres(unindexed, 'res://mesh.tres').surfaces[0]!.indices]).toEqual([0, 1, 2, 3]);
  });

  // Godot draws every surface of an ArrayMesh, whatever its primitive.
  it('keeps a points surface beside a triangle surface, in surface order', () => {
    const mesh = decodeArrayMeshTres(POINTS_SECOND_SURFACE_TRES, 'res://mesh.tres');

    expect(mesh.surfaces.map((s) => [s.surfaceIndex, s.primitive === 'points'])).toEqual([
      [0, false],
      [1, true],
    ]);
    expect(warnSpy).not.toHaveBeenCalled();
  });
});

/** WALL_TRES's only surface declared as a TRIANGLE_STRIP (primitive 4), over its indices 2, 0, 3, 2, 1, 0. */
const TRIANGLE_STRIP_ONLY_TRES = WALL_TRES.replace('"primitive": 3,', '"primitive": 4,');

describe('TRIANGLE_STRIP primitive', () => {
  // `Mesh::generate_triangle_mesh` (`mesh.cpp:352-366`): an even slot j reads (j-2, j-1, j), an odd
  // one (j-2, j, j-1), so every triangle of the strip keeps one winding.
  it('reads the strip as triangles, with the odd ones swapped as Godot does', () => {
    const surface = decodeArrayMeshTres(TRIANGLE_STRIP_ONLY_TRES, 'res://mesh.tres').surfaces[0]!;

    expect([...surface.indices]).toEqual([2, 0, 3, 0, 2, 3, 3, 2, 1, 2, 0, 1]);
    expect(surface.indexCount).toBe(12);
    expect(surface.primitive).toBeUndefined();
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('reads a strip saved with no indices over every vertex, in order', () => {
    const unindexed = TRIANGLE_STRIP_ONLY_TRES.replace('"index_count": 6,\n', '').replace(
      /"index_data": PackedByteArray\("[^"]*"\),\n/,
      ''
    );
    expect([...decodeArrayMeshTres(unindexed, 'res://mesh.tres').surfaces[0]!.indices]).toEqual([
      0, 1, 2, 1, 3, 2,
    ]);
  });

  it('reads a strip of fewer than three indices as no triangle (`mesh.cpp:300-303`)', () => {
    const short = TRIANGLE_STRIP_ONLY_TRES.replace('"index_count": 6,', '"index_count": 2,');
    expect(decodeArrayMeshTres(short, 'res://mesh.tres').surfaces[0]!.indices).toHaveLength(0);
  });
});

describe('LINES and LINE_STRIP primitives', () => {
  it('decodes a LINES surface, flagged, with the vertex pairs that pick its segments', () => {
    const surface = decodeArrayMeshTres(LINES_ONLY_TRES, 'res://mesh.tres').surfaces[0]!;

    expect(surface.primitive).toBe('lines');
    expect([...surface.indices]).toEqual([2, 0, 3, 2, 1, 0]);
  });

  it('reads a LINE_STRIP as one segment between each pair of neighbouring indices', () => {
    const surface = decodeArrayMeshTres(LINE_STRIP_ONLY_TRES, 'res://mesh.tres').surfaces[0]!;

    expect(surface.primitive).toBe('lines');
    expect([...surface.indices]).toEqual([2, 0, 0, 3, 3, 2, 2, 1, 1, 0]);
  });

  it('reads a LINE_STRIP of fewer than two indices as no segment', () => {
    const oneIndex = LINE_STRIP_ONLY_TRES.replace('"index_count": 6,', '"index_count": 1,');
    const surface = decodeArrayMeshTres(oneIndex, 'res://mesh.tres').surfaces[0]!;

    expect(surface.indices).toHaveLength(0);
  });

  it('draws no segment of a LINES surface with an odd index count, as Godot draws none (`ref:godot`: 3, 5 and 7 indices)', () => {
    const odd = LINES_ONLY_TRES.replace('"index_count": 6,', '"index_count": 5,');

    expect(decodeArrayMeshTres(odd, 'res://mesh.tres').surfaces[0]!.indices).toHaveLength(0);
  });

  it('flags no triangle surface as lines', () => {
    expect(decodeArrayMeshTres(WALL_TRES, 'res://mesh.tres').surfaces[0]!.primitive).toBeUndefined();
  });

  it('keeps a lines surface beside a triangle surface, in surface order', () => {
    const mesh = decodeArrayMeshTres(LINES_SECOND_SURFACE_TRES, 'res://mesh.tres');

    expect(mesh.surfaces.map((surface) => [surface.surfaceIndex, surface.primitive === 'lines'])).toEqual([
      [0, false],
      [1, true],
    ]);
  });
});

describe('a primitive Godot does not define', () => {
  it('skips the surface and keeps the others', () => {
    const mesh = decodeArrayMeshTres(UNKNOWN_SECOND_SURFACE_TRES, 'res://mesh.tres');

    expect(mesh.surfaces).toHaveLength(1);
    expect(mesh.surfaces[0]!.materialPath).toBe('res://a.tres');
    expect(warnSpy).toHaveBeenCalled();
  });

  it('fails loudly when every surface has one', () => {
    expect(() => decodeArrayMeshTres(UNKNOWN_ONLY_TRES, 'res://mesh.tres')).toThrow(/undefined primitive/);
  });

  it('keeps decoding a surface that omits `primitive` (Godot writes 3 for triangles)', () => {
    const noPrimitive = WALL_TRES.replace('"primitive": 3,\n', '');

    expect(decodeArrayMeshTres(noPrimitive, 'res://mesh.tres').surfaces).toHaveLength(1);
  });
});

/**
 * One quad with UV1 and UV2, saved by Godot 4.6.3 uncompressed, and compressed with a UV2 outside
 * the unit range, which sets `uv_scale`. The expected arrays are its `surface_get_arrays()`.
 */
const UV2_QUAD_PLAIN_TRES = `[gd_resource type="ArrayMesh" format=4]

[resource]
_surfaces = [{
"aabb": AABB(-1, -1, 0, 2, 2, 1e-05),
"attribute_data": PackedByteArray("AAAAAAAAgD8AAAA+AACAPgAAgD8AAIA/AAAAPwAAgD4AAIA/AAAAAAAAAD8AAEA/AAAAAAAAAAAAAAA+AABAPw=="),
"format": 34359742519,
"index_count": 6,
"index_data": PackedByteArray("AAABAAIAAAACAAMA"),
"primitive": 3,
"uv_scale": Vector4(0, 0, 0, 0),
"vertex_count": 4,
"vertex_data": PackedByteArray("AACAvwAAgL8AAAAAAACAPwAAgL8AAAAAAACAPwAAgD8AAAAAAACAvwAAgD8AAAAA/3//f/9/AID/f/9//38AgP9//3//fwCA/3//f/9/AIA=")
}]`;

const UV2_QUAD_SCALED_TRES = `[gd_resource type="ArrayMesh" format=3]

[resource]
_surfaces = [{
"aabb": AABB(-1, -1, 0, 2, 2, 1e-05),
"attribute_data": PackedByteArray(255, 127, 255, 255, 255, 63, 84, 149, 255, 255, 255, 255, 255, 255, 84, 149, 255, 255, 255, 127, 255, 255, 255, 255, 255, 127, 255, 127, 255, 63, 255, 255),
"format": 34896613431,
"index_count": 6,
"index_data": PackedByteArray(0, 0, 1, 0, 2, 0, 0, 0, 2, 0, 3, 0),
"primitive": 3,
"uv_scale": Vector4(2, 2, 4, 6),
"vertex_count": 4,
"vertex_data": PackedByteArray(0, 0, 0, 0, 0, 0, 255, 191, 255, 255, 0, 0, 0, 0, 255, 191, 255, 255, 255, 255, 0, 0, 255, 191, 0, 0, 255, 255, 0, 0, 255, 191, 255, 127, 255, 127, 255, 127, 255, 127, 255, 127, 255, 127, 255, 127, 255, 127)
}]`;

describe('UV2', () => {
  it('reads UV2 after UV1 in the attribute record', () => {
    const surface = decodeArrayMeshTres(UV2_QUAD_PLAIN_TRES, 'res://q.tres').surfaces[0]!;

    expect(Array.from(surface.uv2s!)).toEqual([0.125, 0.25, 0.5, 0.25, 0.5, 0.75, 0.125, 0.75]);
  });

  it("re-expands a compressed UV2 by uv_scale's z and w", () => {
    const surface = decodeArrayMeshTres(UV2_QUAD_SCALED_TRES, 'res://q.tres').surfaces[0]!;

    expect(Array.from(surface.uv2s!).map((v) => Number(v.toFixed(6)))).toEqual([
      -1.000046, 0.499931, 2, 0.499931, 2, 3, -1.000046, 3,
    ]);
  });

  it('re-expands UV1 too when only UV2 left the unit range, as Godot tests the whole uv_scale', () => {
    const surface = decodeArrayMeshTres(UV2_QUAD_SCALED_TRES, 'res://q.tres').surfaces[0]!;

    expect(Array.from(surface.uvs!).map((v) => Number(v.toFixed(6)))).toEqual([
      -0.000015, 1, 1, 1, 1, -0.000015, -0.000015, -0.000015,
    ]);
  });

  it('reads no UV2 for a surface without TEX_UV2 (edge case)', () => {
    const surface = decodeArrayMeshTres(SAME_QUAD_UNCOMPRESSED_TRES, 'res://q.tres').surfaces[0]!;

    expect(surface.uv2s).toBeUndefined();
  });
});

/** Godot 4.6.3's save of one strip skinned four ways, read whole through the shared loop. */
const SKIN_TRES = readFileSync(join(import.meta.dirname, 'testing', 'skinFormats.tres'), 'utf8');
const SKIN_MESH = decodeArrayMeshTres(SKIN_TRES, 'res://skinFormats.tres');

describe('a surface with skin_data', () => {
  it('decodes every surface, skinned ones carrying bones', () => {
    expect(SKIN_MESH.surfaces).toHaveLength(9);
    expect(SKIN_MESH.surfaces.slice(0, 8).every((surface) => surface.bones)).toBe(true);
  });

  it('keeps the surface whose format declares no skin unskinned', () => {
    expect(SKIN_MESH.surfaces[8]!.bones).toBeUndefined();
  });

  it('reads a four-weight surface as stored', () => {
    const bones = SKIN_MESH.surfaces[0]!.bones!;
    expect(Array.from(bones.indices.slice(0, 4))).toEqual([0, 5, 10, 4]);
    expect(bones.weights[0]).toBeCloseTo(31456 / 65535, 6);
  });

  it('trims an eight-weight surface to the four largest, renormalised', () => {
    const bones = SKIN_MESH.surfaces[4]!.bones!;
    expect(Array.from(bones.indices.slice(0, 4))).toEqual([0, 5, 10, 4]);
    expect(bones.weights[0]).toBeCloseTo(24112 / 50233, 6);
  });

  it('warns with the byte counts and leaves the surface unskinned when skin_data is short', () => {
    const halved = SKIN_TRES.replace(
      /"skin_data": PackedByteArray\("([^"]*)"\)/,
      (_match, encoded: string) => `"skin_data": PackedByteArray("${encoded.slice(0, 48)}")`
    );
    const mesh = decodeArrayMeshTres(halved, 'res://skinFormats.tres');

    expect(mesh.surfaces[0]!.bones).toBeUndefined();
    expect(mesh.surfaces[1]!.bones).toBeDefined();
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0]![0]).toContain('skin_data is 36 B, not the 96 B for 6 verts');
  });

  it('feeds the geometry path: the skinned surfaces merge into skinIndex and skinWeight', () => {
    const skinned = SKIN_MESH.surfaces.filter((surface) => surface.bones);
    const part = godotSurfaceParts(skinned)[0]!;
    expect(part.geometry.getAttribute('skinIndex')).toBeDefined();
    expect(part.geometry.getAttribute('skinWeight')).toBeDefined();
    // The strip references bone 10, so every skinned surface spans 11 bones.
    expect(surfaceBoneCounts(part.geometry)).toEqual(skinned.map(() => 11));
  });

  it('logs nothing for the intact fixture', () => {
    decodeArrayMeshTres(SKIN_TRES, 'res://skinFormats.tres');
    expect(warnSpy).not.toHaveBeenCalled();
  });
});
