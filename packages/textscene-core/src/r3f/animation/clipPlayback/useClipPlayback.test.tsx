import { describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { AnimationLoopMode } from '../../../godot/scene/animation';
import { TscnParser } from '../../../parser/TscnParser';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { AnimatedValueProvider, useOnMixerPose } from '../../contexts/AnimatedValueContext';
import type { PlayState } from '../../contexts/AnimationTransportContext';
import { flushedAt } from '../../writeOrder';
import type { ClipRig } from './clipBinding';
import type { ClipPlayback, PlaybackTransport } from './clipPlayback';
import type { PlaybackClass } from './clipPlayhead';
import { alone, AUTHORED_X, slidingBody } from './clipPlayback.testkit';
import { useClipPlayback } from './useClipPlayback';

const PROGRAM = alone('slide');
const EMPTY_SCENE = new TscnParser().parse('[gd_scene format=3]\n');

function transportThat(playState: PlayState): PlaybackTransport {
  return {
    playState,
    time: 0,
    seeks: 0,
    plays: 0,
    stopSeek: 0,
    playbackSpeed: 1,
    loopOverride: 'auto',
    reportTime: () => {},
  };
}
const PLAYING = transportThat('playing');

interface DriverProps {
  playsAs?: PlaybackClass;
  rig: ClipRig | null;
  transport: PlaybackTransport | null;
}

async function mountDriver(first: DriverProps) {
  const fake = createFakeResourceLoader();
  const onPose = vi.fn();
  let playback: Pick<ClipPlayback, 'playheadOf'>;
  function Driver({ playsAs = 'AnimationPlayer', rig, transport }: DriverProps) {
    playback = useClipPlayback(playsAs, rig, { transport, program: PROGRAM });
    useOnMixerPose(onPose);
    return null;
  }
  const treeOf = (props: DriverProps) => (
    <ResourceLoaderProvider loader={fake.loader}>
      <AnimatedValueProvider>
        <Driver {...props} />
      </AnimatedValueProvider>
    </ResourceLoaderProvider>
  );
  const renderer = await ReactThreeTestRenderer.create(treeOf(first));
  return {
    onPose,
    update: (props: DriverProps) => renderer.update(treeOf(props)),
    unmount: () => renderer.unmount(),
    frames: (count: number) => ReactThreeTestRenderer.act(async () => renderer.advanceFrames(count, 0.1)),
    load: () => ReactThreeTestRenderer.act(async () => fake.scenes._resolve('res://late.tscn', EMPTY_SCENE)),
    time: () => playback.playheadOf('slide')?.time ?? null,
  };
}

function slidingRig() {
  const { body, rigOf } = slidingBody(AnimationLoopMode.LINEAR);
  const rig = rigOf(['slide']);
  const bind = vi.fn(rig.bind);
  return { body, bind, rig: { ...rig, bind } };
}

describe('useClipPlayback', () => {
  it('plays its clips each frame, and announces the pose to the view', async () => {
    const { body, rig } = slidingRig();
    const driver = await mountDriver({ rig, transport: PLAYING });
    await driver.frames(3);
    expect(body.position.x).toBeCloseTo(3);
    expect(driver.time()).toBeCloseTo(0.3);
    expect(driver.onPose).toHaveBeenLastCalledWith(new Set([body.uuid]));
  });

  it('binds nothing while no transport drives it', async () => {
    const { body, bind, rig } = slidingRig();
    const driver = await mountDriver({ rig, transport: null });
    await driver.frames(1);
    expect(bind).not.toHaveBeenCalled();
    expect(body.position.x).toBe(AUTHORED_X);
  });

  it('restores the authored pose on an unmount', async () => {
    const { body, rig } = slidingRig();
    const driver = await mountDriver({ rig, transport: PLAYING });
    await driver.frames(3);
    await driver.unmount();
    expect(body.position.x).toBe(AUTHORED_X);
  });

  it('goes on from its playhead when its rig is replaced', async () => {
    const { rig } = slidingRig();
    const next = slidingRig();
    const driver = await mountDriver({ rig, transport: PLAYING });
    await driver.frames(3);
    await driver.update({ rig: next.rig, transport: PLAYING });
    await driver.frames(1);
    expect(next.body.position.x).toBeCloseTo(4);
  });

  it('binds again, and goes on, when a load leaves its binding stale', async () => {
    const { rigOf } = slidingBody(AnimationLoopMode.LINEAR);
    const { object, bind: bindSlide } = rigOf(['slide']);
    let isStale = false;
    const bind = vi.fn(() => ({ ...bindSlide(), isStale: () => isStale }));
    const rig = { object, bind };
    const driver = await mountDriver({ rig, transport: PLAYING });
    await driver.frames(3);
    await driver.load();
    expect(bind).toHaveBeenCalledTimes(1);
    isStale = true;
    await driver.load();
    expect(bind).toHaveBeenCalledTimes(2);
    await driver.frames(1);
    expect(driver.time()).toBeCloseTo(0.4);
  });

  it.each(['AnimationPlayer', 'AnimationTree'] as const)(
    'starts at 0 when its transport leaves and comes back between two frames: %s',
    async (playsAs) => {
      const { body, rig } = slidingRig();
      const driver = await mountDriver({ playsAs, rig, transport: PLAYING });
      await driver.frames(3);
      await driver.update({ playsAs, rig, transport: null });
      await driver.update({ playsAs, rig, transport: PLAYING });
      await driver.frames(1);
      expect(body.position.x).toBeCloseTo(1);
    }
  );
});

describe('a player that moves its clip for the first time', () => {
  async function mountPlayers(...first: [name: string, playState: PlayState][]) {
    const playing = new Map<string, Pick<ClipPlayback, 'place'>>();
    const { rig } = slidingRig();
    function Player({ name, playState }: { name: string; playState: PlayState }) {
      playing.set(
        name,
        useClipPlayback('AnimationPlayer', rig, { transport: transportThat(playState), program: PROGRAM })
      );
      return null;
    }
    const treeOf = (players: typeof first) => (
      <ResourceLoaderProvider loader={createFakeResourceLoader().loader}>
        <AnimatedValueProvider>
          {players.map(([name, playState]) => (
            <Player key={name} name={name} playState={playState} />
          ))}
        </AnimatedValueProvider>
      </ResourceLoaderProvider>
    );
    const renderer = await ReactThreeTestRenderer.create(treeOf(first));
    return {
      placeOf: (name: string) => playing.get(name)!.place.writtenAt,
      update: (...players: typeof first) => renderer.update(treeOf(players)),
      frame: () => ReactThreeTestRenderer.act(async () => renderer.advanceFrames(1, 0.1)),
    };
  }

  it.each([
    ['stood still until now', 'late'],
    ['mounts as an earlier one unmounts', 'gone'],
  ])('goes over the relays of the frame before, where it %s', async (_what, before) => {
    const { placeOf, update, frame } = await mountPlayers([before, 'stopped'], ['other', 'playing']);
    for (let count = 0; count < 3; count++) await frame();
    const lastRelay = flushedAt(placeOf('other'));
    await update(['late', 'playing'], ['other', 'playing']);
    await frame();
    expect(placeOf('late')).toBeGreaterThan(lastRelay);
  });
});
