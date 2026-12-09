import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Node2DGroupObject } from './node2dGroup';
import { threeMatrixFromTransform2D } from './node2dTransform';
import { transform2DFromParts } from '../godot/math/transform2d.js';

/** Godot 4.6.3's `columns[1]` of a Node2D at `rotation = 2.6`, printed by the engine. */
const GODOT_Y_AXIS_AT_2_6 = { x: Math.fround(-0.51550144), y: Math.fround(-0.8568887) };

function turnedGroup(rotation: number): Node2DGroupObject {
  const group = new Node2DGroupObject();
  group.rotation.z = 0 - rotation;
  group.updateMatrix();
  return group;
}

describe('Node2DGroupObject', () => {
  it("turns by Godot's float cosine and sine, not three's double ones", () => {
    const e = turnedGroup(2.6).matrix.elements;
    // Column-major, conjugated by F: Godot's `columns[1] = (c, d)` sits at `(-e[4], e[5])`.
    expect(0 - e[4]!).toBe(GODOT_Y_AXIS_AT_2_6.x);
    expect(e[5]).toBe(GODOT_Y_AXIS_AT_2_6.y);
  });

  it('follows a rotation written after it mounts, as an animation track writes it', () => {
    const group = turnedGroup(0);
    group.rotation.z = -2.6;
    group.updateMatrix();
    expect(group.matrix.elements[5]).toBe(GODOT_Y_AXIS_AT_2_6.y);
  });

  it('composes position, rotation, scale and skew as Godot does', () => {
    const group = new Node2DGroupObject();
    group.position.set(10, -20, 0.5);
    group.rotation.z = -0.7;
    group.scale.set(2, -3, 1);
    group.skew = 0.4;
    group.updateMatrix();
    const godot = transform2DFromParts(0.7, { x: 2, y: -3 }, 0.4, { x: 10, y: 20 });
    expect(group.matrix.elements).toEqual(threeMatrixFromTransform2D(godot, 0.5).elements);
  });

  it('moves a child world matrix when only the parent part changes', () => {
    const parent = new Node2DGroupObject();
    const child = new Node2DGroupObject();
    parent.add(new THREE.Group().add(child));
    child.getWorldPosition(new THREE.Vector3());
    parent.position.x = 15;
    expect(child.getWorldPosition(new THREE.Vector3()).x).toBe(15);
  });
});
