import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { Node2DGroup } from './node2dGroup';
import { CANVAS_ITEM_USER_DATA } from './snappedCanvasTransform';
import { node2dGroupProps, threeMatrixFromTransform2D, type Node2DGroupProps } from './node2dTransform';
import { transform2DFromParts } from '../godot/math/transform2d.js';

/** Godot 4.6.3's `columns[1]` of a Node2D at `rotation = 2.6`, printed by the engine. */
const GODOT_Y_AXIS_AT_2_6 = { x: Math.fround(-0.51550144), y: Math.fround(-0.8568887) };

async function mounted(props: Node2DGroupProps): Promise<THREE.Group> {
  const renderer = await ReactThreeTestRenderer.create(
    <Node2DGroup {...props} userData={CANVAS_ITEM_USER_DATA} />
  );
  const group = renderer.scene.children[0]!.instance as THREE.Group;
  group.updateMatrix();
  return group;
}

const turned = (rotation: number) =>
  node2dGroupProps({ position: { x: 0, y: 0 }, rotation, scale: { x: 1, y: 1 } });

describe('Node2DGroup', () => {
  it("turns by Godot's float cosine and sine, not three's double ones", async () => {
    const e = (await mounted(turned(2.6))).matrix.elements;
    // Column-major, conjugated by F: Godot's `columns[1] = (c, d)` sits at `(-e[4], e[5])`.
    expect(0 - e[4]!).toBe(GODOT_Y_AXIS_AT_2_6.x);
    expect(e[5]).toBe(GODOT_Y_AXIS_AT_2_6.y);
  });

  it('follows a rotation written after it mounts, as an animation track writes it', async () => {
    const group = await mounted(turned(0));
    group.rotation.z = -2.6;
    group.updateMatrix();
    expect(group.matrix.elements[5]).toBe(GODOT_Y_AXIS_AT_2_6.y);
  });

  it('composes position, rotation, scale and skew as Godot does', async () => {
    const local = { position: { x: 10, y: 20 }, rotation: 0.7, scale: { x: 2, y: -3 }, skew: 0.4 };
    const group = await mounted(node2dGroupProps(local, 0.5));
    const godot = transform2DFromParts(0.7, { x: 2, y: -3 }, 0.4, { x: 10, y: 20 });
    expect(group.matrix.elements).toEqual(threeMatrixFromTransform2D(godot, 0.5).elements);
  });

  it('keeps its skew through a clone', async () => {
    const local = { position: { x: 0, y: 0 }, rotation: 0, scale: { x: 1, y: 1 }, skew: 0.4 };
    const group = await mounted(node2dGroupProps(local));
    const copy = group.clone();
    copy.updateMatrix();
    expect(copy.matrix.elements).toEqual(group.matrix.elements);
  });

  it('moves a child world matrix when only the parent part changes', async () => {
    const parent = await mounted(turned(0));
    const child = await mounted(turned(0));
    parent.add(new THREE.Group().add(child));
    child.getWorldPosition(new THREE.Vector3());
    parent.position.x = 15;
    expect(child.getWorldPosition(new THREE.Vector3()).x).toBe(15);
  });
});
