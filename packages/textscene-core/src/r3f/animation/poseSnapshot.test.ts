import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { bindClip } from './trackTargets';
import { publishDeclaredPose, declaredWrites, releaseStoppedChannels } from './declaredPose';
import { restorePose, restoreSnapshot, snapshotPose, subtreeObjects, showSnapshot } from './poseSnapshot';
import { newPlace } from './posePlace.testkit';

function posed(): THREE.Object3D {
  const object = new THREE.Object3D();
  object.position.set(1, 2, 3);
  object.rotation.set(0.1, 0.2, 0.3, 'YXZ');
  object.scale.set(2, 2, 2);
  return object;
}

describe('snapshotPose and restoreSnapshot', () => {
  it('put back the local position, rotation and scale', () => {
    const object = posed();
    const snapshot = snapshotPose([object]);
    object.position.set(9, 9, 9);
    object.rotation.set(1, 1, 1);
    object.scale.set(5, 5, 5);
    restoreSnapshot(snapshot);
    expect([object.position.toArray(), object.scale.toArray()]).toEqual([
      [1, 2, 3],
      [2, 2, 2],
    ]);
    expect(object.quaternion.angleTo(posed().quaternion)).toBeCloseTo(0);
  });

  it('put back the Euler order, which a quaternion alone does not carry', () => {
    const object = posed();
    const snapshot = snapshotPose([object]);
    object.rotation.reorder('XYZ');
    restoreSnapshot(snapshot);
    expect(object.rotation.order).toBe('YXZ');
  });

  it('put back a turn past π exactly, which the quaternion wraps', () => {
    const object = new THREE.Object3D();
    object.rotation.z = 4;
    const snapshot = snapshotPose([object]);
    object.rotation.z = 1;
    restoreSnapshot(snapshot);
    expect(object.rotation.z).toBe(4);
  });

  it('take a rotation that React set since, in the order that the object is in', () => {
    const object = posed();
    const react = { props: { rotation: [0, 0, 0] } };
    Object.assign(object, { __r3f: react });
    const snapshot = snapshotPose([object]);
    react.props = { rotation: [0.4, 0.5, 0.6] };
    restoreSnapshot(snapshot);
    expect(object.rotation.order).toBe('YXZ');
    const written = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4, 0.5, 0.6));
    expect(object.quaternion.angleTo(written)).toBeCloseTo(0);
  });

  it('keep the pose of an object for props that hold the same values', () => {
    const object = posed();
    const react = { props: { position: [0, 0, 0], scale: [1, 1, 1] } };
    Object.assign(object, { __r3f: react });
    const snapshot = snapshotPose([object]);
    react.props = { position: [0, 0, 0], scale: [1, 1, 1] };
    restoreSnapshot(snapshot);
    expect([object.position.toArray(), object.scale.toArray()]).toEqual([
      [1, 2, 3],
      [2, 2, 2],
    ]);
  });

  it('restore nothing from an empty snapshot', () => {
    expect(() => restoreSnapshot([])).not.toThrow();
  });
});

describe('subtreeObjects', () => {
  it('lists the root and every descendant', () => {
    const root = new THREE.Object3D();
    const child = new THREE.Object3D();
    const grandchild = new THREE.Object3D();
    child.add(grandchild);
    root.add(child);
    expect(subtreeObjects(root)).toEqual([root, child, grandchild]);
  });
});

it('a single bound position axis keeps its value when the other axes return to the latest file', () => {
  const object = new THREE.Object3D();
  const targets = new Map([['Root', object]]);
  const mixer = new THREE.AnimationMixer(object);
  publishDeclaredPose(object, (target) => target.position.set(1, 2, 3));
  const drive = (name: string, track: THREE.KeyframeTrack) =>
    mixer.clipAction(bindClip(new THREE.AnimationClip(name, 1, [track]), targets));
  const all = drive('all', new THREE.VectorKeyframeTrack('Root.position', [0, 1], [7, 8, 9, 7, 8, 9]));
  const x = drive('x', new THREE.NumberKeyframeTrack('Root.position[x]', [0, 1], [21, 21]));
  const wrote = declaredWrites(
    new Map([
      ['all', all],
      ['x', x],
    ])
  )!;
  all.play();
  wrote(() => mixer.update(0), newPlace());
  publishDeclaredPose(object, (target) => target.position.set(12, 4, 3));
  expect(object.position.toArray()).toEqual([7, 8, 9]);
  all.stop();
  x.play();
  wrote(() => mixer.update(0), newPlace());
  expect(object.position.toArray()).toEqual([21, 4, 3]);
});

it('releasing one mixer preserves the other mixer’s held channels after a file replacement', () => {
  const object = posed();
  const file = (x: number) => (target: THREE.Object3D) => {
    target.position.set(x, 2, 3);
    target.quaternion.identity();
    target.scale.setScalar(1);
  };
  publishDeclaredPose(object, file(5));
  const targets = new Map([['Root', object]]);
  function start(track: THREE.KeyframeTrack) {
    const mixer = new THREE.AnimationMixer(object);
    const action = mixer.clipAction(bindClip(new THREE.AnimationClip('move', 1, [track]), targets));
    const actions = new Map([['move', action]]);
    const write = declaredWrites(actions)!;
    action.play();
    write(() => mixer.update(0), newPlace());
    return () => {
      mixer.stopAllAction();
      releaseStoppedChannels(actions);
    };
  }
  const turn = start(
    new THREE.QuaternionKeyframeTrack('Root.quaternion', [0], [0, 0, Math.SQRT1_2, Math.SQRT1_2])
  );
  const move = start(new THREE.VectorKeyframeTrack('Root.position', [0], [7, 0, 0]));
  publishDeclaredPose(object, file(12));
  expect(object.position.x).toBe(7);
  expect(object.quaternion.z).toBeCloseTo(Math.SQRT1_2);
  move();
  expect(object.position.x).toBe(12);
  expect(object.quaternion.z).toBeCloseTo(Math.SQRT1_2);
  turn();
  expect(object.position.x).toBe(12);
  expect(object.quaternion.w).toBe(1);
});

it('keeps the Euler order of a held rotation when another mixer restores an earlier snapshot', () => {
  const object = new THREE.Object3D();
  publishDeclaredPose(object, (target) => target.quaternion.identity());
  const snapshot = snapshotPose([object]);
  object.rotation.reorder('YXZ');
  const tracks = ['x', 'y'].map(
    (axis) => new THREE.NumberKeyframeTrack(`Root.rotation[${axis}]`, [0], [Math.PI / 2])
  );
  const mixer = new THREE.AnimationMixer(object);
  const clip = bindClip(new THREE.AnimationClip('turn', 1, tracks), new Map([['Root', object]]));
  const action = mixer.clipAction(clip);
  const write = declaredWrites(new Map([['turn', action]]))!;
  action.play();
  write(() => mixer.update(0), newPlace());

  restoreSnapshot(snapshot);

  expect(new THREE.Vector3(0, 0, 1).applyQuaternion(object.quaternion).y).toBeCloseTo(-1);
});

function bodyAt(x: number): THREE.Object3D {
  const body = new THREE.Object3D();
  body.position.x = x;
  return body;
}

describe('showSnapshot', () => {
  it('puts back the place, the turn and the size', () => {
    const body = bodyAt(1);
    body.rotation.set(0.1, 0.2, 0.3);
    body.scale.setScalar(2);
    const turn = body.quaternion.clone();
    const [pose] = snapshotPose([body]);
    body.position.x = 9;
    body.quaternion.identity();
    body.scale.setScalar(1);
    showSnapshot(pose!);
    expect([body.position.x, body.scale.x, body.quaternion.angleTo(turn)]).toEqual([1, 2, expect.closeTo(0)]);
  });

  it('puts back the Euler order', () => {
    const body = bodyAt(1);
    const [pose] = snapshotPose([body]);
    body.rotation.reorder('YXZ');
    showSnapshot(pose!);
    expect(body.rotation.order).toBe('XYZ');
  });

  it('shows the pose also on an object that declares another one', () => {
    const body = bodyAt(1);
    const [pose] = snapshotPose([body]);
    publishDeclaredPose(body, (target) => target.position.set(7, 0, 0));
    showSnapshot(pose!);
    expect(body.position.x).toBe(1);
  });
});

describe('restorePose', () => {
  it('puts back the pose of the snapshot', () => {
    const body = bodyAt(1);
    const [pose] = snapshotPose([body]);
    body.position.x = 9;
    restorePose(pose!);
    expect(body.position.x).toBe(1);
  });

  it('puts back one object, and leaves the others', () => {
    const [left, right] = [bodyAt(1), bodyAt(1)];
    const poses = snapshotPose([left, right]);
    for (const body of [left, right]) body.position.x = 9;
    restorePose(poses[1]!);
    expect([left.position.x, right.position.x]).toEqual([9, 1]);
  });

  it('puts the same pose back after each move', () => {
    const body = bodyAt(1);
    const [pose] = snapshotPose([body]);
    const seen = [7, 9].map((x) => {
      body.position.x = x;
      restorePose(pose!);
      return body.position.x;
    });
    expect(seen).toEqual([1, 1]);
  });
});
