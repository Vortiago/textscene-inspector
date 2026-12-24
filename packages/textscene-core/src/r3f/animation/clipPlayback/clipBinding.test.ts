import { describe, expect, it } from 'vitest';
import {
  AnimationClip,
  AnimationMixer,
  InterpolateSmooth,
  LoopOnce,
  LoopPingPong,
  Mesh,
  NumberKeyframeTrack,
  Object3D,
} from 'three';
import { ANIM_MIN_LENGTH, AnimationLoopMode } from '../../../godot/scene/animation';
import { setClipLoopMode } from '../clipLoopMode';
import { contributesToPose } from '../contributesToPose';
import { declaredTracks } from '../declaredPose';
import { ClipBinding, standOn } from './clipBinding';
import { ClipPlayback } from './clipPlayback';
import { alone, AUTHORED_X, slidingBody } from './clipPlayback.testkit';

const { NONE, LINEAR, PINGPONG } = AnimationLoopMode;

const standing = (time: number, loopMode: number = LINEAR) => ({
  time,
  loopMode,
  speed: 1,
  isTurned: false,
  isMovingBack: false,
});

function boundBody(announce: (posed: ReadonlySet<string>) => void = () => {}) {
  const { body, rigOf } = slidingBody(LINEAR);
  const binding = new ClipBinding(rigOf(['slide', 'back']), announce);
  const poseAt = (time: number) =>
    binding.write(() => {
      standOn(binding.get('slide')!, standing(time));
      binding.sample();
    });
  return { body, binding, poseAt };
}

describe('ClipBinding', () => {
  it('samples a clip where its playhead stands', () => {
    const { body, poseAt } = boundBody();
    poseAt(0.3);
    expect(body.position.x).toBeCloseTo(3);
    poseAt(1);
    expect(body.position.x).toBeCloseTo(10);
  });

  it('knows no clip that its rig did not bind', () => {
    expect(boundBody().binding.get('jump')).toBeUndefined();
  });

  it('restores the authored pose through a write, and goes on from the next sample', () => {
    const announced: ReadonlySet<string>[] = [];
    const { body, binding, poseAt } = boundBody((posed) => announced.push(posed));
    poseAt(0.3);
    binding.restore();
    expect(body.position.x).toBe(AUTHORED_X);
    expect(announced).toEqual([new Set([body.uuid]), new Set([body.uuid])]);
    poseAt(0.4);
    expect(body.position.x).toBeCloseTo(4);
  });

  it('takes a stopped clip out of the pose', () => {
    const { binding, poseAt } = boundBody();
    poseAt(0.3);
    expect(contributesToPose(binding.get('slide')!.action)).toBe(true);
    binding.stopClip('slide');
    expect(contributesToPose(binding.get('slide')!.action)).toBe(false);
  });

  it('writes the pose, then the modifiers, then the blend shape cutoff, then the announcement', () => {
    const mesh = new Mesh();
    mesh.morphTargetInfluences = [0];
    const clip = new AnimationClip('raise', 1, [
      new NumberKeyframeTrack(`${mesh.uuid}.morphTargetInfluences`, [0], [NaN]),
    ]);
    const log: string[] = [];
    const note = (what: string) => log.push(`${what} ${mesh.morphTargetInfluences![0]}`);
    declaredTracks.set(clip, {
      tracks: new Map([[mesh, new Set(['morphTargetInfluences'])]]),
      afterMix: () => note('modifier'),
    });
    const binding = new ClipBinding(
      { object: mesh, bind: () => ({ clips: [clip], targets: [mesh], isStale: () => false }) },
      () => note('announcement')
    );
    binding.write(() => {
      standOn(binding.get('raise')!, standing(0));
      note('move');
      binding.sample();
    });
    expect(log).toEqual(['move 0', 'modifier NaN', 'announcement 0']);
  });

  it.each([
    ['its own loop mode', 'auto', PINGPONG],
    ['a loop', 'loop', LINEAR],
    ['no loop', 'once', NONE],
  ] as const)('times a clip with %s for the override %s', (_what, override, loopMode) => {
    const { rigOf } = slidingBody(PINGPONG, { slide: 0.5 });
    const binding = new ClipBinding(rigOf(['slide']), () => {});
    expect(binding.get('slide')!.timings[override]).toEqual({ length: 0.5, loopMode });
  });

  it('gives an empty clip the shortest length of Godot', () => {
    const { rigOf } = slidingBody(LINEAR, { slide: 0 });
    const binding = new ClipBinding(rigOf(['slide']), () => {});
    expect(binding.get('slide')!.timings.auto.length).toBe(ANIM_MIN_LENGTH);
  });
});

describe('the end slopes of a spline', () => {
  const TIMES = [0, 0.2, 0.5, 0.8, 1];
  const VALUES = [0, 3, -2, 4, 1];

  function splined(loopMode: number) {
    const body = new Object3D();
    const track = new NumberKeyframeTrack('.position[x]', TIMES, VALUES, InterpolateSmooth);
    const clip = new AnimationClip('slide', 1, [track]);
    setClipLoopMode(clip, loopMode);
    return { body, clip };
  }

  it.each([
    ['no loop', NONE, LoopOnce],
    ['a ping-pong loop', PINGPONG, LoopPingPong],
  ] as const)('match what THREE draws as it advances: %s', (_what, loopMode, loop) => {
    const [advanced, sampled] = [splined(loopMode), splined(loopMode)];
    const mixer = new AnimationMixer(advanced.body);
    const action = mixer.clipAction(advanced.clip).setLoop(loop, loopMode === NONE ? 1 : Infinity);
    action.clampWhenFinished = true;
    action.play();
    const playback = new ClipPlayback('AnimationPlayer', () => {});
    playback.bind({
      object: sampled.body,
      bind: () => ({ clips: [sampled.clip], targets: [sampled.body], isStale: () => false }),
    });
    const program = alone('slide');
    const transport = {
      playState: 'playing',
      time: 0,
      seeks: 0,
      playbackSpeed: 1,
      loopOverride: 'auto',
      reportTime: () => {},
    } as const;
    for (let i = 0; i < 100; i++) {
      mixer.update(0.037);
      playback.step({ program, transport }, 0.037);
      expect(sampled.body.position.x).toBeCloseTo(advanced.body.position.x, 9);
    }
  });
});
