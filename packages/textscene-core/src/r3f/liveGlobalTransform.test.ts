/** The global transform of a Node3D of the Live scene tree, where the instance borders do not break it. */

import { describe, expect, it } from 'vitest';
import { TscnParser } from '../parser/TscnParser';
import { liveTreeOf } from './liveSceneTree';
import { contextOver } from './liveSceneTree.testkit';
import { liveGlobalTransform3D, passGlobals } from './liveGlobalTransform';
import { identityTransform3D, multiplyTransform3D, sameTransform3D } from '../godot/math/transform3d';
import { posedNodesTree } from './internal/glb-scene-root/posedNodes.testkit';
import type { NodePatch } from './nodePatch';
import '../nodes/base/node3d/index';

const SCENE = `[gd_scene format=3]
[node name="Root" type="Node3D"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 0, 0)
[node name="Arm" type="Node3D" parent="."]
transform = Transform3D(0, -1, 0, 1, 0, 0, 0, 0, 1, 0, 2, 0)
[node name="Hand" type="Node3D" parent="Arm"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 3, 0, 0)
[node name="Free" type="Node3D" parent="Arm"]
top_level = true
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 7)
[node name="Plain" type="Node" parent="."]
`;

function globalAt(path: string) {
  const main = new TscnParser().parse(SCENE);
  return liveGlobalTransform3D(liveTreeOf(main.nodes, contextOver(main, {})), path);
}

describe('liveGlobalTransform3D', () => {
  it('composes the transforms of the Node3D nodes above the path', () => {
    const hand = globalAt('Root/Arm/Hand')!;

    // Root moves x by 1; Arm turns a quarter about Z and moves y by 2; Hand sits 3 along Arm's x.
    expect(hand.origin.x).toBeCloseTo(1, 5);
    expect(hand.origin.y).toBeCloseTo(5, 5);
    expect(hand.origin.z).toBeCloseTo(0, 5);
  });

  it('starts again at a top_level node', () => {
    expect(globalAt('Root/Arm/Free')!.origin).toEqual({ x: 0, y: 0, z: 7 });
  });

  it.each([
    ['Root/Model/Turned', { x: 1, y: 2, z: 3 }],
    ['Root/Model/Turned/Deep', { x: 5, y: 2, z: 3 }],
  ])('counts the import pose of a GLB node for %s', async (path, expected) => {
    const tree = await posedNodesTree(`[node name="Deep" type="Node3D" parent="Model/Turned"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 2)
`);
    const { origin } = liveGlobalTransform3D(tree, path)!;
    expect(origin.x).toBeCloseTo(expected.x, 5);
    expect(origin.y).toBeCloseTo(expected.y, 5);
    expect(origin.z).toBeCloseTo(expected.z, 5);
  });

  it('is null for a path that names no node', () => {
    expect(globalAt('Root/Missing')).toBeNull();
  });

  it('is null for a node that is not a Node3D', () => {
    expect(globalAt('Root/Plain')).toBeNull();
  });
});

describe('passGlobals', () => {
  function globals() {
    const main = new TscnParser().parse(SCENE);
    return passGlobals(liveTreeOf(main.nodes, contextOver(main, {})), new Map());
  }

  it('reads each global once and hands it out again', () => {
    const pass = globals();
    expect(pass.globalAt('Root/Arm/Hand')).toBe(pass.globalAt('Root/Arm/Hand'));
  });

  it('inverts the global, so the inverse takes it back to the origin', () => {
    const pass = globals();
    const back = multiplyTransform3D(pass.inverseGlobalAt('Root/Arm/Hand'), pass.globalAt('Root/Arm/Hand'));
    for (const value of Object.values(back.origin)) expect(value).toBeCloseTo(0, 6);
  });

  it('reads each inverse once and hands it out again', () => {
    const pass = globals();
    expect(pass.inverseGlobalAt('Root/Arm/Hand')).toBe(pass.inverseGlobalAt('Root/Arm/Hand'));
  });

  it('reads a path again after the pass moved and forgot it', () => {
    const main = new TscnParser().parse(SCENE);
    const placed = new Map<string, NodePatch>();
    const pass = passGlobals(liveTreeOf(main.nodes, contextOver(main, {})), placed);
    pass.globalAt('Root/Arm/Hand');
    placed.set('Root/Arm/Hand', { transform: identityTransform3D() });
    pass.forget('Root/Arm/Hand');
    expect(pass.globalAt('Root/Arm/Hand')).toEqual(pass.globalAt('Root/Arm'));
  });

  it('gives the identity for a path that names no node', () => {
    expect(globals().globalAt('Root/Missing')).toEqual(identityTransform3D());
  });

  it('gives the identity for a path that names no Node3D (edge case)', () => {
    expect(globals().globalAt('Root/Plain')).toEqual(identityTransform3D());
  });

  it('counts the transform of an instance whose scene is not loaded', () => {
    const main = new TscnParser().parse(`[gd_scene format=3]
[ext_resource type="PackedScene" path="res://missing.tscn" id="1"]
[node name="Root" type="Node3D"]
[node name="Unloaded" parent="." instance=ExtResource("1")]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 5)
`);
    const pass = passGlobals(liveTreeOf(main.nodes, contextOver(main, {})), new Map());
    expect(pass.globalAt('Root/Unloaded').origin).toEqual({ x: 0, y: 0, z: 5 });
  });

  it('inverts the identity for a path that names no Node3D (edge case)', () => {
    expect(sameTransform3D(globals().inverseGlobalAt('Root/Plain'), identityTransform3D())).toBe(true);
  });
});
