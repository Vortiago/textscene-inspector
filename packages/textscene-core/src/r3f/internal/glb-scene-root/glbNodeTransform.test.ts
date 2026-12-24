import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  bakedLocal,
  declareRestingPose,
  forgetSkinnedBounds,
  glbPose,
  posedAt,
  resetBoneContent,
  writeNodeTransform,
} from './glbNodeTransform';
import { applyNodeTransform, decomposeForR3F } from '../../nodeTransform';
import { declaredPoses } from '../../animation/declaredPose';
import { identityTransform3D } from '../../../godot/math/transform3d';
import { parseTransform3D } from '../../../utils/transform';
import { flattenGlbObjects } from './glbHierarchy';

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
    writeNodeTransform(target, decomposeForR3F(identityTransform3D()));
    expect(target.updateMatrix).toBe(own);
  });

  it('gives a node its own updateMatrix back after a shear', () => {
    const target = new THREE.Object3D();
    const own = () => {};
    target.updateMatrix = own;
    writeNodeTransform(target, SHEARED);
    expect(target.updateMatrix).not.toBe(own);
    writeNodeTransform(target, decomposeForR3F(identityTransform3D()));
    expect(target.updateMatrix).toBe(own);
  });
});

describe('declareRestingPose', () => {
  it('declares the place an object stands at', () => {
    const target = new THREE.Object3D();
    target.position.x = 3;
    declareRestingPose(target);
    const copy = new THREE.Object3D();
    declaredPoses.get(target)!.file(copy);
    expect(copy.position.x).toBe(3);
  });

  it('leaves a pose that an override declared', () => {
    const target = new THREE.Object3D();
    writeNodeTransform(target, SHEARED);
    const { file } = declaredPoses.get(target)!;
    declareRestingPose(target);
    expect(declaredPoses.get(target)!.file).toBe(file);
    expect(target.matrix.elements[1]).toBeCloseTo(0.6, 6);
  });

  it('keeps the updateMatrix of a skinned mesh', () => {
    const target = new THREE.Object3D();
    const own = () => {};
    target.updateMatrix = own;
    declareRestingPose(target);
    expect(target.updateMatrix).toBe(own);
  });
});

describe('forgetSkinnedBounds', () => {
  function boundedMesh(parent: THREE.Object3D) {
    const mesh = new THREE.SkinnedMesh();
    Object.assign(mesh, { boundingSphere: new THREE.Sphere(), boundingBox: new THREE.Box3() });
    parent.add(mesh);
    return mesh;
  }

  it('drops the bounds of a skinned mesh', () => {
    const root = new THREE.Group();
    const mesh = boundedMesh(root);
    forgetSkinnedBounds(flattenGlbObjects(root));
    expect([mesh.boundingSphere, mesh.boundingBox]).toEqual([null, null]);
  });

  it('drops the bounds of a mesh added below a node after the walk', () => {
    const root = new THREE.Group().add(new THREE.Group());
    const entries = flattenGlbObjects(root);
    const added = boundedMesh(root.children[0]!);
    forgetSkinnedBounds(entries);
    expect(added.boundingSphere).toBeNull();
  });

  it('gives a mesh that no bone moves no bounds of its own', () => {
    const mesh = new THREE.Mesh();
    forgetSkinnedBounds(flattenGlbObjects(new THREE.Group().add(mesh)));
    expect('boundingSphere' in mesh).toBe(false);
  });

  it('does nothing for a GLB that still loads', () => {
    expect(() => forgetSkinnedBounds([])).not.toThrow();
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

describe('posedAt', () => {
  const at = (x: number) => ({ ...identityTransform3D(), origin: { x, y: 0, z: 0 } });

  it('gives an object the parts while no relay supplies a local', () => {
    const target = new THREE.Object3D();
    posedAt(decomposeForR3F(at(3)))(target);
    expect(target.position.x).toBe(3);
  });

  it('gives an object the local of a relay in place of the parts', () => {
    const target = new THREE.Object3D();
    posedAt(decomposeForR3F(at(3)))(target, at(7));
    expect(target.position.x).toBe(7);
  });

  it('comes back to the parts after a relay lets go, with their shear', () => {
    const target = new THREE.Object3D();
    const pose = posedAt(SHEARED);
    pose(target, at(7));
    pose(target);
    expect(target.position.x).toBe(0);
    expect(target.matrix.elements[1]).toBeCloseTo(0.6, 6);
  });
});
