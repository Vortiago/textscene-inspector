import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { identityTransform3D, type Transform3D } from '../../godot/math/transform3d';
import {
  applyOuterLayer,
  applyRelayPose,
  declaredPoses,
  declaredWrites,
  publishDeclaredPose,
} from './declaredPose';
import { bindClip } from './trackTargets';

/** An object at x 1 that draws through a layer 10 along x, once a test applies it. */
function layeredObject() {
  const object = new THREE.Object3D();
  const standAt = (x: number) =>
    publishDeclaredPose(object, (target) => {
      target.position.set(x, 0, 0);
      target.updateMatrix = THREE.Object3D.prototype.updateMatrix;
    });
  standAt(1);
  const layer = {
    inner: object.updateMatrix,
    updateMatrix(this: THREE.Object3D) {
      layer.inner.call(this);
      this.matrix.elements[12] += 10;
    },
  };
  return {
    object,
    standAt,
    apply: (isOn: boolean) => applyOuterLayer(object, declaredPoses.get(object)!, isOn ? layer : undefined),
    drawnX: () => (object.updateMatrix(), object.matrix.elements[12]),
  };
}

describe('applyOuterLayer', () => {
  it('keeps the layer over a file pose that comes later', () => {
    const { standAt, apply, drawnX } = layeredObject();
    apply(true);
    expect(drawnX()).toBe(11);
    standAt(3);
    expect(drawnX()).toBe(13);
  });

  // three writes a mixed value only where it changed (PropertyMixer.js:231-242).
  it('keeps the layer out of the channels a mixer holds', () => {
    const { object, standAt, apply, drawnX } = layeredObject();
    const mixer = new THREE.AnimationMixer(object);
    const tracks = [
      new THREE.VectorKeyframeTrack('Node.position', [0, 1], [5, 0, 0, 5, 0, 0]),
      new THREE.QuaternionKeyframeTrack('Node.quaternion', [0, 1], [0, 0, 0, 1, 0, 0, 0, 1]),
    ];
    const clip = bindClip(new THREE.AnimationClip('hold', 1, tracks), new Map([['Node', object]]));
    const move = declaredWrites(new Map([['hold', mixer.clipAction(clip).play()]]))!;
    apply(true);
    for (let frame = 0; frame < 3; frame++) {
      move(() => mixer.update(0.1));
      expect(drawnX()).toBe(15);
    }
    standAt(3);
    expect(drawnX()).toBe(15);
  });

  it('gives the object its own updater back without a layer (edge case)', () => {
    const { object, apply, drawnX } = layeredObject();
    apply(true);
    apply(false);
    expect(drawnX()).toBe(1);
    expect(object.updateMatrix).toBe(THREE.Object3D.prototype.updateMatrix);
  });
});

describe('applyRelayPose', () => {
  const POSITION = new THREE.VectorKeyframeTrack('Node.position', [0, 1], [4, 0, 0, 4, 0, 0]);
  const TURN = new THREE.QuaternionKeyframeTrack('Node.quaternion', [0, 1], [0, 0, 0, 1, 0, 0, 0, 1]);

  /** An object that a playing clip holds at x 4, and a relay that shows it at x 2 while `relay(true)`. */
  function heldObject(tracks: THREE.KeyframeTrack[]) {
    const object = new THREE.Object3D();
    publishDeclaredPose(object, (target, local) => target.position.set(local?.origin.x ?? 1, 0, 0));
    const mixer = new THREE.AnimationMixer(object);
    const clip = bindClip(new THREE.AnimationClip('hold', 1, tracks), new Map([['Node', object]]));
    const move = declaredWrites(new Map([['hold', mixer.clipAction(clip).play()]]))!;
    const at2: Transform3D = { ...identityTransform3D(), origin: { x: 2, y: 0, z: 0 } };
    const frame = () => (move(() => mixer.update(0.1)), object.position.x);
    frame();
    return {
      object,
      frame,
      relay(isShown: boolean) {
        applyRelayPose(object, declaredPoses.get(object)!, isShown ? at2 : undefined, isShown);
        return object.position.x;
      },
    };
  }

  // three writes a mixed value only where it changed (PropertyMixer.js:231-242).
  it.each([
    ['its position', [POSITION]],
    ['its position and its rotation', [POSITION, TURN]],
  ])('gives back the place where a clip that keys %s holds the object', (_, tracks) => {
    const { frame, relay } = heldObject(tracks);
    expect(relay(true)).toBe(2);
    expect(frame()).toBe(2);
    expect(relay(false)).toBe(4);
    expect(frame()).toBe(4);
  });

  it('shows the place that a clip moves the object to while the relay rests', () => {
    const moving = new THREE.VectorKeyframeTrack('Node.position', [0, 1], [4, 0, 0, 14, 0, 0]);
    const { frame, relay } = heldObject([moving]);
    relay(true);
    expect(frame()).toBeCloseTo(6);
    expect(relay(false)).toBeCloseTo(6);
  });

  // Object3D.quaternion writes the Euler angles again, which folds a turn past 90 degrees over all three.
  it('leaves the Euler angles of another player alone where a clip keys only the position', () => {
    const { object, frame, relay } = heldObject([POSITION]);
    relay(true);
    object.rotation.set(2.1, 0, 0, 'YXZ');
    frame();
    expect(object.rotation.toArray()).toEqual([2.1, 0, 0, 'YXZ']);
  });

  it('gives an object that no clip moves its file pose back (edge case)', () => {
    const { relay } = heldObject([TURN]);
    expect(relay(true)).toBe(2);
    expect(relay(false)).toBe(1);
  });
});
