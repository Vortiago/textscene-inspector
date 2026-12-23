/**
 * The mounted playback loop. reportTime() is throttled, so the loop flushes the
 * exact time on the pause edge. It does not flush on the stop edge, where
 * stop() has reset the playhead to 0.
 */
import { useRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { usePlaybackLoop, type PlaybackLoopParams } from './usePlaybackLoop';
import { isMovingBack } from './actionHelpers';
import type { PlayState } from '../contexts/AnimationTransportContext';

/** A mixer + single 1s clip on a movable object, matching the driver shape. */
function makeMixer(): { mixer: THREE.AnimationMixer; actions: Map<string, THREE.AnimationAction> } {
  const target = new THREE.Object3D();
  target.name = 'Mover';
  const clip = new THREE.AnimationClip('clip', 1, [
    new THREE.VectorKeyframeTrack('Mover.position', [0, 1], [0, 0, 0, 10, 0, 0]),
  ]);
  const mixer = new THREE.AnimationMixer(target);
  const action = mixer.clipAction(clip);
  return { mixer, actions: new Map([['clip', action]]) };
}

function Harness({
  playState,
  transportTime,
  reportTime,
  mixerBox,
  configureAction,
  reconfigureKey,
  seeks,
  speedScale,
}: {
  playState: PlayState;
  transportTime: number;
  reportTime: PlaybackLoopParams['reportTime'];
  mixerBox: { mixer: THREE.AnimationMixer; actions: Map<string, THREE.AnimationAction> };
  configureAction?: PlaybackLoopParams['configureAction'];
  reconfigureKey?: unknown;
  seeks?: number;
  speedScale?: number;
}) {
  // Follows the prop, as a driver's refs follow its latest mixer build.
  const mixerRef = useRef(mixerBox.mixer);
  const actionsRef = useRef(mixerBox.actions);
  mixerRef.current = mixerBox.mixer;
  actionsRef.current = mixerBox.actions;
  usePlaybackLoop({
    playState,
    selectedClip: 'clip',
    transportTime,
    mixerRef,
    actionsRef,
    configureAction: configureAction ?? (() => {}),
    reconfigureKey,
    seeks,
    speedScale,
    reportTime,
    restore: () => {},
  });
  return null;
}

describe('usePlaybackLoop — reportTime flush on the playing → paused edge (WI-213)', () => {
  it('reports the playhead every frame while playing', async () => {
    const reportTime = vi.fn();
    const mixerBox = makeMixer();
    const renderer = await ReactThreeTestRenderer.create(
      <Harness playState="playing" transportTime={0} reportTime={reportTime} mixerBox={mixerBox} />
    );

    reportTime.mockClear();
    await renderer.advanceFrames(3, 0.1);
    expect(reportTime).toHaveBeenCalledTimes(3);
  });

  it('flushes the exact mixer time immediately on the playing -> paused transition', async () => {
    const reportTime = vi.fn();
    const mixerBox = makeMixer();

    const renderer = await ReactThreeTestRenderer.create(
      <Harness playState="playing" transportTime={0} reportTime={reportTime} mixerBox={mixerBox} />
    );
    await renderer.advanceFrames(3, 0.1); // action.time is now ~0.3

    reportTime.mockClear();
    await renderer.update(
      <Harness playState="paused" transportTime={0.3} reportTime={reportTime} mixerBox={mixerBox} />
    );
    await renderer.advanceFrames(1, 0.1);

    // Exactly one flush call, carrying the immediate flag, with the mixer's
    // actual (not throttle-stale) time.
    expect(reportTime).toHaveBeenCalledTimes(1);
    const [time, options] = reportTime.mock.calls[0]!;
    expect(time).toBeCloseTo(0.3, 1);
    expect(options).toEqual({ immediate: true });
  });

  it('does NOT flush on the playing -> stopped transition — stop() already reset the playhead', async () => {
    // Every stopped transition (transport stop(), deselection's registerPlayer
    // cleanup) resets transport.time to 0; flushing the pre-stop playhead here
    // would overwrite that reset and leave the scrubber/timecode stuck at the
    // old time while the pose shows the authored rest state.
    const reportTime = vi.fn();
    const mixerBox = makeMixer();

    const renderer = await ReactThreeTestRenderer.create(
      <Harness playState="playing" transportTime={0} reportTime={reportTime} mixerBox={mixerBox} />
    );
    await renderer.advanceFrames(2, 0.1);

    reportTime.mockClear();
    await renderer.update(
      <Harness playState="stopped" transportTime={0} reportTime={reportTime} mixerBox={mixerBox} />
    );
    await renderer.advanceFrames(2, 0.1);

    expect(reportTime).not.toHaveBeenCalled();
  });

  it('does not flush again on subsequent paused frames (no external seek)', async () => {
    const reportTime = vi.fn();
    const mixerBox = makeMixer();

    const renderer = await ReactThreeTestRenderer.create(
      <Harness playState="playing" transportTime={0} reportTime={reportTime} mixerBox={mixerBox} />
    );
    await renderer.advanceFrames(2, 0.1);
    await renderer.update(
      <Harness playState="paused" transportTime={0.2} reportTime={reportTime} mixerBox={mixerBox} />
    );
    await renderer.advanceFrames(1, 0.1); // consumes the one-shot flush

    reportTime.mockClear();
    await renderer.advanceFrames(3, 0.1); // still paused, no seek
    expect(reportTime).not.toHaveBeenCalled();
  });
});

describe('usePlaybackLoop — the return pass of a ping-pong loop', () => {
  const asPingPong: PlaybackLoopParams['configureAction'] = (action) =>
    action.setLoop(THREE.LoopPingPong, Infinity);

  it('reports the time the clip is sampled at, not the time THREE runs on forward', async () => {
    const reportTime = vi.fn();
    const mixerBox = makeMixer();
    const renderer = await ReactThreeTestRenderer.create(
      <Harness
        playState="playing"
        transportTime={0}
        reportTime={reportTime}
        mixerBox={mixerBox}
        configureAction={asPingPong}
      />
    );
    await renderer.advanceFrames(4, 0.3); // 0.3, 0.6, 0.9, then back to 0.8

    expect(reportTime.mock.lastCall![0]).toBeCloseTo(0.8);
    expect((mixerBox.mixer.getRoot() as THREE.Object3D).position.x).toBeCloseTo(8);
  });

  it('keeps the way a return pass moves when a pause turns its speed', async () => {
    const reportTime = vi.fn();
    const mixerBox = makeMixer();
    const view = (playState: PlayState, transportTime: number, seeks: number, speedScale: number) => (
      <Harness
        playState={playState}
        transportTime={transportTime}
        seeks={seeks}
        speedScale={speedScale}
        reportTime={reportTime}
        mixerBox={mixerBox}
        configureAction={asPingPong}
      />
    );
    const renderer = await ReactThreeTestRenderer.create(view('playing', 0, 0, 1));
    await renderer.advanceFrames(4, 0.3);
    const drawn = reportTime.mock.lastCall![0] as number;
    await renderer.update(view('paused', drawn, 1, -1));
    await renderer.advanceFrames(1, 0.1);

    expect(isMovingBack(mixerBox.actions.get('clip')!)).toBe(true);
  });

  it('samples a paused seek at the time asked for', async () => {
    const mixerBox = makeMixer();
    const view = (playState: PlayState, transportTime: number) => (
      <Harness
        playState={playState}
        transportTime={transportTime}
        reportTime={() => {}}
        mixerBox={mixerBox}
        configureAction={asPingPong}
      />
    );
    const renderer = await ReactThreeTestRenderer.create(view('playing', 0));
    await renderer.advanceFrames(4, 0.3);
    await renderer.update(view('paused', 0.25));
    await renderer.advanceFrames(1, 0.3);

    expect((mixerBox.mixer.getRoot() as THREE.Object3D).position.x).toBeCloseTo(2.5);
  });
});

describe('usePlaybackLoop — reconfigureKey (#224 live loop-override)', () => {
  it('calls configureAction once on mount, but not again on unrelated re-renders', async () => {
    const configureAction = vi.fn();
    const mixerBox = makeMixer();
    const renderer = await ReactThreeTestRenderer.create(
      <Harness
        playState="playing"
        transportTime={0}
        reportTime={() => {}}
        mixerBox={mixerBox}
        configureAction={configureAction}
        reconfigureKey="auto"
      />
    );
    await renderer.advanceFrames(1, 0.1);
    configureAction.mockClear();

    // The same reconfigureKey and clip: no reconfigure.
    await renderer.advanceFrames(3, 0.1);
    expect(configureAction).not.toHaveBeenCalled();
  });

  it('reconfigures the ACTIVE action when reconfigureKey changes mid-clip, without restarting it', async () => {
    const configureAction = vi.fn();
    const mixerBox = makeMixer();
    const renderer = await ReactThreeTestRenderer.create(
      <Harness
        playState="playing"
        transportTime={0}
        reportTime={() => {}}
        mixerBox={mixerBox}
        configureAction={configureAction}
        reconfigureKey="auto"
      />
    );
    await renderer.advanceFrames(2, 0.1); // action.time is now ~0.2
    configureAction.mockClear();

    await renderer.update(
      <Harness
        playState="playing"
        transportTime={0}
        reportTime={() => {}}
        mixerBox={mixerBox}
        configureAction={configureAction}
        reconfigureKey="once" // The override flipped, so it re-applies now.
      />
    );
    await renderer.advanceFrames(1, 0.1);

    expect(configureAction).toHaveBeenCalledTimes(1);
    expect(configureAction).toHaveBeenCalledWith(mixerBox.actions.get('clip'), 'clip');
    // The clip kept playing through the reconfigure, not restarted.
    expect(mixerBox.actions.get('clip')!.time).toBeGreaterThan(0.2);
  });
});

describe('usePlaybackLoop — a mixer rebuilt under a running transport', () => {
  function Rebuilt(props: {
    playState: PlayState;
    transportTime: number;
    mixerBox: ReturnType<typeof makeMixer>;
    seeks?: number;
  }) {
    return <Harness {...props} reportTime={() => {}} />;
  }

  function moverOf(mixerBox: ReturnType<typeof makeMixer>): THREE.Object3D {
    return mixerBox.mixer.getRoot() as THREE.Object3D;
  }

  it('starts the new action where the old one drew while playing, past the transport time', async () => {
    const first = makeMixer();
    const renderer = await ReactThreeTestRenderer.create(
      <Rebuilt playState="playing" transportTime={0} mixerBox={first} />
    );
    await renderer.advanceFrames(3, 0.1);
    const rebuilt = makeMixer();
    await renderer.update(<Rebuilt playState="playing" transportTime={0} mixerBox={rebuilt} />);
    await renderer.advanceFrames(1, 0.1);
    expect(rebuilt.actions.get('clip')!.time).toBeCloseTo(0.4);
  });

  it('starts the new action at a playhead a call set in the frame of the rebuild', async () => {
    const first = makeMixer();
    const renderer = await ReactThreeTestRenderer.create(
      <Rebuilt playState="playing" transportTime={0} mixerBox={first} />
    );
    await renderer.advanceFrames(3, 0.1);
    const rebuilt = makeMixer();
    await renderer.update(<Rebuilt playState="playing" transportTime={0.8} seeks={1} mixerBox={rebuilt} />);
    await renderer.advanceFrames(1, 0.1);
    expect(rebuilt.actions.get('clip')!.time).toBeCloseTo(0.9);
  });

  it.each([false, true])(
    'pauses a rebuilt reverse play at the drawn frame unless explicitly seeking (%s)',
    async (seek) => {
      const reportTime = vi.fn();
      const rebuilt = makeMixer();
      const view = (playState: PlayState, transportTime: number, seeks: number) => (
        <Harness
          playState={playState}
          transportTime={transportTime}
          seeks={seeks}
          speedScale={-1}
          mixerBox={playState === 'playing' ? makeMixer() : rebuilt}
          reportTime={reportTime}
        />
      );
      const renderer = await ReactThreeTestRenderer.create(view('playing', 1, 1));
      await renderer.advanceFrames(1, 0.25);
      reportTime.mockClear();
      await renderer.update(view('paused', 0.5, seek ? 2 : 1));
      await renderer.advanceFrames(1, 0.1);
      expect(moverOf(rebuilt).position.x).toBeCloseTo(seek ? 5 : 7.5);
      if (seek) expect(reportTime).not.toHaveBeenCalled();
      else expect(reportTime).toHaveBeenCalledWith(0.75, { immediate: true });
    }
  );

  it('samples the new action at the transport time while paused', async () => {
    const first = makeMixer();
    const renderer = await ReactThreeTestRenderer.create(
      <Rebuilt playState="paused" transportTime={0.3} mixerBox={first} />
    );
    await renderer.advanceFrames(1, 0.1);
    const rebuilt = makeMixer();
    await renderer.update(<Rebuilt playState="paused" transportTime={0.3} mixerBox={rebuilt} />);
    await renderer.advanceFrames(1, 0.1);
    expect(moverOf(rebuilt).position.x).toBeCloseTo(3);
  });

  it.each([
    [THREE.LoopPingPong, 7],
    [THREE.LoopRepeat, 9],
  ] as const)('rebuilds on a ping-pong return pass with loop mode %s', async (mode, x) => {
    const view = (mixerBox: ReturnType<typeof makeMixer>, loop: THREE.AnimationActionLoopStyles) => (
      <Harness
        playState="playing"
        transportTime={0}
        reportTime={() => {}}
        mixerBox={mixerBox}
        reconfigureKey={loop}
        configureAction={(action) => action.setLoop(loop, Infinity)}
      />
    );
    const renderer = await ReactThreeTestRenderer.create(view(makeMixer(), THREE.LoopPingPong));
    await renderer.advanceFrames(4, 0.3);
    const rebuilt = makeMixer();
    await renderer.update(view(rebuilt, mode));
    await renderer.advanceFrames(1, 0.1);
    expect(moverOf(rebuilt).position.x).toBeCloseTo(x);
  });

  it('configures the new action as it configured the old one', async () => {
    const configureAction = vi.fn();
    const first = makeMixer();
    const view = (mixerBox: ReturnType<typeof makeMixer>) => (
      <Harness
        playState="playing"
        transportTime={0}
        reportTime={() => {}}
        mixerBox={mixerBox}
        configureAction={configureAction}
      />
    );
    const renderer = await ReactThreeTestRenderer.create(view(first));
    await renderer.advanceFrames(1, 0.1);
    const rebuilt = makeMixer();
    await renderer.update(view(rebuilt));
    await renderer.advanceFrames(1, 0.1);
    expect(configureAction).toHaveBeenLastCalledWith(rebuilt.actions.get('clip'), 'clip');
  });
});

describe('usePlaybackLoop — a seek while stopped', () => {
  it('starts the play that follows from the time asked for', async () => {
    const mixerBox = makeMixer();
    const view = (playState: PlayState) => (
      <Harness
        playState={playState}
        transportTime={0.7}
        seeks={1}
        reportTime={() => {}}
        mixerBox={mixerBox}
      />
    );
    const renderer = await ReactThreeTestRenderer.create(view('stopped'));
    await renderer.advanceFrames(1, 0.1);
    await renderer.update(view('playing'));
    await renderer.advanceFrames(1, 0.1);
    expect((mixerBox.mixer.getRoot() as THREE.Object3D).position.x).toBeCloseTo(8);
  });
});
