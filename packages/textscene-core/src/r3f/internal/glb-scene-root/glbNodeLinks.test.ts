/**
 * Where a GLB node sits under the instancing scene, which a `visibility_parent` and a lightmap name
 * by the node path Godot gives it, below the Skeleton3D and BoneAttachment3D the importer adds.
 */

import { describe, expect, it } from 'vitest';
import '../../../nodes/node/index';
import { makeNode } from '../../../parser/testing/parserKit';
import { createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { flattenGlbObjects } from './glbHierarchy';
import { addBoneRig, buildTestGlbGraph } from './glbGraph.testkit';
import { glbNodeLinks } from './glbNodeLinks';
import type { GlbRoot } from './GlbInstanceContext';

const ROOT: GlbRoot = {
  path: 'Model',
  rawProperties: {},
  overrides: [],
  visibilityParent: null,
  hostScenePaths: [],
};

function placePaths(): Record<string, string | null> {
  const glb = buildTestGlbGraph([]);
  addBoneRig(glb);
  const links = glbNodeLinks(glb, flattenGlbObjects(glb), ROOT, undefined);
  return Object.fromEntries(links.map((link) => [link.entry.relPath, link.place.path]));
}

describe('glbNodeLinks', () => {
  it('keeps both the generated and literal Hand@1 joint paths distinct from an attached Hand', async () => {
    const data = nodesGlb([{ name: 'Hand' }, { name: 'Hand@1' }], { skins: [{ joints: [0, 1] }] });
    const glb = await createGLBMesh(data, NO_SIDECAR);
    const overrides = [{ ...makeNode('Hand', 'Node'), instanceSubPath: 'Skeleton3D' }];
    const links = glbNodeLinks(glb, flattenGlbObjects(glb), { ...ROOT, overrides }, undefined);
    expect(links.map((link) => link.place.path)).toEqual([
      'Model/Skeleton3D/Hand@1',
      'Model/Skeleton3D/Hand@1@1',
    ]);
  });

  it('places a node on a bone in the BoneAttachment3D of the bone', () => {
    expect(placePaths()['Armature/Hip/Sword']).toBe('Model/Armature/Skeleton3D/Hip/Sword');
  });

  it('places a node with no importer level above it at its plain path', () => {
    expect(placePaths()['Armature']).toBe('Model/Armature');
  });

  it('places a bone after the BoneAttachment3D with the same name', () => {
    expect(placePaths()['Armature/Hip']).toBe('Model/Armature/Skeleton3D/Hip@1');
  });
});
