import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { applyOuterLayer, declaredPoses, declaredWrites, publishDeclaredPose } from './declaredPose';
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
