import { describe, expect, it } from 'vitest';
import { TscnParser } from '../parser/TscnParser';
import { resourceContentKey } from './resourceContentKey';

const box = (size: string) => ({ id: 'Box', type: 'BoxMesh', data: { size } });

describe('resourceContentKey', () => {
  it('gives two parses of the same resource one key', () => {
    expect(resourceContentKey(box('Vector3(1, 1, 1)'))).toBe(resourceContentKey(box('Vector3(1, 1, 1)')));
  });

  it('gives a changed property a new key', () => {
    expect(resourceContentKey(box('Vector3(1, 1, 1)'))).not.toBe(resourceContentKey(box('Vector3(2, 1, 1)')));
  });

  it('tells two types with the same properties apart (edge case)', () => {
    const sphere = { ...box('Vector3(1, 1, 1)'), type: 'SphereMesh' };
    expect(resourceContentKey(sphere)).not.toBe(resourceContentKey(box('Vector3(1, 1, 1)')));
  });

  it('distinguishes repeated-write sequences and reuses one key for an unchanged reparse', () => {
    const parser = new TscnParser();
    const repeated = `[gd_scene format=3]

[sub_resource type="TileSet" id="ts"]
sources/01 = SubResource("small")
sources/1 = SubResource("large")
sources/01 = SubResource("small")

[node name="Root" type="Node"]
`;
    const withoutLast = `[gd_scene format=3]

[sub_resource type="TileSet" id="ts"]
sources/01 = SubResource("small")
sources/1 = SubResource("large")

[node name="Root" type="Node"]
`;
    const first = parser.parse(repeated).internalResources[0]!;
    const reparse = parser.parse(repeated).internalResources[0]!;
    const shortened = parser.parse(withoutLast).internalResources[0]!;

    expect(resourceContentKey(first)).toBe(resourceContentKey(reparse));
    expect(resourceContentKey(first)).not.toBe(resourceContentKey(shortened));
  });
});
