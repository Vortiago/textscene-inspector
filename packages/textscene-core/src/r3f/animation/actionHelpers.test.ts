/** startAction and seekAction re-apply weight and timeScale on every play(), and clipTimeOf reads the time a loop samples. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  clipTimeOf,
  isMovingBack,
  isOnReturnPass,
  notePlayhead,
  standAt,
  startAction,
  seekAction,
  startBackwardPass,
  startForwardPass,
  switchLoopForward,
} from './actionHelpers';

function makeAction(weight = 1, timeScale = 1): THREE.AnimationAction {
  const target = new THREE.Object3D();
  target.name = 'T';
  const clip = new THREE.AnimationClip('c', 1, [
    new THREE.VectorKeyframeTrack('T.position', [0, 1], [0, 0, 0, 1, 0, 0]),
  ]);
  const mixer = new THREE.AnimationMixer(target);
  const action = mixer.clipAction(clip);
  action.setEffectiveWeight(weight);
  action.setEffectiveTimeScale(timeScale);
  return action;
}

describe('startAction', () => {
  it('starts the action as playing (not paused)', () => {
    const action = makeAction();
    startAction(action);
    expect(action.isRunning()).toBe(true);
    expect(action.paused).toBe(false);
  });

  it('applies default weight 1 and timeScale 1 when no opts given', () => {
    const action = makeAction(0.5, 0.5);
    startAction(action);
    expect(action.getEffectiveWeight()).toBe(1);
    expect(action.getEffectiveTimeScale()).toBe(1);
  });

  it('applies explicit weight and timeScale from opts', () => {
    const action = makeAction();
    startAction(action, { weight: 0.75, timeScale: 2 });
    expect(action.getEffectiveWeight()).toBe(0.75);
    expect(action.getEffectiveTimeScale()).toBe(2);
  });

  it('enables the action', () => {
    const action = makeAction();
    action.enabled = false;
    startAction(action);
    expect(action.enabled).toBe(true);
  });
});

describe('seekAction', () => {
  it('leaves the action paused at the given time', () => {
    const action = makeAction();
    seekAction(action, 0.5);
    expect(action.paused).toBe(true);
    expect(action.time).toBe(0.5);
  });

  it('re-applies weight and timeScale so a fresh play()-ed action does not over-blend', () => {
    const action = makeAction(0.25, 0.5);
    // A fresh play() would reset to weight 1; seekAction must re-apply the authored values.
    seekAction(action, 0.3, { weight: 0.25, timeScale: 0.5 });
    expect(action.getEffectiveWeight()).toBe(0.25);
    expect(action.getEffectiveTimeScale()).toBe(0.5);
  });

  it('defaults to weight 1 and timeScale 1 when no opts given', () => {
    const action = makeAction(0.3, 0.3);
    seekAction(action, 0.0);
    expect(action.getEffectiveWeight()).toBe(1);
    expect(action.getEffectiveTimeScale()).toBe(1);
  });

  it('enables the action', () => {
    const action = makeAction();
    action.enabled = false;
    seekAction(action, 0.1);
    expect(action.enabled).toBe(true);
  });
});

/** A playing action on a 1 s clip that slides `T` from x 0 to 1, with the object and the mixer that steps it. */
function playLooping(loop: THREE.AnimationActionLoopStyles) {
  const action = makeAction();
  action.setLoop(loop, Infinity);
  action.clampWhenFinished = true;
  action.play();
  const mixer = action.getMixer();
  return { action, mixer, target: mixer.getRoot() as THREE.Object3D };
}

describe('clipTimeOf', () => {
  it.each([
    ['LoopOnce', THREE.LoopOnce],
    ['LoopRepeat', THREE.LoopRepeat],
    ['LoopPingPong', THREE.LoopPingPong],
  ])('is the time %s samples the clip at, on every pass', (_name, loop) => {
    const { action, mixer, target } = playLooping(loop);
    for (let frame = 0; frame < 12; frame++) {
      mixer.update(0.3);
      // The track maps the clip time to x one to one, so x is the time THREE sampled.
      expect(clipTimeOf(action)).toBeCloseTo(target.position.x, 10);
    }
  });

  it('runs back on the return pass of a LoopPingPong, where `time` runs on forward', () => {
    const { action, mixer } = playLooping(THREE.LoopPingPong);
    mixer.update(1.2);
    expect(action.time).toBeCloseTo(0.2);
    expect(clipTimeOf(action)).toBeCloseTo(0.8);
  });

  it('is the time of an action that has not started', () => {
    const action = makeAction();
    action.setLoop(THREE.LoopPingPong, Infinity);
    action.time = 0.4;
    expect(clipTimeOf(action)).toBe(0.4);
  });
});

describe('startForwardPass', () => {
  it('plays forward from the clip time of a return pass', () => {
    const { action, mixer, target } = playLooping(THREE.LoopPingPong);
    mixer.update(1.2);
    startForwardPass(action);
    mixer.update(0.1);
    expect(target.position.x).toBeCloseTo(0.9);
  });

  it('leaves a forward pass as it stands', () => {
    const { action, mixer } = playLooping(THREE.LoopRepeat);
    mixer.update(1.2);
    startForwardPass(action);
    expect(action.time).toBeCloseTo(0.2);
    expect(action.isRunning()).toBe(true);
  });
});

describe('startAction backwards on a LoopPingPong', () => {
  it('samples its first step at the time it runs back to', () => {
    const action = makeAction();
    action.setLoop(THREE.LoopPingPong, Infinity);
    action.time = 0.8;
    startAction(action, { timeScale: -1 });
    action.getMixer().update(0.1);
    expect((action.getMixer().getRoot() as THREE.Object3D).position.x).toBeCloseTo(0.7);
  });
});

describe('seekAction on the return pass of a LoopPingPong', () => {
  it('samples the seek at the time asked for', () => {
    const { action, mixer, target } = playLooping(THREE.LoopPingPong);
    mixer.update(1.2);
    seekAction(action, 0.25);
    mixer.update(0);
    expect(target.position.x).toBeCloseTo(0.25);
  });

  it('plays forward from the time it seeks to', () => {
    const { action, mixer, target } = playLooping(THREE.LoopPingPong);
    mixer.update(1.2);
    seekAction(action, 0.25);
    action.paused = false;
    mixer.update(0.1);
    expect(target.position.x).toBeCloseTo(0.35);
  });

  it('keeps the pass on a seek to the clip time the action stands on', () => {
    const { action, mixer, target } = playLooping(THREE.LoopPingPong);
    mixer.update(1.2);
    seekAction(action, clipTimeOf(action));
    action.paused = false;
    mixer.update(0.1);
    expect(target.position.x).toBeCloseTo(0.7);
  });
});

describe('switchLoopForward', () => {
  const asLoop = (loop: THREE.AnimationActionLoopStyles) => (action: THREE.AnimationAction) =>
    void action.setLoop(loop, Infinity);

  it('plays a repeat forward from the clip time of a ping-pong return pass', () => {
    const { action, mixer, target } = playLooping(THREE.LoopPingPong);
    mixer.update(1.2);
    switchLoopForward(action, asLoop(THREE.LoopRepeat));
    mixer.update(0.1);
    expect(target.position.x).toBeCloseTo(0.9);
  });

  it('plays a ping-pong forward after an odd count of repeat passes', () => {
    const { action, mixer, target } = playLooping(THREE.LoopRepeat);
    mixer.update(1.2);
    switchLoopForward(action, asLoop(THREE.LoopPingPong));
    mixer.update(0.1);
    expect(target.position.x).toBeCloseTo(0.3);
  });

  it('leaves the time of an action that has not started', () => {
    const action = makeAction();
    action.time = 0.4;
    switchLoopForward(action, asLoop(THREE.LoopPingPong));
    expect(action.time).toBe(0.4);
  });
});

describe('isMovingBack', () => {
  it('keeps the direction of a backwards play while the action is paused', () => {
    const action = makeAction();
    startAction(action, { timeScale: -1 });
    action.paused = true;
    action.getMixer().update(0);
    expect(isMovingBack(action)).toBe(true);
  });
});

/** An action whose 1 s clip runs x through `values` at `times`. It stands on 0.5 s and plays backwards. */
function standBackward(
  loop: THREE.AnimationActionLoopStyles,
  times: number[],
  values: number[],
  interpolation: THREE.InterpolationModes = THREE.InterpolateLinear
) {
  const target = new THREE.Object3D();
  const track = new THREE.NumberKeyframeTrack('.position[x]', times, values, interpolation);
  const mixer = new THREE.AnimationMixer(target);
  const action = mixer.clipAction(new THREE.AnimationClip('c', 1, [track]));
  action.setLoop(loop, Infinity).play();
  action.timeScale = -1;
  action.time = 0.5;
  return { action, mixer, target };
}

const LINE: [number[], number[]] = [
  [0, 1],
  [0, 10],
];
const CURVE: [number[], number[], THREE.InterpolationModes] = [
  [0, 0.3, 0.6, 1],
  [0, 2, 9, 10],
  THREE.InterpolateSmooth,
];

/** The x a ping-pong of `CURVE` that started forward shows on a seek to `time`. */
function curveAt(time: number): number {
  const { action, mixer, target } = standBackward(THREE.LoopPingPong, ...CURVE);
  action.timeScale = 1;
  mixer.update(0.01);
  seekAction(action, time);
  mixer.update(0);
  return target.position.x;
}

describe('startBackwardPass', () => {
  // The `current_animation_position` of Godot 4.6.3 at `speed_scale` -1, seek 0.5 and `advance(0.1)`.
  it.each([
    [1, 0.4, false],
    [4, 0.1, false],
    [6, 0.1, true],
    [9, 0.4, true],
  ])('after %i frames of 0.1 s back from 0.5 s stands on %f s', (frames, time, isReturn) => {
    const { action, mixer, target } = standBackward(THREE.LoopPingPong, ...LINE);
    startBackwardPass(action);
    for (let frame = 0; frame < frames; frame++) mixer.update(0.1);
    expect(clipTimeOf(action)).toBeCloseTo(time);
    expect(target.position.x).toBeCloseTo(time * 10);
    expect(isOnReturnPass(action)).toBe(isReturn);
  });

  it('turns at the start on the first frame of a play from 0', () => {
    const { action, mixer, target } = standBackward(THREE.LoopPingPong, ...LINE);
    action.time = 0;
    startBackwardPass(action);
    mixer.update(0.1);
    expect(target.position.x).toBeCloseTo(1);
  });

  it.each([0.4, 0.2, 0.1])('samples a smooth track at %f s as a forward start does', (time) => {
    const { action, mixer, target } = standBackward(THREE.LoopPingPong, ...CURVE);
    startBackwardPass(action);
    mixer.update(0.5 - time);
    expect(target.position.x).toBeCloseTo(curveAt(time));
  });

  const passesOf = (action: THREE.AnimationAction) =>
    (action as unknown as { _loopCount: number })._loopCount;

  it('leaves a ping-pong that plays forward', () => {
    const { action } = standBackward(THREE.LoopPingPong, ...LINE);
    action.timeScale = 1;
    startBackwardPass(action);
    expect(passesOf(action)).toBe(-1);
  });

  it.each([
    ['LoopRepeat', THREE.LoopRepeat],
    ['LoopOnce', THREE.LoopOnce],
  ] as const)('leaves a %s, which THREE never mirrors', (_name, loop) => {
    const { action } = standBackward(loop, ...LINE);
    startBackwardPass(action);
    expect(passesOf(action)).toBe(-1);
  });

  it.each([1, 6])('leaves a pass that has run %i frames', (frames) => {
    const { action, mixer } = standBackward(THREE.LoopPingPong, ...LINE);
    startBackwardPass(action);
    for (let frame = 0; frame < frames; frame++) mixer.update(0.1);
    const passes = passesOf(action);
    startBackwardPass(action);
    expect(passesOf(action)).toBe(passes);
  });
});

describe('notePlayhead', () => {
  /** A forward ping-pong of 1 s that has run `seconds`, and where it stands. */
  function playheadAfter(seconds: number) {
    const { action, mixer } = standBackward(THREE.LoopPingPong, ...LINE);
    action.timeScale = 1;
    action.time = 0;
    mixer.update(seconds);
    const drawn = { time: -1, isOnReturnPass: false };
    notePlayhead(action, drawn);
    return { action, drawn };
  }

  it('writes the clip time of a forward pass', () => {
    expect(playheadAfter(0.3).drawn).toEqual({ time: expect.closeTo(0.3), isOnReturnPass: false });
  });

  it('writes the mirrored clip time of a return pass', () => {
    expect(playheadAfter(1.2).drawn).toEqual({ time: expect.closeTo(0.8), isOnReturnPass: true });
  });

  it('overwrites a return pass that ended', () => {
    const { action, drawn } = playheadAfter(1.2);
    action.reset();
    notePlayhead(action, drawn);
    expect(drawn).toEqual({ time: 0, isOnReturnPass: false });
  });
});

describe('standAt on the return pass of a LoopPingPong', () => {
  it('samples a smooth track as the view it takes over from did', () => {
    const { action, mixer, target } = standBackward(THREE.LoopPingPong, ...CURVE);
    action.timeScale = 1;
    standAt(action, { time: 0.2, isOnReturnPass: true });
    mixer.update(0);
    expect(target.position.x).toBeCloseTo(curveAt(0.2));
  });
});
