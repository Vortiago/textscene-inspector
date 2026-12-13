/**
 * An instancing scene's override of a Skeleton3D or BoneAttachment3D, which three has no object for.
 * The importer's rig is Armature > Skeleton3D > [Body, Hip (a BoneAttachment3D) > Sword].
 */

import { fileBytes } from '@textscene/dev-kit';
import { join } from 'node:path';
import { fixturesDir } from '../../../parser/testing/parserKit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import * as logger from '@textscene/utils/logger';
import { cloneWithMaterials, createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { AS_BONES, NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { RIG_GLB } from '../../../resources/formats/glb/testing/rigGlb';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { skinnedRigGlb } from '../../../resources/formats/glb/testing/skinnedRigGlb';
import { godotMatrixWorld } from '../../../resources/formats/glb/skinnedMeshSpace';
import type { TscnNode } from '../../../parser/types';
import { applyRootScale } from '../../../resources/formats/glb/rootScale';
import { importedBoneTables } from '../../../resources/formats/glb/godotNodes';
import { liveTreeOf } from '../../liveSceneTree';
import { liveNodePatches, sceneAttachments } from '../../liveNodePatches';
import { contextOver, runPass, treeSnapshot } from '../../liveSceneTree.testkit';
import { TscnParser } from '../../../parser/TscnParser';
import { synthesiseGLBScene } from '../../../resources/processors/createSceneProcessor';
import { seatBoneAttachments } from '../../../nodes/3d/skeleton/boneattachment3d/boneAttachmentSeats';
import { bindMeshesToSkeletons } from '../../../nodes/3d/skeleton3d/skeletonBindings';
import { glbFrameSeats } from './glbFrameSeats';
import { visibleInTree } from '../../visibleInTree';
import { worldPosition, worldVertex } from './glbGraph.testkit';
import { flattenGlbObjects, glbSceneRootChildren } from './glbHierarchy';
import { applyGlbNodeOverrides, splitAttachedChildren, resolveGlbAttachments } from './glbNodeOverrides';

const SKELETON = 'Armature/Skeleton3D';
const ATTACHMENT = 'Armature/Skeleton3D/Hip';

const frameOverride = (path: string, extra: Partial<TscnNode>): TscnNode => {
  const at = path.lastIndexOf('/');
  return {
    rawProperties: {},
    type: '',
    name: path.slice(at + 1),
    instanceSubPath: at < 0 ? '' : path.slice(0, at),
    properties: {},
    children: [],
    overridesExistingNode: true,
    ...extra,
  };
};

const moveBy = (x: number, y: number, z: number) => ({
  transform: {
    basis_x: { x: 1, y: 0, z: 0 },
    basis_y: { x: 0, y: 1, z: 0 },
    basis_z: { x: 0, y: 0, z: 1 },
    origin: { x, y, z },
  },
});

async function loadRig() {
  const root = await createGLBMesh(RIG_GLB, NO_SIDECAR);
  const named = (name: string) => root.getObjectByName(name)!;
  return {
    root,
    entries: flattenGlbObjects(root),
    hip: named('Hip'),
    sword: named('Sword'),
    body: named('Body'),
  };
}

afterEach(() => vi.restoreAllMocks());

describe('applyGlbNodeOverrides on a Skeleton3D', () => {
  it('keeps the small rotation change that Godot applies to the 3D platformer enemy', async () => {
    // demos/3d/platformer/enemy/enemy.tscn:447–448 and its glTF body joint.
    const glb = nodesGlb(
      [
        { name: 'Armature', children: [1] },
        {
          name: 'Hip',
          rotation: [0.7071068286895752, -2.4853670765878633e-7, -1.9540824780506227e-7, 0.7071067094802856],
        },
      ],
      { skins: [{ joints: [1] }] }
    );
    const root = await createGLBMesh(glb, NO_SIDECAR);
    const hip = root.getObjectByName('Hip')!;
    const rawProperties = {
      'bones/0/rotation': 'Quaternion(0.70710677, -2.4853694e-07, -1.9540794e-07, 0.70710677)',
    };
    hip.updateMatrix();
    expect(hip.matrix.elements[5]).toBeLessThan(-1e-7);
    applyGlbNodeOverrides(root, [frameOverride(SKELETON, { rawProperties })]);
    expect(hip.matrix.elements[5]).toBeCloseTo(0, 9);
  });
  it('hides the bones’ content and the skinned mesh with visible = false', async () => {
    const { root, entries, sword, body } = await loadRig();

    applyGlbNodeOverrides(root, [frameOverride(SKELETON, { rawProperties: { visible: 'false' } })], entries);

    expect([visibleInTree(sword), visibleInTree(body)]).toEqual([false, false]);
  });

  it('leaves the node above it drawn', async () => {
    const { root, entries } = await loadRig();

    applyGlbNodeOverrides(root, [frameOverride(SKELETON, { rawProperties: { visible: 'false' } })], entries);

    expect(visibleInTree(root.getObjectByName('Armature')!)).toBe(true);
  });

  it('moves the bones with its transform', async () => {
    const { root, entries, hip } = await loadRig();

    const applied = applyGlbNodeOverrides(
      root,
      [frameOverride(SKELETON, { properties: moveBy(0, 2, 0) })],
      entries
    );
    root.updateMatrixWorld(true);

    expect(hip.getWorldPosition(new THREE.Vector3()).toArray()).toEqual([0, 2, 0]);
    expect(applied.has('Skeleton3D')).toBe(true);
  });

  it('warns only for motion_scale, once per frame', async () => {
    const { root, entries } = await loadRig();
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const rawProperties = { motion_scale: '2', show_rest_only: 'true', 'bones/0/enabled': 'false' };
    const overrides = [frameOverride(SKELETON, { rawProperties })];

    applyGlbNodeOverrides(root, overrides, entries);
    applyGlbNodeOverrides(root, overrides, entries);

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toContain('motion_scale');
    expect(warn.mock.calls[0]![0]).toContain('#1035');
    expect(warn.mock.calls[0]![0]).toContain('#1039');
  });

  it('stays quiet for a property that changes no drawing', async () => {
    const { root, entries } = await loadRig();
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);

    applyGlbNodeOverrides(
      root,
      [frameOverride(SKELETON, { rawProperties: { animate_physical_bones: 'false' } })],
      entries
    );

    expect(warn).not.toHaveBeenCalled();
  });
});

describe('applyGlbNodeOverrides on a BoneAttachment3D', () => {
  it('hides what hangs on the bone and nothing else with visible = false', async () => {
    const { root, entries, sword, body } = await loadRig();

    applyGlbNodeOverrides(
      root,
      [frameOverride(ATTACHMENT, { rawProperties: { visible: 'false' } })],
      entries
    );

    expect([visibleInTree(sword), visibleInTree(body)]).toEqual([false, true]);
  });

  it('quietly replaces the transform of a bound rider with its bone pose', async () => {
    const { root, entries, sword } = await loadRig();
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);

    applyGlbNodeOverrides(root, [frameOverride(ATTACHMENT, { properties: moveBy(0, 2, 0) })], entries);
    root.updateMatrixWorld(true);

    expect(sword.getWorldPosition(new THREE.Vector3()).toArray()).toEqual([0, 0, 0]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('accepts an unknown bone_name without a warning', async () => {
    const { root, entries } = await loadRig();
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);

    applyGlbNodeOverrides(
      root,
      [frameOverride(ATTACHMENT, { rawProperties: { bone_name: '"Hand"' } })],
      entries
    );

    expect(warn).not.toHaveBeenCalled();
  });
});

describe('applyGlbNodeOverrides on a path no node or frame has', () => {
  it('still warns that it matches nothing', async () => {
    const { root, entries } = await loadRig();
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);

    applyGlbNodeOverrides(
      root,
      [frameOverride('Armature/Skeleton3D/Ghost', { rawProperties: { visible: 'false' } })],
      entries
    );

    expect(warn.mock.calls[0]![0]).toContain('matches nothing');
  });

  it('stays quiet about a Skeleton3D, which is a node of the imported scene', async () => {
    const { root, entries } = await loadRig();
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);

    applyGlbNodeOverrides(root, [frameOverride(SKELETON, { rawProperties: { visible: 'true' } })], entries);

    expect(warn).not.toHaveBeenCalled();
  });
});

async function loadSkeleton(asBones = false) {
  const file = asBones ? 'unit-glb-skeleton-bones.glb' : 'unit-glb-skeleton.glb';
  const bytes = fileBytes(join(fixturesDir(), 'meshes', file));
  return createGLBMesh(bytes, asBones ? AS_BONES : NO_SIDECAR);
}

describe('attachments on imported skeletons', () => {
  async function rig() {
    const bytes = fileBytes(join(fixturesDir(), 'meshes', 'unit-glb-rig.glb'));
    return cloneWithMaterials(await createGLBMesh(bytes, AS_BONES));
  }
  const torso = (rawProperties: Record<string, string>) =>
    frameOverride('Skeleton3D/Torso', { rawProperties });
  it.each([
    [{ bone_idx: '2' }, [-1.5, 0.5, 0]],
    [{ bone_name: '"Arm"' }, [-1.5, 0.5, 0]],
    [{ bone_idx: '99' }, [-1.5, 0, 0]],
    [{ bone_name: '"zz"' }, [-1.5, 0, 0]],
    [{ bone_name: '"Arm"', bone_idx: '0' }, [0, 0, 0]],
    [{ bone_idx: '0', bone_name: '"Arm"' }, [-1.5, 0.5, 0]],
  ] as const)('applies %o in file order and restores the import seat', async (raw, expected) => {
    const root = await rig();
    applyGlbNodeOverrides(root, [torso(raw)]);
    expect(worldPosition(root, 'Torso')).toEqual(expected);
    applyGlbNodeOverrides(root, []);
    expect(worldPosition(root, 'Torso')).toEqual([-1.5, 0, 0]);
  });

  it('leaves an unbound rider at import while an invalid index rebinds by name', async () => {
    const root = await rig();
    const pose = frameOverride('Skeleton3D', { rawProperties: { 'bones/1/position': 'Vector3(3,4,5)' } });
    applyGlbNodeOverrides(root, [pose, torso({ bone_name: '"zz"' })]);
    expect(worldPosition(root, 'Torso')).toEqual([-1.5, 0, 0]);
    applyGlbNodeOverrides(root, [pose, torso({ bone_idx: '99' })]);
    expect(worldPosition(root, 'Torso')).toEqual([3, 4, 5]);
  });

  const transform = 'Transform3D(1,0,0,0,1,0,0,0,1,1,1,0)';
  it('writes the attachment transform to Torso and carries Arm', async () => {
    const root = await rig();
    applyGlbNodeOverrides(root, [torso({ override_pose: 'true', transform })]);
    expect(worldPosition(root, 'Torso')).toEqual([1, 1, 0]);
    expect(worldPosition(root, 'Arm')).toEqual([1, 2, 0]);
  });

  it('moves skinned vertices with the bone the attachment drives', async () => {
    const root = cloneWithMaterials(await loadSkeleton(true));
    const body = root.getObjectByName('Body') as THREE.SkinnedMesh;
    root.updateMatrixWorld(true);
    const before = worldVertex(body, 0);
    applyGlbNodeOverrides(root, [
      frameOverride('Skeleton3D/Sword', {
        rawProperties: {
          bone_idx: '1',
          override_pose: 'true',
          transform,
        },
      }),
    ]);
    root.updateMatrixWorld(true);
    expect(worldVertex(body, 0).sub(before).toArray()).toEqual([1, 1, 0]);
    expect(worldPosition(root, 'Sword')).toEqual([1, 1, 0]);
  });

  async function scene(text: string, source?: THREE.Object3D) {
    const glb = source ?? (await loadSkeleton(true));
    const file = 'res://model.glb';
    const main = new TscnParser().parse(`[gd_scene format=3]
[ext_resource type="PackedScene" path="${file}" id="1"]
[node name="Root" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("1")]
${text}`);
    const tree = liveTreeOf(
      main.nodes,
      contextOver(main, { [file]: synthesiseGLBScene(file) }, { [file]: glb })
    );
    return { tree, glb };
  }

  it.each(['Model/Skeleton3D', 'Model/Missing'])(
    'keeps a native subtree under %s at its display path',
    async (parent) => {
      const { tree } = await scene(`[node name="Holder" type="Node3D" parent="${parent}"]
[node name="Rig" type="Skeleton3D" parent="${parent}/Holder"]
bones/0/name = "Pivot"
bones/0/position = Vector3(2,3,4)
[node name="Flag" type="BoneAttachment3D" parent="${parent}/Holder/Rig"]
bone_idx = 0`);
      const display = 'Root/Model/Holder/Rig/Flag';
      expect(tree.at(display)).toBeTruthy();
      expect(runPass(seatBoneAttachments, tree).get(display)?.localUnder(null).origin).toEqual({
        x: 2,
        y: 3,
        z: 4,
      });
    }
  );

  it('maps a nested GLB and its rider through both imported skeletons', async () => {
    const { tree } = await scene(`[node name="Inner" parent="Model/Skeleton3D" instance=ExtResource("1")]
[node name="Sword" parent="Model/Skeleton3D/Inner/Skeleton3D"]
bone_idx = 1
[node name="Flag" type="BoneAttachment3D" parent="Model/Skeleton3D/Inner/Skeleton3D"]
bone_idx = 2`);
    const display = 'Root/Model/Inner';
    expect(tree.at(display + '/Flag')).toBeTruthy();
    expect(runPass(seatBoneAttachments, tree).get(display + '/Flag')?.bone).toBe(2);
    expect(runPass(glbFrameSeats, tree).get(display)?.seats.get('Skeleton3D/Sword')?.bone).toBe(1);
  });

  it('shares the driven pose with a native skin below an imported frame', async () => {
    const { tree } = await scene(`[node name="Rig" type="Skeleton3D" parent="Model/Skeleton3D"]
bones/0/name = "Pivot"
[node name="Drive" type="BoneAttachment3D" parent="Model/Skeleton3D/Rig"]
bone_idx = 0
override_pose = true
transform = ${transform}
[node name="Mesh" type="MeshInstance3D" parent="Model/Skeleton3D/Rig"]
skeleton = NodePath("..")`);
    const skin = runPass(bindMeshesToSkeletons, tree).get('Root/Model/Rig/Mesh');
    expect(skin?.matrices[0]?.origin).toEqual({ x: 1, y: 1, z: 0 });
  });

  it('projects a baked nested skeleton into the same units as its bone table', async () => {
    const source = await loadSkeleton();
    applyRootScale(source, { scale: 2, bake: true });
    const { tree } = await scene(
      `[node name="Skeleton3D" parent="Model/Armature"]
bones/0/position = Vector3(1,0,0)
[node name="Flag" type="BoneAttachment3D" parent="Model/Armature/Skeleton3D"]
bone_idx = 0`,
      source
    );
    expect(runPass(seatBoneAttachments, tree).get('Root/Model/Armature/Flag')?.global).toEqual(
      moveBy(1, 0, 0).transform
    );
  });

  it.each([false, true])(
    'relays promoted content after rebinding, with a content override %s',
    async (edited) => {
      const { tree } = await scene(`[node name="Target" type="Node3D" parent="."]
transform = Transform3D(1,0,0,0,1,0,0,0,1,9,0,0)
[node name="Sword" parent="Model/Skeleton3D"]
bone_idx = 1
${edited ? '[node name="Sword" parent="Model/Skeleton3D/Sword"]\ntransform = ' + transform : ''}
[node name="Relay" type="RemoteTransform3D" parent="Model/Skeleton3D/Sword/Sword"]
remote_path = NodePath("../../../../../Target")`);
      expect(runPass(liveNodePatches, tree).get('Root/Target')?.transform).toEqual(
        moveBy(edited ? 1 : 0, edited ? 1 : 0, 0).transform
      );
    }
  );

  it.each(['original', 'rebound', 'driver'])(
    'renders the final transform relayed to the %s attachment',
    async (kind) => {
      const { tree, glb } =
        await scene(`${kind === 'original' ? '' : '[node name="Sword" parent="Model/Skeleton3D"]\nbone_idx = 1'}
${kind === 'driver' ? 'override_pose = true' : ''}
[node name="Relay" type="RemoteTransform3D" parent="."]
transform = Transform3D(1,0,0,0,1,0,0,0,1,9,0,0)
remote_path = NodePath("../Model/Skeleton3D/Sword")`);
      const root = cloneWithMaterials(glb);
      const key = 'Root/Model/Skeleton3D/Sword';
      const local =
        runPass(seatBoneAttachments, tree).get(key)?.localUnder(null) ??
        runPass(liveNodePatches, tree).get(key)?.transform;
      expect(local).toEqual(moveBy(9, 0, 0).transform);
      applyGlbNodeOverrides(root, [], undefined, undefined, runPass(glbFrameSeats, tree).get('Root/Model'));
      expect.soft(worldPosition(root, 'Hip')).toEqual([kind === 'driver' ? 9 : 0, 0, 0]);
      expect(worldPosition(root, 'Sword')).toEqual([9, 0, 0]);
      applyGlbNodeOverrides(root, []);
      expect(worldPosition(root, 'Sword')).toEqual([1.5, 0.5, 0]);
    }
  );

  it('resolves external paths that visit the imported AnimationPlayer', async () => {
    vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementationOnce((_, onLoad) => {
      const texture = new THREE.Texture<HTMLImageElement>();
      onLoad?.(texture);
      return texture;
    });
    const source = await createGLBMesh(
      fileBytes(join(fixturesDir(), 'meshes', 'unit-glb-normal-map-no-tangents.glb')),
      AS_BONES
    );
    const { tree } = await scene(
      `[node name="Rig" type="Skeleton3D" parent="."]
bones/0/name = "Pivot"
bones/0/position = Vector3(6,0,0)
[node name="Flag" type="BoneAttachment3D" parent="."]
bone_idx = 0
use_external_skeleton = true
external_skeleton = NodePath("../Model/AnimationPlayer/../../Rig")`,
      source
    );
    expect(tree.at('Root/Model/AnimationPlayer')).toBeTruthy();
    expect(runPass(seatBoneAttachments, tree).get('Root/Flag')?.localUnder(null)).toEqual(
      moveBy(6, 0, 0).transform
    );
  });

  it('publishes a relay target at the display path below a skeleton', async () => {
    const { tree } = await scene(`[node name="Target" type="Node3D" parent="Model/Skeleton3D"]
[node name="Relay" type="RemoteTransform3D" parent="Model/Skeleton3D"]
transform = ${transform}
remote_path = NodePath("../Target")`);
    expect(runPass(liveNodePatches, tree).get('Root/Model/Target')?.transform).toEqual(
      moveBy(1, 1, 0).transform
    );
  });

  it('resolves an external bone by name against a previously instanced GLB', async () => {
    const { tree, glb } = await scene(`[node name="A" parent="." instance=ExtResource("1")]
[node name="B" parent="." instance=ExtResource("1")]
[node name="Sword" parent="B/Skeleton3D"]
external_skeleton = NodePath("../../../A/Skeleton3D")
use_external_skeleton = true
bone_name = "Hip"`);
    const binding = sceneAttachments(tree, treeSnapshot(tree)).bindings.get('Root/B/Skeleton3D/Sword');
    expect(binding?.bone).toBe(1);
    const root = cloneWithMaterials(glb);
    applyGlbNodeOverrides(root, [], undefined, undefined, runPass(glbFrameSeats, tree).get('Root/B'));
    expect(worldPosition(root, 'Sword')).toEqual([0, 0, 0]);
  });

  it('seats a scene attachment on the imported bone at its display path', async () => {
    const { tree } = await scene(`[node name="Flag" type="BoneAttachment3D" parent="Model/Skeleton3D"]
bone_idx = 2`);
    expect(runPass(seatBoneAttachments, tree).get('Root/Model/Flag')?.localUnder(null).origin).toEqual({
      x: 1.5,
      y: 0.5,
      z: 0,
    });
  });

  it('keeps the global read by an earlier rider on the joint, skin and later riders', async () => {
    const { tree, glb } = await scene(`[node name="Sword" parent="Model/Skeleton3D"]
bone_idx = 1
[node name="Skeleton3D" parent="Model"]
bones/1/position = Vector3(3, 4, 5)
[node name="Flag" type="BoneAttachment3D" parent="Model/Skeleton3D"]
bone_idx = 1`);
    const root = cloneWithMaterials(glb);
    const body = root.getObjectByName('Body') as THREE.SkinnedMesh;
    root.updateMatrixWorld(true);
    const before = worldVertex(body, 0);
    applyGlbNodeOverrides(root, [], undefined, undefined, runPass(glbFrameSeats, tree).get('Root/Model'));
    root.updateMatrixWorld(true);
    expect(runPass(seatBoneAttachments, tree).get('Root/Model/Flag')?.localUnder(null).origin).toEqual({
      x: 0,
      y: 0,
      z: 0,
    });
    expect.soft(worldPosition(root, 'Hip')).toEqual([0, 0, 0]);
    expect.soft(worldPosition(root, 'Sword')).toEqual([0, 0, 0]);
    expect(worldVertex(body, 0).sub(before).toArray()).toEqual([0, 0, 0]);
  });

  it('keeps the edited local when a rider reads the bone after the edit', async () => {
    const { tree, glb } = await scene(`[node name="Skeleton3D" parent="Model"]
bones/1/position = Vector3(3, 4, 5)
[node name="Sword" parent="Model/Skeleton3D"]
bone_idx = 1`);
    const root = cloneWithMaterials(glb);
    applyGlbNodeOverrides(root, [], undefined, undefined, runPass(glbFrameSeats, tree).get('Root/Model'));
    expect(worldPosition(root, 'Sword')).toEqual([3, 4, 5]);
  });

  it('rejects a missing intermediate node even when climbing back to a valid frame', async () => {
    const { tree } = await scene(`[node name="Flag" type="BoneAttachment3D" parent="."]
bone_idx = 2
use_external_skeleton = true
external_skeleton = NodePath("../Model/Skeleton3D/Sword/Missing/../..")`);
    expect(runPass(seatBoneAttachments, tree).has('Root/Flag')).toBe(false);
  });

  it('walks an unedited imported mesh on the path to an external skeleton', async () => {
    const { tree } = await scene(`[node name="Flag" type="BoneAttachment3D" parent="."]
bone_idx = 2
use_external_skeleton = true
external_skeleton = NodePath("../Model/Skeleton3D/Sword/Sword/../..")`);
    expect(runPass(seatBoneAttachments, tree).get('Root/Flag')?.localUnder(null).origin).toEqual({
      x: 1.5,
      y: 0.5,
      z: 0,
    });
  });

  it('poses the imported skin and a second scene attachment from a scene driver', async () => {
    const { tree, glb } = await scene(`[node name="Drive" type="BoneAttachment3D" parent="Model/Skeleton3D"]
bone_idx = 1
override_pose = true
transform = ${transform}
[node name="Flag" type="BoneAttachment3D" parent="Model/Skeleton3D"]
bone_name = "Sword"`);
    const root = cloneWithMaterials(glb);
    const body = root.getObjectByName('Body') as THREE.SkinnedMesh;
    root.updateMatrixWorld(true);
    const before = worldVertex(body, 0);
    applyGlbNodeOverrides(root, [], undefined, undefined, runPass(glbFrameSeats, tree).get('Root/Model'));
    root.updateMatrixWorld(true);
    expect(worldVertex(body, 0).sub(before).toArray()).toEqual([1, 1, 0]);
    expect(runPass(seatBoneAttachments, tree).get('Root/Model/Flag')?.localUnder(null).origin).toEqual({
      x: 2.5,
      y: 1.5,
      z: 0,
    });
  });

  it('reaches a native external skeleton from an imported attachment', async () => {
    const { tree, glb } = await scene(`[node name="Rig" type="Skeleton3D" parent="."]
bones/0/name = "Pivot"
bones/0/position = Vector3(2,3,4)
[node name="Sword" parent="Model/Skeleton3D"]
external_skeleton = NodePath("../../../Rig")
use_external_skeleton = true
bone_idx = 0`);
    const root = cloneWithMaterials(glb);
    const seats = runPass(glbFrameSeats, tree).get('Root/Model');
    expect(seats).toBeDefined();
    applyGlbNodeOverrides(root, [], undefined, undefined, seats);
    expect(worldPosition(root, 'Sword')).toEqual([2, 3, 4]);
  });
});

describe('an imported skeleton pose', () => {
  const turn = 'Quaternion(0, 0, 0.5, 0.866025)';
  const rest = 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 2, 0)';
  const move = frameOverride(SKELETON, { rawProperties: { 'bones/0/position': 'Vector3(0.5, 1, 0)' } });

  it('keeps the skeleton when line segments replace the root of a single-root GLB', async () => {
    const glb = nodesGlb([{ name: 'Outline', mesh: 0, children: [1] }, { name: 'Hip' }], {
      extensionsUsed: ['GODOT_single_root'],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 3 }] }],
      skins: [{ joints: [1] }],
    });
    const root = cloneWithMaterials(await createGLBMesh(glb, NO_SIDECAR));
    expect(root).toBeInstanceOf(THREE.LineSegments);
    applyGlbNodeOverrides(root, [frameOverride('Skeleton3D', { rawProperties: move.rawProperties })]);
    expect(worldPosition(root, 'Hip')).toEqual([0.5, 1, 0]);
  });
  it('places Hip at the overridden position', async () => {
    const root = await loadSkeleton();
    applyGlbNodeOverrides(root, [move]);
    expect(worldPosition(root, 'Hip')).toEqual([0.5, 1, 0]);
  });

  it.each<Record<string, string>>([{ show_rest_only: 'true' }, { 'bones/0/enabled': 'false' }])(
    'uses the import rest for %j',
    async (flags) => {
      const root = await loadSkeleton();
      const rawProperties = { 'bones/0/rotation': turn, ...flags };
      applyGlbNodeOverrides(root, [frameOverride(SKELETON, { rawProperties })]);
      expect(worldPosition(root, 'Sword')).toEqual([1.5, 0.5, 0]);
    }
  );

  it.each([
    ['false', 0],
    ['true', 2],
  ] as const)('uses an edited rest with show_rest_only = %s', async (show, height) => {
    const root = await loadSkeleton();
    const rawProperties = { 'bones/0/rest': rest, show_rest_only: show };
    applyGlbNodeOverrides(root, [frameOverride(SKELETON, { rawProperties })]);
    expect(worldPosition(root, 'Hip')).toEqual([0, height, 0]);
  });

  it('rotates Sword with Hip when the skeleton is a direct child of the GLB root', async () => {
    const root = await loadSkeleton(true);
    const rawProperties = { 'bones/1/rotation': turn };
    applyGlbNodeOverrides(root, [frameOverride('Skeleton3D', { rawProperties })]);
    expect(worldPosition(root, 'Sword')).toEqual([expect.closeTo(0.317), expect.closeTo(1.549), 0]);
  });

  it('restores an import after the scene removes its bone overrides', async () => {
    const root = await loadSkeleton();
    applyGlbNodeOverrides(root, [move]);
    applyGlbNodeOverrides(root, []);
    expect(worldPosition(root, 'Hip')).toEqual([0, 0, 0]);
  });

  it('can reparent Hip under a bone the scene adds', async () => {
    const root = await loadSkeleton();
    const rawProperties = {
      'bones/1/name': '"Lift"',
      'bones/1/position': 'Vector3(0, 2, 0)',
      'bones/0/parent': '1',
    };
    applyGlbNodeOverrides(root, [frameOverride(SKELETON, { rawProperties })]);
    expect(worldPosition(root, 'Hip')).toEqual([0, 2, 0]);
  });

  it('keeps writes from an earlier heading on the same skeleton', async () => {
    const root = await loadSkeleton();
    const rawProperties = { 'bones/0/scale': 'Vector3(2, 1, 1)' };
    applyGlbNodeOverrides(root, [move, frameOverride(SKELETON, { rawProperties })]);
    expect(worldPosition(root, 'Sword')).toEqual([3.5, 1.5, 0]);
  });

  it.each(['first', 'last'])('poses a mesh that also has its own transform, written %s', async (order) => {
    const root = await loadSkeleton(true);
    const rawProperties = { 'bones/2/position': 'Vector3(0.5, 0.5, 0)' };
    const pose = frameOverride('Skeleton3D', { rawProperties });
    const mesh = frameOverride('Skeleton3D/Sword/Sword', { properties: moveBy(0, 2, 0) });
    applyGlbNodeOverrides(root, order === 'first' ? [mesh, pose] : [pose, mesh]);
    expect(worldPosition(root, 'Sword')).toEqual([0.5, 2.5, 0]);
  });

  it('poses the skinned mesh and its rider in only the addressed clone', async () => {
    const source = await loadSkeleton();
    const first = cloneWithMaterials(source);
    const second = cloneWithMaterials(source);
    applyGlbNodeOverrides(first, [move]);
    const body = first.getObjectByName('Body') as THREE.SkinnedMesh;
    expect(body.skeleton.bones[0]!.position.toArray()).toEqual([0.5, 1, 0]);
    expect(worldPosition(first, 'Sword')).toEqual([2, 1.5, 0]);
    expect(worldPosition(second, 'Sword')).toEqual([1.5, 0.5, 0]);
    expect(worldPosition(source, 'Sword')).toEqual([1.5, 0.5, 0]);
  });
});

describe('changing an imported pose', () => {
  const pose = (rawProperties: Record<string, string>) => frameOverride('Skeleton3D', { rawProperties });
  const mesh = frameOverride('Skeleton3D/Sword/Sword', { properties: moveBy(0, 2, 0) });

  it('keeps a node on a root skeleton beside its bones in the display tree', async () => {
    const root = await loadSkeleton(true);
    const child = {
      name: 'X',
      type: 'Node3D',
      instanceSubPath: 'Skeleton3D',
      properties: {},
      rawProperties: {},
      children: [],
    };
    const { attached, rest } = splitAttachedChildren(root, [child]);
    expect(glbSceneRootChildren(root, attached, rest).map(({ name }) => name)).toEqual(['Armature', 'X']);
    const placed = resolveGlbAttachments(flattenGlbObjects(root), [child]);
    expect(placed.attached[0]!.host).toBe(root.getObjectByName('Armature')!.parent);
  });

  it('keeps baked positions in the table and reads bone edits in scene units', async () => {
    const source = await loadSkeleton(true);
    applyRootScale(source, { scale: 2, bake: true });
    const root = cloneWithMaterials(source);
    applyGlbNodeOverrides(root, [pose({ show_rest_only: 'true' })]);
    expect(worldPosition(root, 'Sword')).toEqual([3, 1, 0]);
    expect(importedBoneTables(root)!.get('Skeleton3D')![2]!.position.x).toBe(3);
    applyGlbNodeOverrides(root, [
      pose({ 'bones/1/rest': 'Transform3D(1,0,0,0,1,0,0,0,1,0,2,0)', show_rest_only: 'true' }),
    ]);
    expect(worldPosition(root, 'Sword')).toEqual([3, 3, 0]);
    applyGlbNodeOverrides(root, [
      pose({ 'bones/2/position': 'Vector3(1,2,3)', 'bones/0/scale': 'Vector3(2,1,1)' }),
    ]);
    expect(worldPosition(root, 'Sword')).toEqual([2, 2, 3]);
    applyGlbNodeOverrides(root, []);
    expect(worldPosition(root, 'Sword')).toEqual([3, 1, 0]);
  });

  it('restores the ordinary parent after a top_level attachment stops ignoring the model', async () => {
    const root = await loadSkeleton(true);
    root.position.x = 3;
    const sword = root.getObjectByName('Sword')!;
    applyGlbNodeOverrides(root, []);
    const original = sword.parent;
    applyGlbNodeOverrides(root, [
      frameOverride('Skeleton3D/Sword', { rawProperties: { top_level: 'true' } }),
    ]);
    root.updateMatrixWorld(true);
    expect.soft(sword.matrixWorld.elements.slice(12, 15)).toEqual([1.5, 0.5, 0]);
    applyGlbNodeOverrides(root, []);
    expect(sword.parent).toBe(original);
    expect(worldPosition(root, 'Sword')).toEqual([4.5, 0.5, 0]);
  });

  it('detaches Sword from a collapsed Hip and restores the parent on reset', async () => {
    const root = await loadSkeleton(true);
    const sword = root.getObjectByName('Sword')!;
    applyGlbNodeOverrides(root, []);
    const hip = sword.parent!.parent;
    applyGlbNodeOverrides(root, [pose({ 'bones/1/scale': 'Vector3(0, 1, 1)', 'bones/2/parent': '-1' })]);
    expect(worldPosition(root, 'Sword')).toEqual([1.5, 0.5, 0]);
    applyGlbNodeOverrides(root, []);
    expect(sword.parent!.parent).toBe(hip);
  });

  it('discards a previous mesh edit when a bone edit replaces it', async () => {
    const root = cloneWithMaterials(await loadSkeleton(true));
    applyGlbNodeOverrides(root, [mesh]);
    applyGlbNodeOverrides(root, [pose({ 'bones/2/position': 'Vector3(0.5, 0.5, 0)' })]);
    applyGlbNodeOverrides(root, []);
    expect(worldPosition(root, 'Sword')).toEqual([1.5, 0.5, 0]);
  });

  it('moves the skinned vertices with Armature and keeps the mesh in skeleton space', async () => {
    const root = cloneWithMaterials(await loadSkeleton(true));
    const body = root.getObjectByName('Body') as THREE.SkinnedMesh;
    root.updateMatrixWorld(true);
    const before = worldVertex(body, 0);
    applyGlbNodeOverrides(root, [pose({ 'bones/0/position': 'Vector3(1, 2, 0)' })]);
    root.updateMatrixWorld(true);
    const after = worldVertex(body, 0);
    expect(after.sub(before).toArray()).toEqual([1, 2, 0]);
    expect(godotMatrixWorld(body, new THREE.Matrix4()).elements.slice(12, 15)).toEqual([0, 0, 0]);
  });

  it.each([
    ['0', 0],
    ['-1', -0.5],
  ] as const)(
    'keeps the skinned vertex finite when Armature collapses and Hip has parent %s',
    async (parent, x) => {
      const root = cloneWithMaterials(await loadSkeleton(true));
      const body = root.getObjectByName('Body') as THREE.SkinnedMesh;
      applyGlbNodeOverrides(root, []);
      const imported = body.parent;
      applyGlbNodeOverrides(root, [pose({ 'bones/0/scale': 'Vector3(0, 1, 1)', 'bones/1/parent': parent })]);
      root.updateMatrixWorld(true);
      const vertex = worldVertex(body, 0);
      expect(vertex.toArray()).toEqual([x, -1, 0.5]);
      applyGlbNodeOverrides(root, []);
      expect(body.parent).toBe(imported);
    }
  );

  it('keeps the shear of a rotated mesh on a scaled joint', async () => {
    const root = cloneWithMaterials(await loadSkeleton(true));
    const transform = {
      ...moveBy(0, 0, 0).transform,
      basis_x: { x: 0.8, y: -0.6, z: 0 },
      basis_y: { x: 0.6, y: 0.8, z: 0 },
    };
    const rotated = frameOverride('Skeleton3D/Sword/Sword', { properties: { transform } });
    applyGlbNodeOverrides(root, [pose({ 'bones/2/scale': 'Vector3(2, 1, 1)' }), rotated]);
    root.updateMatrixWorld(true);
    const matrix = root.getObjectByName('Sword')!.matrixWorld;
    expect(matrix.elements.slice(0, 2)).toEqual([expect.closeTo(1.6), expect.closeTo(0.6)]);
  });

  it.each(['root', 'child'] as const)(
    'keeps the placeholder when the skinned %s contains its own skeleton',
    async (carrier) => {
      const glb = skinnedRigGlb([0, 0, 0], { carrier });
      const source = await createGLBMesh(glb, NO_SIDECAR);
      const root = cloneWithMaterials(source);
      const body = root.getObjectByName('Body') as THREE.SkinnedMesh;
      applyGlbNodeOverrides(root, []);
      expect(root.getObjectByName('Body')?.uuid).toBe(body.uuid);
      expect(body.parent).not.toBeNull();
      root.updateMatrixWorld(true);
      expect(worldVertex(body, 1).toArray()).toEqual([2, 0, 0]);
      const hip = frameOverride(carrier === 'root' ? 'Skeleton3D' : 'Armature/Body/Skeleton3D', {
        rawProperties: { 'bones/0/position': 'Vector3(0,2,0)' },
      });
      applyGlbNodeOverrides(root, [hip]);
      root.updateMatrixWorld(true);
      expect(worldVertex(body, 1).toArray()).toEqual([2, 2, 0]);
      applyGlbNodeOverrides(root, []);
      expect(worldPosition(root, 'Hip')).toEqual([1, 0, 0]);
    }
  );

  it('leaves the children of an ordinary skinned mesh visible at the original transform', async () => {
    const source = await createGLBMesh(skinnedRigGlb([2, 3, 0], { bodyChild: true }), NO_SIDECAR);
    const root = cloneWithMaterials(source);
    applyGlbNodeOverrides(root, [frameOverride(SKELETON, { rawProperties: { visible: 'false' } })]);
    expect(visibleInTree(root.getObjectByName('Body')!)).toBe(false);
    expect(visibleInTree(root.getObjectByName('Cap')!)).toBe(true);
    expect(worldPosition(root, 'Cap')).toEqual([2, 3, 0]);
    const node = {
      name: 'Badge',
      type: 'Node3D',
      instanceSubPath: 'Armature/Body',
      properties: {},
      rawProperties: {},
      children: [],
    };
    const { attached } = resolveGlbAttachments(flattenGlbObjects(root), [node]);
    expect(attached[0]!.host).toBe(root.getObjectByName('Cap')!.parent);
    expect(visibleInTree(attached[0]!.host)).toBe(true);
  });

  it('moves the child joint of a skinned mesh without moving the mesh', async () => {
    const glb = skinnedRigGlb([0, 0, 0], { bodyChild: true });
    const root = cloneWithMaterials(await createGLBMesh(glb, AS_BONES));
    const body = root.getObjectByName('Body')!;
    const update = body.updateMatrix;
    applyGlbNodeOverrides(root, [pose({ 'bones/2/position': 'Vector3(5, 0, 0)' })]);
    expect(worldPosition(root, 'Cap')).toEqual([5, 0, 0]);
    expect(worldPosition(root, 'Body')).toEqual([0, 0, 0]);
    applyGlbNodeOverrides(root, []);
    expect(body.updateMatrix).toBe(update);
  });

  const rotation = new THREE.Quaternion()
    .setFromEuler(new THREE.Euler(0.82, Math.PI / 2 - 0.0004, 1.3))
    .toArray();
  it('restores the imported quaternion even near gimbal lock', async () => {
    const root = cloneWithMaterials(await loadSkeleton());
    root.getObjectByName('Hip')!.quaternion.fromArray(rotation);
    const original = worldPosition(root, 'Sword');
    applyGlbNodeOverrides(root, [
      frameOverride(SKELETON, { rawProperties: { 'bones/0/position': 'Vector3(0,2,0)' } }),
    ]);
    applyGlbNodeOverrides(root, []);
    expect(worldPosition(root, 'Sword')).toEqual(original);
  });

  it('keeps a pose quaternion near gimbal lock', async () => {
    const root = await loadSkeleton();
    const rawProperties = { 'bones/0/rotation': 'Quaternion(' + rotation.join(', ') + ')' };
    applyGlbNodeOverrides(root, [frameOverride(SKELETON, { rawProperties })]);
    expect(root.getObjectByName('Hip')!.matrix.elements[4]).toBeCloseTo(-0.0003854334, 7);
  });
});
