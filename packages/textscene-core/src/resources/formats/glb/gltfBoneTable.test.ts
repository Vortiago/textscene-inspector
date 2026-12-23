import { fileBytes } from '@textscene/dev-kit';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { gltfJsonText } from '../../../godot/import/gltf';
import { gltfImportNames } from '../../../godot/import/gltfImportNames';
import { fixturesDir } from '../../../parser/testing/parserKit';
import { readBones } from '../../../nodes/3d/skeleton3d/readBones';
import { gltfBoneTable } from './gltfBoneTable';

function importedBones() {
  const fileName = 'unit-glb-skeleton-bones';
  const bytes = fileBytes(join(fixturesDir(), 'meshes', fileName + '.glb'));
  const json = JSON.parse(gltfJsonText(bytes)!);
  const { nodes, scene } = gltfImportNames(json, {
    fileName,
    namingVersion: 2,
    importAsSkeletonBones: true,
    importsAnimations: true,
  });
  return gltfBoneTable(nodes, scene.find(({ kind }) => kind === 'skeleton')!.bones!);
}

describe('gltfBoneTable', () => {
  it('imports the local rest and pose of Sword under Hip in Godot order', () => {
    const origin = { x: 1.5, y: 0.5, z: 0 };
    expect(importedBones()).toMatchObject([
      { name: 'Armature', parent: -1 },
      { name: 'Hip', parent: 0 },
      { name: 'Sword', parent: 1, enabled: true, position: origin, rest: { origin } },
    ]);
  });

  it('accepts a new bone only at the imported count and applies its leaves in order', () => {
    const bones = readBones(
      {
        'bones/1/name': '"Renamed"',
        'bones/4/name': '"TooSoon"',
        'bones/3/position': 'Vector3(1, 2, 3)',
        'bones/3/name': '"Grip"',
        'bones/3/parent': '2',
      },
      importedBones()
    );

    expect(bones.map(({ name }) => name)).toEqual(['Armature', 'Hip', 'Sword', 'Grip']);
    expect(bones[3]).toMatchObject({ parent: 2, position: { x: 0, y: 0, z: 0 } });
  });
});
