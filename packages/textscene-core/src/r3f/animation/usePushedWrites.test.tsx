/**
 * The driver hook of the AnimationPlayer: it pushes what a clip samples at the live playhead, and
 * releases every key it wrote once the clip stops, is switched away or unmounts.
 */
import { useMemo, useRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import type * as THREE from 'three';
import type { PushStore } from '../contexts/pushStore';
import { newPushStore } from '../contexts/pushStore.testkit';
import { AnimationLoopMode } from '../../godot/scene/animation';
import { stage, type Stage } from './clipPlayback/clipPlayback.testkit';
import { PushedWriter } from './pushedWriter';
import { usePushedWrites, type PushedClip } from './usePushedWrites';
import { useFrame } from '@react-three/fiber';
import { usePushedFold } from '../contexts/pushStore';

/** A real playback of a 1 s clip, which stands at 0. */
function standingClip(loopMode: number = AnimationLoopMode.NONE): Stage {
  const at = stage('AnimationPlayer', loopMode);
  at.standAt(0);
  return at;
}

/** A clip that writes the playhead to `a`, and to `b` once the playhead passes 0.25. */
function timeClip(): PushedClip<number> {
  return {
    name: 'slide',
    sample: (time, out) => {
      out.set('a', time);
      if (time > 0.25) out.set('b', time);
    },
  };
}

function Harness(props: {
  store: PushStore<number>;
  clip: PushedClip<number> | null;
  isPlaying: boolean;
  paused?: boolean;
  timeScale?: number;
  seeks?: number;
  isRuntime?: boolean;
  at: Stage;
}) {
  const writer = useMemo(() => new PushedWriter(props.store), [props.store]);
  usePushedWrites(writer, props.clip, props.at.playback, {
    playState: !props.isPlaying ? 'stopped' : props.paused ? 'paused' : 'playing',
    playbackSpeed: props.timeScale ?? 1,
    seeks: props.seeks ?? 0,
    isRuntime: props.isRuntime ?? false,
  });
  return null;
}

async function mount(isPlaying = true) {
  const store = newPushStore<number>();
  const at = standingClip();
  const clip = timeClip();
  const renderer = await ReactThreeTestRenderer.create(
    <Harness store={store} clip={clip} isPlaying={isPlaying} at={at} />
  );
  const rerender = (next: { clip?: PushedClip<number> | null; isPlaying?: boolean }) =>
    renderer.update(
      <Harness
        store={store}
        clip={next.clip === undefined ? clip : next.clip}
        isPlaying={next.isPlaying ?? isPlaying}
        at={at}
      />
    );
  const seen = (key: string) => {
    const listener = vi.fn();
    store.subscribe(key, listener)();
    return listener.mock.calls[0]?.[0] ?? null;
  };
  return { renderer, at, rerender, seen, store };
}

describe('usePushedWrites', () => {
  it('pushes the sample at the live playhead each frame', async () => {
    const { renderer, at, seen } = await mount();

    at.standAt(0.1);
    await renderer.advanceFrames(1, 0.016);

    expect(seen('a')).toBe(0.1);
    expect(seen('b')).toBeNull();
  });

  it('keeps the place of a held playback when its clip is projected again', async () => {
    const { renderer, rerender, seen, store } = await mount();
    await renderer.advanceFrames(1, 0.016);
    store.set('a', 9);
    await rerender({ clip: timeClip() });
    await renderer.advanceFrames(1, 0.016);
    expect(seen('a')).toBe(9);
  });

  it('draws a held pose once more without time, and lets it go on in the same frame', async () => {
    const { renderer, at, rerender } = await mount();
    await renderer.advanceFrames(1, 0.1);
    at.playback.place.hold();
    const clip = timeClip();
    const sample = vi.spyOn(clip, 'sample');
    clip.isTurning = () => true;
    await rerender({ clip });
    await renderer.advanceFrames(1, 0.1);
    expect(
      sample.mock.calls.map(([, , , { delta, restarts, isRedrawn }]) => [delta, restarts, isRedrawn])
    ).toEqual([
      [0, false, true],
      [0.1, false, undefined],
    ]);
  });

  it('releases a key the clip stops writing', async () => {
    const { renderer, at, seen } = await mount();
    at.standAt(0.5);
    await renderer.advanceFrames(1, 0.016);
    expect(seen('b')).toBe(0.5);

    at.standAt(0.1);
    await renderer.advanceFrames(1, 0.016);

    expect(seen('b')).toBeNull();
  });

  it('releases every key at once when the clip stops', async () => {
    const { renderer, at, rerender, seen } = await mount();
    at.standAt(0.5);
    await renderer.advanceFrames(1, 0.016);

    await rerender({ isPlaying: false });

    expect([seen('a'), seen('b')]).toEqual([null, null]);
  });

  it('releases every key when the clip is deselected', async () => {
    const { renderer, at, rerender, seen } = await mount();
    at.standAt(0.5);
    await renderer.advanceFrames(1, 0.016);

    await rerender({ clip: null });

    expect([seen('a'), seen('b')]).toEqual([null, null]);
  });

  it('samples a new clip again though the playhead has not moved', async () => {
    const { renderer, at, rerender, seen } = await mount();
    at.standAt(0.1);
    await renderer.advanceFrames(1, 0.016);

    await rerender({ clip: { name: 'slide', sample: (_, out) => out.set('c', 7) } });
    await renderer.advanceFrames(1, 0.016);

    expect([seen('a'), seen('c')]).toEqual([null, 7]);
  });

  it('keeps the elapsed step across a natural loop', async () => {
    const at = standingClip(AnimationLoopMode.LINEAR);
    at.play();
    const sample = vi.fn();
    const renderer = await ReactThreeTestRenderer.create(
      <Harness store={newPushStore<number>()} clip={{ name: 'slide', sample }} isPlaying at={at} />
    );
    at.frames(1, 0.9);
    await renderer.advanceFrames(1, 0.9);
    at.frames(1, 0.2);
    await renderer.advanceFrames(1, 0.2);
    expect(sample).toHaveBeenLastCalledWith(expect.closeTo(0.1), expect.any(Map), false, {
      delta: 0.2,
      restarts: false,
    });
  });

  it('samples the return pass of a ping-pong at the clip time, and says the pass runs back', async () => {
    const at = standingClip(AnimationLoopMode.PINGPONG);
    at.play();
    const sample = vi.fn();
    const renderer = await ReactThreeTestRenderer.create(
      <Harness store={newPushStore<number>()} clip={{ name: 'slide', sample }} isPlaying at={at} />
    );

    at.frames(1, 0.4);
    await renderer.advanceFrames(1, 0.016);
    at.frames(1, 0.8);
    await renderer.advanceFrames(1, 0.016);

    expect(sample.mock.calls.map(([time, , isMovingBack]) => [time, isMovingBack])).toEqual([
      [expect.closeTo(0.4), false],
      [expect.closeTo(0.8), true],
    ]);
  });

  it('samples again when the pass turns forward though the clip time stands', async () => {
    const at = standingClip(AnimationLoopMode.PINGPONG);
    at.play();
    const sample = vi.fn();
    const renderer = await ReactThreeTestRenderer.create(
      <Harness store={newPushStore<number>()} clip={{ name: 'slide', sample }} isPlaying at={at} />
    );
    at.frames(1, 1.2);
    await renderer.advanceFrames(1, 0.016);

    at.pause();
    at.frames(1);
    at.play();
    at.frames(1, 0);
    await renderer.advanceFrames(1, 0.016);

    expect(sample.mock.calls.map(([time, , isMovingBack]) => [time, isMovingBack])).toEqual([
      [expect.closeTo(0.8), true],
      [expect.closeTo(0.8), false],
    ]);
  });

  it('samples once while the playhead stands', async () => {
    const at = standingClip();
    const sample = vi.fn((time: number, out: Map<string, number>) => void out.set('a', time));
    const renderer = await ReactThreeTestRenderer.create(
      <Harness store={newPushStore<number>()} clip={{ name: 'slide', sample }} isPlaying at={at} />
    );

    await renderer.advanceFrames(3, 0.016);

    expect(sample).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])(
    'uses the right clock on a paused seek at the same time (runtime=%s)',
    async (isRuntime) => {
      const store = newPushStore<number>();
      const at = standingClip();
      const sample = vi.fn<PushedClip<number>['sample']>();
      const clip = { name: 'slide', sample, advanceHeld: vi.fn() };
      const view = (seeks: number) => (
        <Harness
          store={store}
          clip={clip}
          isPlaying
          paused
          at={at}
          isRuntime={isRuntime}
          timeScale={-2}
          seeks={seeks}
        />
      );
      const renderer = await ReactThreeTestRenderer.create(view(0));
      await renderer.advanceFrames(1, 0.1);
      sample.mock.calls[0]![3].needsFrame = true;
      await renderer.advanceFrames(1, 0);
      await renderer.update(view(1));
      await renderer.advanceFrames(2, 0.25);
      expect(sample.mock.calls.map((call) => call[3])).toEqual([
        { delta: 0, restarts: true, needsFrame: true },
        isRuntime
          ? { delta: 0.25, restarts: false, isCovered: expect.any(Function) }
          : { delta: 0, restarts: true },
      ]);
      expect(clip.advanceHeld).toHaveBeenCalledTimes(2);
      await renderer.unmount();
    }
  );

  async function heldRelay(frames: number) {
    const store = newPushStore<number>();
    const relay = vi.fn();
    store.subscribe('relay', relay);
    const advanceHeld = vi
      .fn<NonNullable<PushedClip<number>['advanceHeld']>>()
      .mockImplementationOnce((publish) => publish('relay', 7))
      .mockImplementationOnce((_, release) => release?.('relay'));
    const clip = { ...timeClip(), advanceHeld };
    const renderer = await ReactThreeTestRenderer.create(
      <Harness store={store} clip={clip} isPlaying at={standingClip()} />
    );
    await renderer.advanceFrames(frames, 0.1);
    const writes = relay.mock.calls.map(([value]) => value);
    await renderer.unmount();
    return { writes, total: relay.mock.calls.length };
  }

  it('publishes a relay on the first held frame', async () => {
    const { writes } = await heldRelay(2);
    expect(writes).toEqual([7]);
  });

  it('releases a held relay once before unmount', async () => {
    const { writes, total } = await heldRelay(3);
    expect(writes).toEqual([7, null]);
    expect(total).toBe(2);
  });

  it('holds a pending step through a pause and stops sampling when the reader settles', async () => {
    const at = standingClip();
    const store = newPushStore<number>();
    const deltas: number[] = [];
    const clip: PushedClip<number> = {
      name: 'slide',
      sample(_time, _out, _back, step) {
        deltas.push(step.delta);
        if (deltas.length < 3) step.needsFrame = true;
      },
    };
    const view = (paused: boolean) => <Harness store={store} clip={clip} isPlaying paused={paused} at={at} />;
    const renderer = await ReactThreeTestRenderer.create(view(false));
    await renderer.advanceFrames(1, 0.1);
    await renderer.update(view(true));
    await renderer.advanceFrames(2, 0.2);
    await renderer.update(view(false));
    await renderer.advanceFrames(4, 0.3);
    expect(deltas).toEqual([0, 0.3, 0.3]);
  });

  it('releases every key on unmount', async () => {
    const store = newPushStore<number>();
    const at = standingClip();
    const renderer = await ReactThreeTestRenderer.create(
      <Harness store={store} clip={timeClip()} isPlaying at={at} />
    );
    at.standAt(0.5);
    await renderer.advanceFrames(1, 0.016);

    await renderer.unmount();

    const listener = vi.fn();
    store.subscribe('a', listener);
    expect(listener).not.toHaveBeenCalled();
  });

  it('renders a reader of the pushed value before the frame that pushes it draws', async () => {
    const store = newPushStore<number>();
    const at = standingClip();
    const drawn: string[] = [];
    function Reader() {
      const a = usePushedFold<number, number | null>(store, ['a'], (_, __, value) => value, null);
      const mesh = useRef<THREE.Mesh>(null);
      useFrame(() => drawn.push(mesh.current!.name), 1);
      return <mesh ref={mesh} name={`a ${a}`} />;
    }
    const renderer = await ReactThreeTestRenderer.create(
      <>
        <Harness store={store} clip={timeClip()} isPlaying at={at} />
        <Reader />
      </>
    );

    at.standAt(0.1);
    await renderer.advanceFrames(1, 0.016);
    at.standAt(0.2);
    await renderer.advanceFrames(1, 0.016);

    expect(drawn).toEqual(['a 0.1', 'a 0.2']);
  });
});

it('scales only elapsed frames and restarts on a scrub, release or switch', async () => {
  const store = newPushStore<number>();
  const at = standingClip();
  const sample = vi.fn();
  const clip = { name: 'slide', sample };
  const view = (isPlaying: boolean, paused = false, selected = clip, seeks = 0) => (
    <Harness
      store={store}
      clip={selected}
      isPlaying={isPlaying}
      paused={paused}
      at={at}
      timeScale={2}
      seeks={seeks}
    />
  );
  const renderer = await ReactThreeTestRenderer.create(view(true));
  const advance = async (time: number) => {
    at.standAt(time);
    await renderer.advanceFrames(1, 0.125);
  };
  await advance(0);
  await advance(0.1);
  await renderer.update(view(true, true));
  await advance(0.1);
  expect(sample).toHaveBeenCalledTimes(2);
  await renderer.update(view(true, true, clip, 1));
  await advance(0.5);
  await renderer.update(view(false));
  await renderer.update(view(true));
  await advance(0.5);
  await renderer.update(view(true, false, { ...clip }));
  await advance(0.5);
  const start = { delta: 0, restarts: true };
  expect(sample.mock.calls.map((call) => call[3])).toEqual([
    start,
    { delta: 0.25, restarts: false },
    start,
    start,
    start,
  ]);
});
