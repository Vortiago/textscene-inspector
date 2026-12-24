import { describe, expect, it } from 'vitest';
import {
  AnimationClip,
  AnimationMixer,
  InterpolateSmooth,
  LoopOnce,
  LoopPingPong,
  LoopRepeat,
  Mesh,
  NumberKeyframeTrack,
  Object3D,
} from 'three';
import { ANIM_MIN_LENGTH, AnimationLoopMode } from '../../../godot/scene/animation';
import { setClipLoopMode } from '../clipLoopMode';
import { writeAuthoredBlendShape } from '../authoredBlendShapes';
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

function boundBody() {
  const { body, rigOf } = slidingBody(LINEAR);
  const binding = new ClipBinding(rigOf(['slide', 'back']), () => {});
  binding.use(alone('slide'));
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

  it('restores the authored pose, and draws the same sample again', () => {
    const { body, binding, poseAt } = boundBody();
    poseAt(0.3);
    binding.restore();
    expect(body.position.x).toBe(AUTHORED_X);
    poseAt(0.3);
    expect(body.position.x).toBeCloseTo(3);
  });

  it('restores a target that something other than its mixer moved', () => {
    const { body, binding } = boundBody();
    body.position.x = 5;
    binding.restore();
    expect(body.position.x).toBe(AUTHORED_X);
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
      afterMix: { write: () => note('modifier'), needsFrame: () => false, advanceHeld: () => {} },
    });
    const binding = new ClipBinding(
      { object: mesh, bind: () => ({ clips: [clip], targets: [mesh], isStale: () => false }) },
      () => note('announcement')
    );
    binding.use(alone('raise'));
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

describe('a program of a binding', () => {
  /** Two clips, each of which raises the blend shape of a mesh of its own. */
  function twoMeshes() {
    const announced: string[][] = [];
    const meshes = { left: new Mesh(), right: new Mesh() };
    const clips = Object.entries(meshes).map(([name, mesh]) => {
      mesh.name = name;
      mesh.morphTargetInfluences = [0];
      return new AnimationClip(name, 1, [
        new NumberKeyframeTrack(`${mesh.uuid}.morphTargetInfluences`, [0], [1]),
      ]);
    });
    const object = new Object3D().add(meshes.left, meshes.right);
    const binding = new ClipBinding(
      { object, bind: () => ({ clips, targets: Object.values(meshes), isStale: () => false }) },
      (posed) => announced.push([...posed].map((uuid) => object.getObjectByProperty('uuid', uuid)!.name))
    );
    const draw = (...drawn: ('left' | 'right')[]) => {
      binding.use(drawn.flatMap((clip) => alone(clip)));
      binding.write(() => {
        for (const clip of drawn) standOn(binding.get(clip)!, standing(0));
        binding.sample();
      });
    };
    return { ...meshes, binding, draw, announced };
  }

  it('moves the objects of its own clips alone', () => {
    const { draw, announced } = twoMeshes();
    draw('left');
    expect(announced.at(-1)).toEqual(['left']);
  });

  it('gives back the objects of a clip that leaves it, and announces them', () => {
    const { left, right, draw, announced } = twoMeshes();
    draw('left');
    // A file that changes while the clip plays: THREE restores the weight from before the play.
    writeAuthoredBlendShape(left, left.morphTargetInfluences!, 0, 0.5);
    announced.length = 0;
    draw('right');
    expect([left.morphTargetInfluences, right.morphTargetInfluences]).toEqual([[0.5], [1]]);
    expect(announced).toEqual([['left'], ['right']]);
  });

  it('gives back the object of a clip that leaves a blend', () => {
    const { left, right, draw } = twoMeshes();
    draw('left', 'right');
    draw('left');
    expect([left.morphTargetInfluences, right.morphTargetInfluences]).toEqual([[1], [0]]);
  });

  it('keeps the clips it holds when only a weight changes', () => {
    const { binding, draw, announced } = twoMeshes();
    draw('left');
    announced.length = 0;
    binding.use([{ clip: 'left', weight: 0.5, timeScale: 1 }]);
    expect(announced).toEqual([]);
    expect(binding.get('left')!.action.getEffectiveWeight()).toBe(0.5);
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

  // THREE eases into the first pass of a linear loop alone, where Godot wraps from the start.
  it.each([
    ['no loop', NONE, LoopOnce, 0],
    ['a ping-pong loop', PINGPONG, LoopPingPong, 0],
    ['a linear loop, from its second pass', LINEAR, LoopRepeat, 1],
  ] as const)('match what THREE draws as it advances: %s', (_what, loopMode, loop, fromSeconds) => {
    const [advanced, sampled] = [splined(loopMode), splined(loopMode)];
    const mixer = new AnimationMixer(advanced.body);
    const action = mixer.clipAction(advanced.clip).setLoop(loop, loopMode === NONE ? 1 : Infinity);
    action.clampWhenFinished = true;
    action.play();
    const playback = new ClipPlayback('AnimationPlayer');
    const rig = {
      object: sampled.body,
      bind: () => ({ clips: [sampled.clip], targets: [sampled.body], isStale: () => false }),
    };
    playback.bind(rig, () => {});
    const program = alone('slide');
    const transport = {
      playState: 'playing',
      time: 0,
      seeks: 0,
      playbackSpeed: 1,
      loopOverride: 'auto',
      plays: 0,
      stopSeek: 0,
      reportTime: () => {},
    } as const;
    for (let i = 0; i < 100; i++) {
      mixer.update(0.037);
      playback.step({ program, transport }, 0.037);
      if (i * 0.037 >= fromSeconds) expect(sampled.body.position.x).toBeCloseTo(advanced.body.position.x, 9);
    }
  });
});
