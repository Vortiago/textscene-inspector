import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { identityTransform3D, type Transform3D } from '../../godot/math/transform3d';
import {
  applyOuterLayer,
  applyRelayPose,
  declaredPoses,
  declaredWrites,
  publishDeclaredPose,
  releaseStoppedChannels,
} from './declaredPose';
import { PosePlace } from './posePlace';
import { newPlace } from './posePlace.testkit';
import { bindClip, bindJointTracks } from './trackTargets';
import { nextWrite } from '../writeOrder';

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
      move(() => mixer.update(0.1), newPlace());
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

  /** An object that a playing clip holds at x 4, and that `relay(true)` moves to x 2 after it. */
  function heldObject(tracks: THREE.KeyframeTrack[]) {
    const object = new THREE.Object3D();
    publishDeclaredPose(object, (target, local) => target.position.set(local?.origin.x ?? 1, 0, 0));
    const mixer = new THREE.AnimationMixer(object);
    const clip = bindClip(new THREE.AnimationClip('hold', 1, tracks), new Map([['Node', object]]));
    const move = declaredWrites(new Map([['hold', mixer.clipAction(clip).play()]]))!;
    const at2: Transform3D = { ...identityTransform3D(), origin: { x: 2, y: 0, z: 0 } };
    const frame = () => (move(() => mixer.update(0.1), newPlace()), object.position.x);
    frame();
    return {
      object,
      frame,
      relay(isShown: boolean) {
        const pose = declaredPoses.get(object)!;
        applyRelayPose(object, pose, isShown ? at2 : undefined, isShown ? nextWrite() : 0);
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
    for (let count = 0; count < 2; count++) {
      expect(relay(true)).toBe(2);
      expect(frame()).toBe(4);
    }
    relay(true);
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

describe('declaredWrites of several mixers on one object', () => {
  /** An object, and a driver for each of `xs`. Each has drawn it at its x once, in that order. */
  function sharedObject(...xs: number[]) {
    const object = new THREE.Object3D();
    declareAt0(object);
    return { object, drivers: xs.map((x) => driverOf(object, x)) };
  }

  const declareAt0 = (object: THREE.Object3D) =>
    publishDeclaredPose(object, (target, local) => void target.position.setX(local?.origin.x ?? 0));

  // A clip with a skeleton modifier records its object also before that one declares a pose.
  const restingModifier = { write: () => {}, advanceHeld: () => {} };

  /** A driver of two clips, which has drawn `object` at `x` once. */
  function driverOf(object: THREE.Object3D, x: number) {
    const mixer = new THREE.AnimationMixer(object);
    const track = new THREE.VectorKeyframeTrack('Node.position', [0], [x, 0, 0]);
    const play = (name: string) =>
      mixer
        .clipAction(
          bindJointTracks(
            new THREE.AnimationClip(name, 1, [track]),
            new Map([['Node', object]]),
            restingModifier
          )
        )
        .play();
    const actions = new Map(['hold', 'beside'].map((name) => [name, play(name)]));
    const write = declaredWrites(actions)!;
    const place = new PosePlace();
    const redraw = (to = x) => write(() => object.position.setX(to), place);
    const draw = () => (place.renew(), redraw());
    const stop = () => (mixer.stopAllAction(), releaseStoppedChannels(actions));
    const stopOneClip = () => (actions.get('beside')!.stop(), releaseStoppedChannels(actions));
    draw();
    return { draw, redraw, stop, stopOneClip };
  }

  /** Counts how often something reads the drivers of the object from now on. */
  function readsOf(object: THREE.Object3D) {
    const { owners } = declaredPoses.get(object)!;
    const reads = (['forEach', 'keys', 'values', 'entries', Symbol.iterator] as const).map((read) =>
      vi.spyOn(owners!, read)
    );
    return () => reads.reduce((count, read) => count + read.mock.calls.length, 0);
  }

  it('reads no other driver in a frame where each one draws', () => {
    const { object, drivers } = sharedObject(1, 2, 3);
    const reads = readsOf(object);
    for (const { draw } of drivers) draw();
    expect(object.position.x).toBe(3);
    expect(reads()).toBe(0);
  });

  it('reads the others once for a held pose that is drawn again twice after the last one stopped', () => {
    const { object, drivers } = sharedObject(1, 2, 3);
    drivers[2]!.stop();
    const reads = readsOf(object);
    drivers[1]!.redraw();
    drivers[1]!.redraw();
    expect(reads()).toBe(1);
  });

  it('leaves the last driver in its place while it draws alone', () => {
    const { object, drivers } = sharedObject(1, 2);
    const takesOut = vi.spyOn(declaredPoses.get(object)!.owners!, 'delete');
    drivers[1]!.draw();
    expect(takesOut).not.toHaveBeenCalled();
  });

  it('leaves the order alone in a frame of a driver that stopped all its clips', () => {
    const { object, drivers } = sharedObject(1, 2);
    drivers[0]!.stop();
    const takesOut = vi.spyOn(declaredPoses.get(object)!.owners!, 'delete');
    drivers[0]!.draw();
    expect(takesOut).not.toHaveBeenCalled();
  });

  it('goes back to the last driver once an earlier one that drew after it stops', () => {
    const { object, drivers } = sharedObject(1, 2);
    drivers[1]!.draw();
    drivers[0]!.draw();
    drivers[0]!.stop();
    expect(object.position.x).toBe(2);
  });

  it('keeps the place of a driver that stops one of its clips', () => {
    const { object, drivers } = sharedObject(1, 2);
    drivers[1]!.stopOneClip();
    drivers[0]!.redraw();
    expect(object.position.x).toBe(2);
  });

  it('shows the driver that drew last, also where it stopped one of its clips before', () => {
    const { object, drivers } = sharedObject(1, 2, 3);
    drivers[2]!.stopOneClip();
    drivers[0]!.redraw();
    drivers[2]!.draw();
    drivers[1]!.stop();
    expect(object.position.x).toBe(3);
  });

  it('stays out of an object that declared its pose after it drew, when it stops one of its clips', () => {
    const object = new THREE.Object3D();
    const early = driverOf(object, 1);
    declareAt0(object);
    const last = driverOf(object, 2);
    early.stopOneClip();
    last.draw();
    declareAt0(object);
    expect(object.position.x).toBe(2);
  });

  it.each([
    ['plays on', false],
    ['stopped one of its clips', true],
  ])(
    'joins an object that declared its pose after it drew, at its next draw, where it %s',
    (_what, stops) => {
      const object = new THREE.Object3D();
      const early = driverOf(object, 1);
      declareAt0(object);
      driverOf(object, 2);
      if (stops) early.stopOneClip();
      early.draw();
      declareAt0(object);
      expect(object.position.x).toBe(1);
    }
  );

  it.each([
    ['over a relay from before it', false, 1],
    ['below a relay that holds it back', true, 8],
  ])('stays %s when it stops one of its clips', (_where, isHeldBack, shown) => {
    const { object, drivers } = sharedObject(1);
    const pose = declaredPoses.get(object)!;
    const relayedAt = nextWrite();
    drivers[0]!.draw();
    pose.owners!.forEach((held) => (held.isHeldBack = () => isHeldBack));
    applyRelayPose(object, pose, { ...identityTransform3D(), origin: { x: 8, y: 0, z: 0 } }, relayedAt);
    drivers[0]!.stopOneClip();
    expect(object.position.x).toBe(shown);
  });

  it('shows the last one where the earlier ones draw their held poses again', () => {
    const { object, drivers } = sharedObject(1, 2, 3);
    for (const { redraw } of drivers.slice(0, 2)) {
      redraw();
      expect(object.position.x).toBe(3);
    }
    drivers[2]!.stop();
    expect(object.position.x).toBe(2);
  });

  it('shows a held pose that is drawn again once the drivers after it have stopped', () => {
    const { object, drivers } = sharedObject(1, 2, 3);
    drivers[2]!.stop();
    drivers[0]!.redraw(7);
    expect(object.position.x).toBe(2);
    drivers[1]!.redraw(5);
    expect(object.position.x).toBe(5);
    drivers[0]!.redraw(7);
    expect(object.position.x).toBe(5);
  });
});
