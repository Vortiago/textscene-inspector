import { expect, it, vi } from 'vitest';
import { liveTreeOfText } from '../../../../r3f/liveSceneTree.testkit';
import { NO_PATCHES } from '../../../../r3f/nodePatch';
import { attachmentBindings } from './attachmentBindings';

it.each(['', '\nuse_external_skeleton = true\noverride_pose = true\nbone_idx = 0'])(
  'reuses instance setters across a placement change without a valid driver (%#)',
  (settings) => {
    const scene = liveTreeOfText(`[gd_scene format=3]
[node name="Root" type="Node3D"]
[node name="Seat" type="BoneAttachment3D" parent="."]${settings}`);
    const fold = vi.spyOn(scene, 'fold');
    attachmentBindings(scene, NO_PATCHES);
    const initial = fold.mock.calls.length;
    for (let n = 0; n < 20; n++) attachmentBindings(scene, new Map());
    expect(fold.mock.calls.length - initial).toBe(0);
  }
);
