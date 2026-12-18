import { describe, expect, it } from 'vitest';
import { heading } from '../../../parser/testing/parserKit';
import { parseGridMap } from './parser';
import { LINEAR_SCAN_CEILING_MS, msToRead, unclosedCalls } from '../../../godot/testing/unclosedCalls';

describe('parseGridMap', () => {
  it('parses name, parent, and transform (happy path)', () => {
    const result = parseGridMap(heading('GridMap', { name: 'MyGridMap', parent: '.' }), {
      transform: 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 2, 3, 4)',
    });
    expect(result.name).toBe('MyGridMap');
    expect(result.parent).toBe('.');
    expect(result.transform?.origin).toEqual({ x: 2, y: 3, z: 4 });
  });

  it('falls back to identity transform on a malformed transform (error path)', () => {
    const result = parseGridMap(heading('GridMap', { name: 'Bad' }), {
      transform: 'Transform3D(not, valid)',
    });
    expect(result.transform?.basis_x).toEqual({ x: 1, y: 0, z: 0 });
    expect(result.transform?.origin).toEqual({ x: 0, y: 0, z: 0 });
  });

  it('handles missing optional attributes (edge case)', () => {
    const result = parseGridMap({ type: 'node', attributes: {} }, {});
    expect(result.name).toBe('');
    expect(result.parent).toBeUndefined();
    expect(result.transform).toBeUndefined();
  });

  it('parses mesh_library, cell_size, and the cells stream from the data dict', () => {
    const result = parseGridMap(heading('GridMap', { name: 'G' }), {
      mesh_library: 'ExtResource("1_lib")',
      cell_size: 'Vector3(1, 1, 1)',
      data: '{\n"cells": PackedInt32Array(3, 0, 1048584, 12, 0, 1441800)\n}',
    });
    expect(result.meshLibrary).toBe('ExtResource("1_lib")');
    expect(result.cellSize).toEqual({ x: 1, y: 1, z: 1 });
    expect(result.cells).toBe('3, 0, 1048584, 12, 0, 1441800');
  });

  it('defaults cell_size to (2, 2, 2) and cells to empty when unset', () => {
    const result = parseGridMap(heading('GridMap', { name: 'G' }), {});
    expect(result.cellSize).toEqual({ x: 2, y: 2, z: 2 });
    expect(result.cells).toBe('');
    expect(result.meshLibrary).toBeUndefined();
  });

  it('defaults cell_scale to 1, as grid_map.h:174 does', () => {
    expect(parseGridMap(heading('GridMap', { name: 'G' }), {}).cellScale).toBe(1);
  });

  it.each([
    ['unset', undefined, 8],
    ['written', '4', 4],
    ['0, which the setter refuses (grid_map.cpp:314)', '0', 8],
    ['malformed', 'big', 8],
  ])('reads cell_octant_size %s', (_case, raw, expected) => {
    const properties: Record<string, string> = raw === undefined ? {} : { cell_octant_size: raw };
    expect(parseGridMap(heading('GridMap', { name: 'G' }), properties).octantSize).toBe(expected);
  });

  it('reads cell_scale', () => {
    expect(parseGridMap(heading('GridMap', { name: 'G' }), { cell_scale: '0.25' }).cellScale).toBe(0.25);
  });

  it('falls back to a cell_scale of 1 on a malformed value (error path)', () => {
    expect(parseGridMap(heading('GridMap', { name: 'G' }), { cell_scale: 'big' }).cellScale).toBe(1);
  });

  it('defaults every cell_center axis to TRUE — Godot only writes them when off', () => {
    const result = parseGridMap(heading('GridMap', { name: 'G' }), {});
    expect(result.cellCenter).toEqual({ x: true, y: true, z: true });
  });

  it('returns the SAME cellCenter instance across parses when nothing overrides it', () => {
    // The renderer's instance-matrix memo keys on these values, and the pane
    // re-parses on every debounced keystroke. A fresh object per parse would
    // rebuild every cell matrix and the InstancedMesh GPU buffer.
    const a = parseGridMap(heading('GridMap', { name: 'G' }), {});
    const b = parseGridMap(heading('GridMap', { name: 'G' }), {});
    expect(a.cellCenter).toBe(b.cellCenter);
  });

  it('reads cell_center_x/y/z independently when present', () => {
    const result = parseGridMap(heading('GridMap', { name: 'G' }), {
      cell_center_x: 'false',
      cell_center_z: 'false',
    });
    // y is absent, so it keeps Godot's default.
    expect(result.cellCenter).toEqual({ x: false, y: true, z: false });
  });

  it('reads a crafted data value of unclosed cells calls in linear time (edge case)', () => {
    const data = unclosedCalls('"cells":PackedInt32Array(');
    const read = (value: string) => parseGridMap(heading('GridMap', { name: 'G' }), { data: value });
    expect(read(data).cells).toBe('');
    expect(msToRead(read, data)).toBeLessThan(LINEAR_SCAN_CEILING_MS);
  });

  it('reads each baked mesh the GridMap draws in place of its cells', () => {
    const result = parseGridMap(heading('GridMap', { name: 'Grid' }), {
      baked_meshes: '[SubResource("ArrayMesh_a"), SubResource("ArrayMesh_b")]',
    });
    expect(result.bakedMeshes).toEqual(['SubResource("ArrayMesh_a")', 'SubResource("ArrayMesh_b")']);
  });

  it('drops a null baked mesh, which the setter skips so every later index moves up (edge case)', () => {
    const result = parseGridMap(heading('GridMap', { name: 'Grid' }), {
      baked_meshes: '[null, SubResource("ArrayMesh_b")]',
    });
    expect(result.bakedMeshes).toEqual(['SubResource("ArrayMesh_b")']);
  });

  it('drops a nil baked mesh, which the variant parser reads as null (variant_parser.cpp:699)', () => {
    const result = parseGridMap(heading('GridMap', { name: 'Grid' }), {
      baked_meshes: '[nil, SubResource("ArrayMesh_b")]',
    });
    expect(result.bakedMeshes).toEqual(['SubResource("ArrayMesh_b")']);
  });

  it('reads no baked mesh from the blank slot a trailing comma leaves (edge case)', () => {
    const result = parseGridMap(heading('GridMap', { name: 'Grid' }), {
      baked_meshes: '[SubResource("ArrayMesh_a"), ]',
    });
    expect(result.bakedMeshes).toEqual(['SubResource("ArrayMesh_a")']);
  });

  it('reads no baked mesh from a value that is not an array (error case)', () => {
    const result = parseGridMap(heading('GridMap', { name: 'Grid' }), { baked_meshes: 'SubResource("x")' });
    expect(result.bakedMeshes).toEqual([]);
  });
});
