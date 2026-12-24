import { describe, expect, it } from 'vitest';
import { AnimationClip, Object3D } from 'three';
import { AnimationLoopMode } from '../../../godot/scene/animation';
import { declaredTracks } from '../declaredPose';
import { ClipPlayback } from './clipPlayback';
import { alone, blend, slidingBody, stage, type Stage } from './clipPlayback.testkit';

const { LINEAR, PINGPONG } = AnimationLoopMode;
const PLAYER = 'AnimationPlayer';
const TREE = 'AnimationTree';

describe('the times that a playback reports', () => {
  it('reports each frame that plays, with the pass it runs', () => {
    const at = stage(PLAYER, PINGPONG);
    at.play();
    at.frames(3, 0.4);
    expect(at.reports).toEqual([
      { time: expect.closeTo(0.4), options: { isTurned: false } },
      { time: expect.closeTo(0.8), options: { isTurned: false } },
      { time: expect.closeTo(0.8), options: { isTurned: true } },
    ]);
  });

  it('reports a pause once, and at once', () => {
    const at = stage(PLAYER, LINEAR);
    at.play();
    at.frames();
    at.reports.length = 0;
    at.pause();
    at.frames(3);
    expect(at.reports).toEqual([{ time: 0.1, options: { immediate: true, isTurned: false } }]);
  });

  it('reports nothing for a stop, which sets the time of the transport itself', () => {
    const at = stage(PLAYER, LINEAR);
    at.play();
    at.frames();
    at.reports.length = 0;
    at.stop();
    at.frames(2);
    expect(at.reports).toEqual([]);
  });

  it('leaves a pause with a seek to the time that the seek set', () => {
    const at = stage(PLAYER, LINEAR);
    at.play();
    at.frames();
    at.reports.length = 0;
    at.pause();
    at.seek(0.7);
    at.frames();
    expect(at.reports).toEqual([]);
  });

  it.each([PLAYER, TREE] as const)('reports the held time of an inactive %s once, and at once', (playsAs) => {
    const at = stage(playsAs, LINEAR);
    at.play();
    at.frames();
    at.reports.length = 0;
    at.setActive(false);
    at.frames(3);
    expect(at.reports).toEqual([{ time: 0.1, options: { immediate: true, isTurned: false } }]);
  });

  it('holds the place of its last pose while it is inactive', () => {
    const at = stage(PLAYER, LINEAR);
    at.play();
    at.frames();
    const { place } = at.playback;
    const { isHeld, writtenAt } = place;
    at.setActive(false);
    at.frames(2);
    expect([isHeld, place.isHeld, place.writtenAt]).toEqual([false, true, writtenAt]);
  });

  it('reports the held time of each inactive time', () => {
    const at = stage(PLAYER, LINEAR);
    at.play();
    at.frames();
    for (const isActive of [false, true, false]) {
      at.setActive(isActive);
      at.frames();
    }
    const heldTimes = at.reports.filter(({ options }) => options?.immediate).map(({ time }) => time);
    expect(heldTimes).toEqual([0.1, 0.2]);
  });

  it.each([
    ['forward', 1, false],
    ['return', 2, true],
  ])('reports the held time with its pass: %s', (_pass, count, isTurned) => {
    const at = stage(PLAYER, PINGPONG);
    at.play();
    at.frames(count, 0.6);
    at.setActive(false);
    at.frames();
    expect(at.reports.at(-1)!.options).toEqual({ immediate: true, isTurned });
  });

  it('leaves the time of a pause that an inactive time follows', () => {
    const at = stage(TREE, LINEAR, { lengths: { back: 0.6 }, program: blend(0.75) });
    at.play();
    at.frames();
    at.standAt(0.9);
    at.reports.length = 0;
    at.setActive(false);
    at.frames();
    expect(at.reports).toEqual([]);
  });

  it('leaves the time of a seek that waits for an inactive player', () => {
    const at = stage(PLAYER, LINEAR);
    at.play();
    at.frames();
    at.reports.length = 0;
    at.setActive(false);
    at.seek(0.7);
    at.frames(2);
    expect(at.reports).toEqual([]);
  });

  it('reports the heaviest clip of a blend', () => {
    const at = stage(TREE, LINEAR, { lengths: { back: 0.6 }, program: blend(0.75) });
    at.play();
    at.frames(1, 0.7);
    expect(at.reports.map(({ time }) => time)).toEqual([expect.closeTo(0.1)]);
  });

  it('reports nothing while the binding lacks the heaviest clip', () => {
    const at = stage(TREE, LINEAR, { program: blend(0.75) });
    at.rebind('slide');
    at.play();
    at.frames();
    expect(at.reports).toEqual([]);
  });

  it('reports nothing for an empty program', () => {
    const at = stage(TREE, LINEAR, { program: [] });
    at.play();
    at.frames();
    expect(at.reports).toEqual([]);
  });
});

describe('the poses that a playback draws', () => {
  it('announces the objects that its clips move, and nothing while it holds a pose', () => {
    const at = stage(PLAYER, LINEAR);
    at.play();
    at.frames();
    expect(at.announced).toEqual([new Set([at.body.uuid])]);
    at.pause();
    at.frames(3);
    expect(at.announced).toHaveLength(1);
  });

  it.each([
    ['a seek', (at: ReturnType<typeof stage>) => at.seek(0.5)],
    ['a new program', (at: ReturnType<typeof stage>) => at.setProgram(alone('slide'))],
  ])('draws a held pose again for %s', (_what, change) => {
    const at = stage(TREE, LINEAR);
    at.play();
    at.frames();
    at.pause();
    at.frames();
    at.announced.length = 0;
    change(at);
    at.frames(2);
    expect(at.announced).toHaveLength(1);
  });

  it('runs the move inside a new `around`, on a held pose too', () => {
    const at = stage(PLAYER, LINEAR);
    at.play();
    at.frames();
    at.pause();
    at.frames();
    const moves: string[] = [];
    const around = (clip: AnimationClip, move: () => void) => {
      const from = at.body.position.x;
      move();
      moves.push(`${clip.name} ${from} ${at.body.position.x}`);
    };
    at.frames(2, 0.1, around);
    at.seek(0.5);
    at.frames(2, 0.1, around);
    expect(moves).toEqual(['slide 1 1', 'slide 1 5']);
  });

  it.each([
    [PLAYER, 7],
    [TREE, 6],
  ] as const)('keeps a seek of an inactive %s waiting', (playsAs, x) => {
    const at = stage(playsAs, LINEAR);
    at.play();
    at.frames(4);
    at.setActive(false);
    at.seek(0.6);
    at.frames();
    expect(at.body.position.x).toBeCloseTo(4);
    at.setActive(true);
    at.frames();
    expect(at.body.position.x).toBeCloseTo(x);
  });

  it('starts a clip again that was left and chosen again while the player is inactive', () => {
    const at = stage(PLAYER, LINEAR);
    at.play();
    at.frames(4);
    at.setActive(false);
    at.select('back');
    at.frames();
    at.select('slide');
    at.frames();
    at.setActive(true);
    at.frames();
    expect(at.body.position.x).toBeCloseTo(1);
  });

  it('runs the move inside a new `around` while it is inactive', () => {
    const at = stage(PLAYER, LINEAR);
    at.play();
    at.frames();
    at.setActive(false);
    const moved: string[] = [];
    const around = (clip: AnimationClip, move: () => void) => {
      move();
      moved.push(`${clip.name} ${at.body.position.x}`);
    };
    at.frames(2, 0.1, around);
    expect(moved).toEqual(['slide 1']);
  });

  it('draws the weights of a program that changes while it plays', () => {
    const at = stage(TREE, LINEAR, { program: blend(0.5) });
    at.play();
    at.frames();
    expect(at.body.position.x).toBeCloseTo(0);
    at.setProgram(blend(0.25));
    at.frames();
    expect(at.body.position.x).toBeCloseTo(0.75 * 2 - 0.25 * 2);
  });
});

describe('the seconds that a skeleton modifier sees', () => {
  function stageWithModifier() {
    const at = stage(PLAYER, LINEAR);
    const seconds: (number | undefined)[] = [];
    const heldSeconds: number[] = [];
    const clip = new AnimationClip('slide', 1, []);
    declaredTracks.set(clip, {
      tracks: new Map([[at.body, new Set(['position'])]]),
      afterMix: {
        write: (_channels, _writtenAt, delta) => void seconds.push(delta),
        advanceHeld: (delta) => void heldSeconds.push(delta),
      },
    });
    at.unbind();
    const rig = {
      object: at.body,
      bind: () => ({ clips: [clip], targets: [at.body], isStale: () => false }),
    };
    at.playback.bind(rig, () => {});
    return { ...at, seconds, heldSeconds };
  }

  it('restarts the history at the start of a clip and on a seek', () => {
    const at = stageWithModifier();
    at.play();
    at.frames();
    at.seek(0.5);
    at.frames();
    expect(at.seconds).toEqual([undefined, undefined]);
  });

  it.each([
    ['forwards', 2],
    ['backwards', -2],
  ])('scales the seconds by the playback speed: %s', (_way, playbackSpeed) => {
    const at = stageWithModifier();
    at.transport.playbackSpeed = playbackSpeed;
    at.play();
    at.frames(2);
    expect(at.seconds).toEqual([undefined, 0.2]);
  });

  it('draws a held pose again without seconds, and lets it go on in the same frame', () => {
    const at = stageWithModifier();
    at.play();
    at.frames();
    at.setActive(false);
    at.frames(1, 0.1, (_clip, move) => move());
    expect([at.seconds, at.heldSeconds]).toEqual([[undefined, 0], [0.1]]);
  });

  it.each([
    ['an inactive player', false, (at: Stage) => at.setActive(false), 0.1],
    ['a paused player', false, (at: Stage) => at.pause(), 0],
    ['a paused player in a running game', true, (at: Stage) => at.pause(), 0.1],
  ])('goes on over the held pose of %s', (_what, isRuntime, hold, seconds) => {
    const at = stageWithModifier();
    at.transport.isRuntime = isRuntime;
    at.play();
    at.frames();
    expect(at.heldSeconds).toEqual([]);
    hold(at);
    at.frames(2);
    expect(at.heldSeconds).toEqual([seconds, seconds]);
    expect(at.seconds).toEqual([undefined]);
  });

  it('gives the seconds of the frame in a running game, on a seek too', () => {
    const at = stageWithModifier();
    at.transport.isRuntime = true;
    at.transport.playbackSpeed = 3;
    at.play();
    at.frames();
    at.seek(0.5);
    at.frames();
    expect(at.seconds).toEqual([undefined, 0.1]);
  });
});

describe('playheadOf', () => {
  it.each([
    ['after a stop', (at: Stage) => at.stop()],
    ['for a clip that left the program', (at: Stage) => at.setProgram(alone('back'))],
    ['for a clip that the binding lacks', (at: Stage) => at.rebind('back')],
  ])('is null %s', (_what, change) => {
    const at = stage(TREE, LINEAR);
    at.play();
    at.frames();
    expect(at.playback.playheadOf('slide')).not.toBeNull();
    change(at);
    at.frames();
    expect(at.playback.playheadOf('slide')).toBeNull();
  });

  it('is the live record of a clip that plays', () => {
    const at = stage(TREE, LINEAR);
    at.play();
    at.frames();
    const playhead = at.playback.playheadOf('slide');
    at.frames();
    expect(at.playback.playheadOf('slide')).toBe(playhead);
    expect(playhead).toMatchObject({ time: 0.2, loopMode: LINEAR, isMovingBack: false });
  });

  it('carries the loop mode of the override', () => {
    const at = stage(TREE, PINGPONG);
    at.override('once');
    at.play();
    at.frames();
    expect(at.playback.playheadOf('slide')?.loopMode).toBe(AnimationLoopMode.NONE);
  });
});

describe('stop', () => {
  it('restores the pose and announces it once', () => {
    const at = stage(PLAYER, LINEAR);
    const authoredX = at.body.position.x;
    at.play();
    at.frames();
    at.announced.length = 0;
    at.playback.stop();
    at.playback.stop();
    expect(at.body.position.x).toBe(authoredX);
    expect(at.announced).toEqual([new Set([at.body.uuid])]);
  });

  it('starts the clip again on the next frame that plays', () => {
    const at = stage(PLAYER, LINEAR);
    at.play();
    at.frames(3);
    at.playback.stop();
    at.frames();
    expect(at.playback.playheadOf('slide')?.time).toBe(0.1);
  });
});

describe('a transport that ran before its driver mounts', () => {
  it.each([
    ['paused', 4],
    ['playing', 5],
  ] as const)('draws from its time while %s', (playState, x) => {
    const at = stage(PLAYER, LINEAR);
    Object.assign(at.transport, { playState, time: 0.4, seeks: 3, stopSeek: 3, plays: 1 });
    at.frames();
    expect(at.body.position.x).toBeCloseTo(x);
  });
});

describe('bind', () => {
  it('starts a play and a seek that waited for the clips', () => {
    const at = stage(PLAYER, LINEAR);
    at.unbind();
    at.seek(0.5);
    at.play();
    at.frames(3);
    at.rebind();
    at.frames();
    expect(at.playback.playheadOf('slide')?.time).toBeCloseTo(0.6);
  });

  it('restores the authored pose on a release, and announces it', () => {
    const at = stage(PLAYER, LINEAR);
    const authoredX = at.body.position.x;
    at.play();
    at.frames();
    at.announced.length = 0;
    at.unbind();
    expect(at.body.position.x).toBe(authoredX);
    expect(at.announced).toEqual([new Set([at.body.uuid])]);
  });

  it('announces each pose to the function of its own bind', () => {
    const at = stage(PLAYER, LINEAR);
    at.play();
    at.frames();
    at.unbind();
    at.announced.length = 0;
    const next = slidingBody(LINEAR);
    const posed: ReadonlySet<string>[] = [];
    at.playback.bind(next.rigOf(['slide']), (uuids) => void posed.push(uuids));
    at.frames();
    expect(at.announced).toEqual([]);
    expect(posed).toEqual([new Set([next.body.uuid])]);
  });
});

describe('isStale', () => {
  const rigThat = (isStale: boolean) => ({
    object: new Object3D(),
    bind: () => ({ clips: [], targets: [], isStale: () => isStale }),
  });

  it.each([true, false])('is what its rig says: %s', (isStale) => {
    const playback = new ClipPlayback(PLAYER);
    playback.bind(rigThat(isStale), () => {});
    expect(playback.isStale()).toBe(isStale);
  });

  it('is false before a bind', () => {
    expect(new ClipPlayback(PLAYER).isStale()).toBe(false);
  });

  it('is false after the release of a stale rig', () => {
    const playback = new ClipPlayback(PLAYER);
    playback.bind(rigThat(true), () => {})();
    expect(playback.isStale()).toBe(false);
  });
});

describe('a pause that keeps the pose', () => {
  /** A clip that a view drew up to 0.3. */
  function drawn() {
    const at = stage('AnimationPlayer', { slide: AnimationLoopMode.NONE });
    at.transport.isRuntime = true;
    at.play();
    at.frames(3);
    const { place } = at.playback;
    const { writtenAt } = place;
    return {
      ...at,
      time: () => at.playback.playheadOf('slide')!.time,
      hasNewPose: () => place.writtenAt !== writtenAt,
    };
  }

  it('draws no new pose in a view that stands at its time', () => {
    const { keepPose, frames, time, hasNewPose } = drawn();
    keepPose(time());
    frames(2);
    expect(hasNewPose()).toBe(false);
  });

  it('brings a view that lags to its time', () => {
    const { keepPose, frames, time, hasNewPose } = drawn();
    keepPose(0.8);
    frames();
    expect(time()).toBe(0.8);
    expect(hasNewPose()).toBe(true);
  });

  it('draws the pose of a seek before it that no frame saw', () => {
    const { seek, keepPose, frames, time, hasNewPose } = drawn();
    seek(time());
    keepPose(time());
    frames();
    expect(hasNewPose()).toBe(true);
  });
});
