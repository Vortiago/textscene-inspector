import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  bakedLocal,
  glbPose,
  ownTransformOf,
  placeGlbNode,
  resetBoneContent,
  writeNodeTransform,
} from './glbNodeTransform';
import { applyNodeTransform, decomposeForR3F } from '../../nodeTransform';
import { MovedTargets } from '../../animation/clipPlayback/movedTargets';
import { declaredPoses } from '../../animation/declaredPose';
import { identityTransform3D } from '../../../godot/math/transform3d';
import { parseTransform3D } from '../../../utils/transform';

const SHEARED = decomposeForR3F(parseTransform3D('Transform3D(1, 0, 0, 0.6, 1, 0, 0, 0, 1, 0, 0, 0)'));

describe('writeNodeTransform', () => {
  it('keeps the shear of a sheared override on a plain node', () => {
    const target = new THREE.Object3D();
    writeNodeTransform(target, SHEARED);
    expect(target.matrix.elements[1]).toBeCloseTo(0.6, 6);
  });

  it('leaves an updateMatrix the node already owns in place', () => {
    const target = new THREE.Object3D();
    const own = () => {};
    target.updateMatrix = own;
    writeNodeTransform(target, SHEARED);
    expect(target.updateMatrix).toBe(own);
  });
});

describe('placeGlbNode', () => {
  const placeAt = (target: THREE.Object3D, x: number) =>
    placeGlbNode(target, () => void (target.position.x = x));

  it('places a node that no clip holds, and its matrix with it', () => {
    const target = new THREE.Object3D();
    placeAt(target, 4);
    expect([target.position.x, target.matrix.elements[12]]).toEqual([4, 4]);
  });

  it('leaves a node that a clip holds where the transform is not new, and its matrix with it', () => {
    const target = new THREE.Object3D();
    new MovedTargets([target], () => {});
    placeAt(target, 4);
    target.position.x = 9;
    placeAt(target, 4);
    expect([target.position.x, target.matrix.elements[12]]).toEqual([9, 9]);
  });

  it('gives a clip that holds the node the new transform to restore', () => {
    const target = new THREE.Object3D();
    const targets = new MovedTargets([target], () => {});
    placeAt(target, 4);
    target.position.x = 9;
    targets.restore();
    expect(target.position.x).toBe(4);
  });
});

describe('ownTransformOf', () => {
  const placedAt = (x: number) => decomposeForR3F({ ...identityTransform3D(), origin: { x, y: 0, z: 0 } });

  it('keeps the transform of the file while a clip moves the node', () => {
    const target = new THREE.Object3D();
    target.position.x = 3;
    ownTransformOf(target);
    target.position.x = 9;
    expect(ownTransformOf(target).position.x).toBe(3);
  });

  it('takes the transform of each override', () => {
    const target = new THREE.Object3D();
    ownTransformOf(target);
    for (const x of [5, 6]) writeNodeTransform(target, placedAt(x));
    target.position.x = 9;
    expect(ownTransformOf(target).position.x).toBe(6);
  });

  it('takes an override from before the first read', () => {
    const target = new THREE.Object3D();
    writeNodeTransform(target, placedAt(5));
    target.position.x = 9;
    expect(ownTransformOf(target).position.x).toBe(5);
  });
});

describe('resetBoneContent', () => {
  it('clears an authored shear', () => {
    const target = new THREE.Object3D();
    writeNodeTransform(target, SHEARED);
    resetBoneContent(target);
    expect(target.matrix.elements).toEqual(new THREE.Matrix4().elements);
  });
  it('preserves a matrix updater the object already owns', () => {
    const target = new THREE.Object3D();
    const update = () => {};
    target.updateMatrix = update;
    resetBoneContent(target);
    expect(target.updateMatrix).toBe(update);
  });
  it('leaves a currently animated object at its held pose', () => {
    const target = new THREE.Object3D();
    resetBoneContent(target);
    target.position.x = 1;
    resetBoneContent(target);
    expect(target.position.x).toBe(1);
  });
});

describe('glbPose', () => {
  const file = glbPose((target) => target.position.set(1, 2, 3));
  it('applies the file when no relay supplies a local', () => {
    const target = new THREE.Object3D();
    file(target);
    expect(target.position.toArray()).toEqual([1, 2, 3]);
  });
  it('keeps a singular relay basis', () => {
    const target = new THREE.Object3D();
    file(target, parseTransform3D('Transform3D(0,0,0,0,2,0,0,0,3,4,5,6)'));
    expect(target.matrix.elements).toEqual([0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 3, 0, 4, 5, 6, 1]);
  });
  it('discards a previous target’s shear when the relay reuses a scratch object', () => {
    const content = new THREE.Object3D();
    resetBoneContent(content);
    const scratch = new THREE.Object3D();
    applyNodeTransform(scratch, SHEARED);
    declaredPoses.get(content)!.file(scratch, identityTransform3D(), true);
    expect(scratch.matrix.equals(new THREE.Matrix4())).toBe(true);
  });

  it('releases a shear when the mixer keys the basis', () => {
    const target = new THREE.Object3D();
    const local = parseTransform3D('Transform3D(1,0,0,0.6,1,0,0,0,1,4,5,6)');
    file(target, local, true);
    expect(target.position.toArray()).toEqual([4, 5, 6]);
    expect(target.updateMatrix).toBe(THREE.Object3D.prototype.updateMatrix);
  });
});

describe('bakedLocal', () => {
  const local = { ...identityTransform3D(), origin: { x: 6, y: 0, z: 0 } };
  it('keeps a top-level offset in scene units and scales its basis', () => {
    const result = bakedLocal(local, true, 2);
    expect(result.basis_x.x).toBe(2);
    expect(result.origin).toEqual(local.origin);
  });
  it('round trips nested offsets without changing the basis', () => {
    const result = bakedLocal(local, false, 2);
    expect(result.origin.x).toBe(3);
    expect(bakedLocal(result, false, 0.5)).toEqual(local);
  });
  it('reuses the local for a unit bake', () => expect(bakedLocal(local, false, 1)).toBe(local));
});
