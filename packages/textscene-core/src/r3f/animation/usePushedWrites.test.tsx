/**
 * The driver hook of the AnimationPlayer: it pushes what a clip samples at the live playhead, and
 * releases every key it wrote once the clip stops, is switched away or unmounts.
 */
import { useRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import type { PushStore } from '../contexts/pushStore';
import { newPushStore } from '../contexts/pushStore.testkit';
import { startForwardPass } from './actionHelpers';
import { usePushedWrites, type PushedClip } from './usePushedWrites';
import { useFrame } from '@react-three/fiber';
import { usePushedFold } from '../contexts/pushStore';

/** A mixer playing a 1 s clip named `name`, with the action ready at time 0. */
function actionsFor(name: string): Map<string, THREE.AnimationAction> {
  const mixer = new THREE.AnimationMixer(new THREE.Object3D());
  const action = mixer.clipAction(new THREE.AnimationClip(name, 1, []));
  action.play();
  return new Map([[name, action]]);
}

/** A clip that writes the playhead to `a`, and to `b` once the playhead passes 0.25. */
function clipNamed(name: string): PushedClip<number> {
  return {
    name,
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
  actions: Map<string, THREE.AnimationAction>;
}) {
  const actionsRef = useRef(props.actions);
  actionsRef.current = props.actions;
  usePushedWrites(
    props.store,
    props.clip,
    !props.isPlaying ? 'stopped' : props.paused ? 'paused' : 'playing',
    actionsRef,
    { playbackSpeed: props.timeScale ?? 1, seeks: props.seeks ?? 0, isRuntime: props.isRuntime ?? false }
  );
  return null;
}

async function mount(isPlaying = true) {
  const store = newPushStore<number>();
  const actions = actionsFor('clip');
  const clip = clipNamed('clip');
  const renderer = await ReactThreeTestRenderer.create(
    <Harness store={store} clip={clip} isPlaying={isPlaying} actions={actions} />
  );
  const rerender = (next: { clip?: PushedClip<number> | null; isPlaying?: boolean }) =>
    renderer.update(
      <Harness
        store={store}
        clip={next.clip === undefined ? clip : next.clip}
        isPlaying={next.isPlaying ?? isPlaying}
        actions={actions}
      />
    );
  const seen = (key: string) => {
    const listener = vi.fn();
    store.subscribe(key, listener)();
    return listener.mock.calls[0]?.[0] ?? null;
  };
  return { renderer, actions, rerender, seen };
}

describe('usePushedWrites', () => {
  it('pushes the sample at the live playhead each frame', async () => {
    const { renderer, actions, seen } = await mount();

    actions.get('clip')!.time = 0.1;
    await renderer.advanceFrames(1, 0.016);

    expect(seen('a')).toBe(0.1);
    expect(seen('b')).toBeNull();
  });

  it('releases a key the clip stops writing', async () => {
    const { renderer, actions, seen } = await mount();
    actions.get('clip')!.time = 0.5;
    await renderer.advanceFrames(1, 0.016);
    expect(seen('b')).toBe(0.5);

    actions.get('clip')!.time = 0.1;
    await renderer.advanceFrames(1, 0.016);

    expect(seen('b')).toBeNull();
  });

  it('releases every key at once when the clip stops', async () => {
    const { renderer, actions, rerender, seen } = await mount();
    actions.get('clip')!.time = 0.5;
    await renderer.advanceFrames(1, 0.016);

    await rerender({ isPlaying: false });

    expect([seen('a'), seen('b')]).toEqual([null, null]);
  });

  it('releases every key when the clip is deselected', async () => {
    const { renderer, actions, rerender, seen } = await mount();
    actions.get('clip')!.time = 0.5;
    await renderer.advanceFrames(1, 0.016);

    await rerender({ clip: null });

    expect([seen('a'), seen('b')]).toEqual([null, null]);
  });

  it('samples a new clip again though the playhead has not moved', async () => {
    const { renderer, actions, rerender, seen } = await mount();
    actions.get('clip')!.time = 0.1;
    await renderer.advanceFrames(1, 0.016);

    await rerender({ clip: { name: 'clip', sample: (_, out) => out.set('c', 7) } });
    await renderer.advanceFrames(1, 0.016);

    expect([seen('a'), seen('c')]).toEqual([null, 7]);
  });

  it('keeps the elapsed step across a natural loop', async () => {
    const actions = actionsFor('clip');
    const action = actions.get('clip')!;
    action.setLoop(THREE.LoopRepeat, Infinity);
    const sample = vi.fn();
    const renderer = await ReactThreeTestRenderer.create(
      <Harness store={newPushStore<number>()} clip={{ name: 'clip', sample }} isPlaying actions={actions} />
    );
    action.getMixer().update(0.9);
    await renderer.advanceFrames(1, 0.9);
    action.getMixer().update(0.2);
    await renderer.advanceFrames(1, 0.2);
    expect(sample).toHaveBeenLastCalledWith(expect.closeTo(0.1), expect.any(Map), false, {
      delta: 0.2,
      restarts: false,
    });
  });

  it('samples the return pass of a ping-pong at the clip time, and says the pass runs back', async () => {
    const actions = actionsFor('clip');
    const action = actions.get('clip')!;
    action.setLoop(THREE.LoopPingPong, Infinity);
    const sample = vi.fn();
    const renderer = await ReactThreeTestRenderer.create(
      <Harness store={newPushStore<number>()} clip={{ name: 'clip', sample }} isPlaying actions={actions} />
    );

    action.getMixer().update(0.4);
    await renderer.advanceFrames(1, 0.016);
    action.getMixer().update(0.8);
    await renderer.advanceFrames(1, 0.016);

    expect(sample.mock.calls.map(([time, , isMovingBack]) => [time, isMovingBack])).toEqual([
      [expect.closeTo(0.4), false],
      [expect.closeTo(0.8), true],
    ]);
  });

  it('samples again when the pass turns forward though the clip time stands', async () => {
    const actions = actionsFor('clip');
    const action = actions.get('clip')!;
    action.setLoop(THREE.LoopPingPong, Infinity);
    const sample = vi.fn();
    const renderer = await ReactThreeTestRenderer.create(
      <Harness store={newPushStore<number>()} clip={{ name: 'clip', sample }} isPlaying actions={actions} />
    );
    action.getMixer().update(1.2);
    await renderer.advanceFrames(1, 0.016);

    startForwardPass(action);
    await renderer.advanceFrames(1, 0.016);

    expect(sample.mock.calls.map(([time, , isMovingBack]) => [time, isMovingBack])).toEqual([
      [expect.closeTo(0.8), true],
      [expect.closeTo(0.8), false],
    ]);
  });

  it('samples once while the playhead stands', async () => {
    const actions = actionsFor('clip');
    const sample = vi.fn((time: number, out: Map<string, number>) => void out.set('a', time));
    const renderer = await ReactThreeTestRenderer.create(
      <Harness store={newPushStore<number>()} clip={{ name: 'clip', sample }} isPlaying actions={actions} />
    );

    await renderer.advanceFrames(3, 0.016);

    expect(sample).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])(
    'uses the right clock on a paused seek at the same time (runtime=%s)',
    async (isRuntime) => {
      const store = newPushStore<number>();
      const actions = actionsFor('clip');
      const sample = vi.fn<PushedClip<number>['sample']>();
      const clip = { name: 'clip', sample, advanceHeld: vi.fn() };
      const view = (seeks: number) => (
        <Harness
          store={store}
          clip={clip}
          isPlaying
          paused
          actions={actions}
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
        isRuntime ? { delta: 0.25, restarts: false } : { delta: 0, restarts: true },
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
    const clip = { ...clipNamed('clip'), advanceHeld };
    const renderer = await ReactThreeTestRenderer.create(
      <Harness store={store} clip={clip} isPlaying actions={actionsFor('clip')} />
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
    const actions = actionsFor('clip');
    const store = newPushStore<number>();
    const deltas: number[] = [];
    const clip: PushedClip<number> = {
      name: 'clip',
      sample(_time, _out, _back, step) {
        deltas.push(step.delta);
        if (deltas.length < 3) step.needsFrame = true;
      },
    };
    const view = (paused: boolean) => (
      <Harness store={store} clip={clip} isPlaying paused={paused} actions={actions} />
    );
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
    const actions = actionsFor('clip');
    const renderer = await ReactThreeTestRenderer.create(
      <Harness store={store} clip={clipNamed('clip')} isPlaying actions={actions} />
    );
    actions.get('clip')!.time = 0.5;
    await renderer.advanceFrames(1, 0.016);

    await renderer.unmount();

    const listener = vi.fn();
    store.subscribe('a', listener);
    expect(listener).not.toHaveBeenCalled();
  });

  it('renders a reader of the pushed value before the frame that pushes it draws', async () => {
    const store = newPushStore<number>();
    const actions = actionsFor('clip');
    const drawn: string[] = [];
    function Reader() {
      const a = usePushedFold<number, number | null>(store, ['a'], (_, __, value) => value, null);
      const mesh = useRef<THREE.Mesh>(null);
      useFrame(() => drawn.push(mesh.current!.name), 1);
      return <mesh ref={mesh} name={`a ${a}`} />;
    }
    const renderer = await ReactThreeTestRenderer.create(
      <>
        <Harness store={store} clip={clipNamed('clip')} isPlaying actions={actions} />
        <Reader />
      </>
    );

    actions.get('clip')!.time = 0.1;
    await renderer.advanceFrames(1, 0.016);
    actions.get('clip')!.time = 0.2;
    await renderer.advanceFrames(1, 0.016);

    expect(drawn).toEqual(['a 0.1', 'a 0.2']);
  });
});

it('scales only elapsed frames and restarts on a scrub, release or switch', async () => {
  const store = newPushStore<number>();
  const actions = actionsFor('clip');
  const sample = vi.fn();
  const clip = { name: 'clip', sample };
  const view = (isPlaying: boolean, paused = false, selected = clip, seeks = 0) => (
    <Harness
      store={store}
      clip={selected}
      isPlaying={isPlaying}
      paused={paused}
      actions={actions}
      timeScale={2}
      seeks={seeks}
    />
  );
  const renderer = await ReactThreeTestRenderer.create(view(true));
  const advance = async (time: number) => {
    actions.get('clip')!.time = time;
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
