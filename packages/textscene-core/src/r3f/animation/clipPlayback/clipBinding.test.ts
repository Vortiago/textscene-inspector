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
import { identityTransform3D } from '../../../godot/math/transform3d';
import { applyRelayPose, declaredPoses, declaredTracks, publishDeclaredPose } from '../declaredPose';
import { ClipBinding, standOn } from './clipBinding';
import { ClipPlayback } from './clipPlayback';
import { nextWrite } from '../../writeOrder';
import { placeRelayed, releaseRelayed } from './movedTargets';
import { alone, AUTHORED_X, slidingBody } from './clipPlayback.testkit';
import { newPlace } from '../posePlace.testkit';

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
    }, newPlace());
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
      afterMix: { write: () => note('modifier'), advanceHeld: () => {} },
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
    }, newPlace());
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
      }, newPlace());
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

  it('leaves an object that neither the old clip nor the new one moves', () => {
    const { left, right, draw } = twoMeshes();
    draw('left');
    right.position.x = 8;
    left.position.x = 8;
    draw();
    expect([left.position.x, right.position.x]).toEqual([0, 8]);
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

describe('one object that two bindings move', () => {
  /** A binding for each value, which holds the body there along x. */
  function holding(...values: number[]) {
    const body = new Object3D();
    body.position.x = AUTHORED_X;
    const object = new Object3D().add(body);
    const bindAt = (value: number) => {
      const track = new NumberKeyframeTrack(`${body.uuid}.position[x]`, [0, 1], [value, value]);
      const clip = new AnimationClip('hold', 1, [track]);
      const binding = new ClipBinding(
        { object, bind: () => ({ clips: [clip], targets: [body], isStale: () => false }) },
        () => {}
      );
      const place = newPlace();
      const move = () => {
        standOn(binding.get('hold')!, standing(0));
        binding.sample();
      };
      const draw = () => {
        place.renew();
        binding.use(alone('hold'));
        binding.write(move, place);
      };
      const drawAgain = (how: 'redraw' | 'redrawBelowScripts') => {
        place.hold();
        binding[how](move, place);
      };
      return { binding, draw, drawAgain };
    };
    return { body, bindAt, players: values.map(bindAt) };
  }

  it('stands where the binding that sampled last holds it', () => {
    const { body, players } = holding(3, 5);
    const seen = [0, 1, 0, 1].map((player) => {
      players[player]!.draw();
      return body.position.x;
    });
    expect(seen).toEqual([3, 5, 3, 5]);
  });

  it.each([
    ['restore', 0, 5],
    ['restore', 1, 3],
    ['release', 0, 5],
    ['release', 1, 3],
  ] as const)('goes to the other binding at once on a %s of binding %d', (end, ended, shown) => {
    const { body, players } = holding(3, 5);
    for (const { draw } of players) draw();
    players[ended]!.binding[end]();
    expect(body.position.x).toBe(shown);
  });

  it.each([
    ['redraw', 0, 5],
    ['redraw', 1, 5],
    ['redrawBelowScripts', 0, 4],
    ['redrawBelowScripts', 1, 4],
  ] as const)('stands, where a script moved it to 4, after a %s of binding %d at %d', (how, again, shown) => {
    const { body, players } = holding(3, 5);
    for (const { draw } of players) draw();
    body.position.x = 4;
    players[again]!.drawAgain(how);
    expect(body.position.x).toBe(shown);
  });

  it('goes back to its authored pose after the last one, also where that one was bound late', () => {
    const { body, bindAt, players } = holding(3);
    players[0]!.draw();
    const late = bindAt(5);
    late.draw();
    players[0]!.binding.release();
    late.binding.release();
    expect(body.position.x).toBe(AUTHORED_X);
  });

  it('stays with the other binding while a new one has drawn nothing', () => {
    const { body, bindAt, players } = holding(3);
    players[0]!.draw();
    bindAt(5).binding.use(alone('hold'));
    expect(body.position.x).toBe(3);
  });

  it('goes to the other binding once the clip that moves it leaves a program', () => {
    const { body, bindAt, players } = holding(3);
    players[0]!.draw();
    const { binding, draw } = bindAt(5);
    draw();
    binding.use([]);
    expect(body.position.x).toBe(3);
  });

  it('leaves an object where a relay draws it when one of the two ends', () => {
    const { body, players } = holding(3, 5);
    publishDeclaredPose(body, (object, local) => void (object.position.x = local?.origin.x ?? AUTHORED_X));
    for (const { draw } of players) draw();
    const relayed = { ...identityTransform3D(), origin: { x: 8, y: 0, z: 0 } };
    applyRelayPose(body, declaredPoses.get(body)!, relayed, nextWrite());
    players[1]!.binding.release();
    expect(body.position.x).toBe(8);
  });

  it('leaves an object that declares no pose where a relay places it, until the relay ends', () => {
    const { body, players } = holding(3, 5);
    for (const { draw } of players) draw();
    placeRelayed(body, { ...identityTransform3D(), origin: { x: 8, y: 0, z: 0 } }, nextWrite());
    players[1]!.binding.release();
    expect(body.position.x).toBe(8);
    releaseRelayed(body, undefined);
    expect(body.position.x).toBe(3);
    players[0]!.binding.release();
    expect(body.position.x).toBe(AUTHORED_X);
  });

  it('shows the sample of the other binding once one ends, where that sample came after a relay', () => {
    const { body, players } = holding(3, 5);
    players[1]!.draw();
    placeRelayed(body, { ...identityTransform3D(), origin: { x: 8, y: 0, z: 0 } }, nextWrite());
    players[0]!.draw();
    players[1]!.draw();
    players[1]!.binding.release();
    expect(body.position.x).toBe(3);
  });

  it('is written at each sample over a relay, also by a binding that has it alone at one value', () => {
    const { body, players } = holding(3);
    players[0]!.draw();
    placeRelayed(body, { ...identityTransform3D(), origin: { x: 8, y: 0, z: 0 } }, nextWrite());
    players[0]!.draw();
    expect(body.position.x).toBe(3);
  });

  it('leaves the other objects of a binding where a later one holds them', () => {
    const [left, right] = [new Object3D(), new Object3D()];
    const object = new Object3D().add(left, right);
    const holdingAt = (value: number, targets: Object3D[]) => {
      const tracks = targets.map(
        ({ uuid }) => new NumberKeyframeTrack(`${uuid}.position[x]`, [0, 1], [value, value])
      );
      const clips = [new AnimationClip('hold', 1, tracks)];
      const binding = new ClipBinding(
        { object, bind: () => ({ clips, targets, isStale: () => false }) },
        () => {}
      );
      binding.use(alone('hold'));
      binding.write(() => {
        standOn(binding.get('hold')!, standing(0));
        binding.sample();
      }, newPlace());
      return binding;
    };
    const ending = holdingAt(9, [left]);
    holdingAt(1, [left, right]);
    holdingAt(2, [right]);
    ending.release();
    expect([left.position.x, right.position.x]).toEqual([1, 2]);
  });

  it('shows the one of the others that sampled last, whichever joined last', () => {
    const { body, players } = holding(3, 8, 5);
    for (const player of [1, 0, 2]) players[player]!.draw();
    players[2]!.binding.release();
    expect(body.position.x).toBe(3);
  });

  it.each([
    [0, [0.5, 0]],
    [1, [0, 0.25]],
  ])('gives the blend shapes to the other binding when binding %d ends, each as it draws', (ended, shown) => {
    const mesh = new Mesh();
    mesh.morphTargetInfluences = [0, 0];
    const players = [
      [NaN, 0.25],
      [0.5, NaN],
    ].map((weights) => {
      const track = new NumberKeyframeTrack(`${mesh.uuid}.morphTargetInfluences`, [0], weights);
      const clips = [new AnimationClip('raise', 1, [track])];
      const binding = new ClipBinding(
        { object: mesh, bind: () => ({ clips, targets: [mesh], isStale: () => false }) },
        () => {}
      );
      binding.use(alone('raise'));
      binding.write(() => {
        standOn(binding.get('raise')!, standing(0));
        binding.sample();
      }, newPlace());
      return binding;
    });
    players[ended]!.release();
    expect(mesh.morphTargetInfluences).toEqual(shown);
  });

  it('frees what its rig made for it once the authored pose is back', () => {
    const { body, rigOf } = slidingBody(LINEAR);
    const rig = rigOf(['slide']);
    const freedAt: number[] = [];
    const release = () => void freedAt.push(body.position.x);
    const binding = new ClipBinding({ ...rig, bind: () => ({ ...rig.bind(), release }) }, () => {});
    binding.use(alone('slide'));
    binding.write(() => {
      standOn(binding.get('slide')!, standing(0.5));
      binding.sample();
    }, newPlace());
    expect([body.position.x, freedAt]).toEqual([5, []]);
    binding.release();
    expect(freedAt).toEqual([AUTHORED_X]);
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
