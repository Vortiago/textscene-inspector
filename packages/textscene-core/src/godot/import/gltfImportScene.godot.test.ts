/**
 * The scene Godot 4.6.3's glTF importer builds, against `gltfImportScene.godot.json`: the nodes
 * `godot --headless --import` lists for each model, over naming versions 0, 1 and 2 and both
 * `nodes/import_as_skeleton_bones` values. Regenerate it with `testing/gltfScenePaths/measure.mjs`.
 */

import { describe, expect, it } from 'vitest';
import { identityTransform3D, sameTransform3D } from '../math/transform3d';
import { validateNodeName } from '../string/nodeName';
import { transform3DText } from '../variant/transform3DVariant';
import type { GltfJsonObject } from './gltf';
import { gltfImportNames, type GltfImportNames } from './gltfImportNames';
import type { GltfSceneNode } from './gltfImportScene';
import measured from './gltfImportScene.godot.json';

type MeasuredNode = [path: string, type: string, bone?: string | string[] | null, values?: object];

interface MeasuredModel {
  name: string;
  gltf: GltfJsonObject;
  imports: { file: string; namingVersion: number; importAsSkeletonBones: boolean; nodes: MeasuredNode[] }[];
}

/** A node as Godot lists it. A bone name may hold a `.`, which a node name may not. */
function godotRow([path, type, bone = null, values = {}]: MeasuredNode): unknown[] {
  return [path, type, typeof bone === 'string' ? validateNodeName(bone) : bone, values];
}

function bonesOf(names: GltfImportNames, { kind, gltfNode, bones }: GltfSceneNode): unknown {
  if (kind === 'skeleton') return bones!.map((bone) => names.nodes[bone]!.bone!.name);
  return kind === 'boneAttachment' ? names.nodes[gltfNode]!.name : null;
}

function valuesOf({ transform, properties }: GltfSceneNode): Record<string, string> {
  if (!transform || sameTransform3D(transform, identityTransform3D())) return properties;
  return { ...properties, transform: transform3DText(transform) };
}

describe.each(measured.models as unknown as MeasuredModel[])('the scene built from $name', (model) => {
  it.each(model.imports)(
    'matches Godot for $file',
    ({ file, namingVersion, importAsSkeletonBones, nodes }) => {
      const names = gltfImportNames(model.gltf, {
        namingVersion,
        importAsSkeletonBones,
        importsAnimations: true,
        fileName: file,
      });
      const built = names.scene.map((node) => [
        node.path,
        node.className,
        bonesOf(names, node),
        valuesOf(node),
      ]);

      expect(built).toEqual(nodes.map(godotRow));
    }
  );
});
