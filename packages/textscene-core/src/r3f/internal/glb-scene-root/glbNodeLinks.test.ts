/**
 * Where a GLB node sits under the instancing scene, which a `visibility_parent` and a lightmap name
 * by the node path Godot gives it, below the Skeleton3D and BoneAttachment3D the importer adds.
 */

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import '../../../nodes/node/index';
import { makeNode } from '../../../parser/testing/parserKit';
import { isMeshInstance, stampMeshInstanceLayers } from '../../../resources/formats/glb/meshInstances';
import { createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { flattenGlbObjects } from './glbHierarchy';
import { addBoneRig, buildTestGlbGraph } from './glbGraph.testkit';
import { glbGeometryProperties, glbNodeLinks, type GlbRoot } from './glbNodeLinks';

const ROOT: GlbRoot = {
  path: 'Model',
  rawProperties: {},
  overrides: [],
  visibilityParent: null,
};

function placePaths(): Record<string, string | null> {
  const glb = buildTestGlbGraph([]);
  addBoneRig(glb);
  const links = glbNodeLinks(flattenGlbObjects(glb), ROOT, undefined);
  return Object.fromEntries(links.map((link) => [link.entry.relPath, link.place.path]));
}

describe('glbNodeLinks', () => {
  it('keeps both the generated and literal Hand@1 joint paths distinct from an attached Hand', async () => {
    const data = nodesGlb([{ name: 'Hand' }, { name: 'Hand@1' }], { skins: [{ joints: [0, 1] }] });
    const glb = await createGLBMesh(data, NO_SIDECAR);
    const overrides = [{ ...makeNode('Hand', 'Node'), instanceSubPath: 'Skeleton3D' }];
    const links = glbNodeLinks(flattenGlbObjects(glb), { ...ROOT, overrides }, undefined);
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

describe('glbNodeLinks of a node with a mesh and a camera', () => {
  it('gives the properties of the override to the mesh', async () => {
    const glb = nodesGlb([{ name: 'Viewer', mesh: 0, camera: 0 }], {
      cameras: [{ type: 'perspective', perspective: { yfov: 1, znear: 0.1 } }],
    });
    const entries = flattenGlbObjects(await createGLBMesh(glb, NO_SIDECAR));
    const overrides = [makeNode('Viewer', '', { rawProperties: { transparency: '0.5' } })];
    const mesh = glbNodeLinks(entries, { ...ROOT, overrides }, undefined).find(({ entry }) =>
      isMeshInstance(entry.object)
    );
    expect(mesh?.properties.transparency).toBe(0.5);
  });
});

describe('glbGeometryProperties', () => {
  it('takes the layers the mesh draws on, which the shadow and decal masks test too', () => {
    const mesh = new THREE.Mesh();
    stampMeshInstanceLayers(mesh, 2);
    expect(glbGeometryProperties(mesh, { layers: '4' }).layers).toBe(2);
  });

  it('takes layer 1 for a mesh that nothing gives any (edge case)', () => {
    expect(glbGeometryProperties(new THREE.Mesh(), {}).layers).toBe(1);
  });

  it('takes the other properties of the node data', () => {
    expect(glbGeometryProperties(new THREE.Mesh(), { transparency: '0.5' }).transparency).toBe(0.5);
  });

  it('reaches the link of a node with no override', () => {
    const glb = new THREE.Group().add(new THREE.Mesh());
    stampMeshInstanceLayers(glb.children[0]!, 2);
    const [link] = glbNodeLinks(flattenGlbObjects(glb), ROOT, undefined);
    expect(link!.properties.layers).toBe(2);
  });
});
