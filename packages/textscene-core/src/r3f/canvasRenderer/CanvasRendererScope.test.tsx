import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { CanvasRendererScope } from './CanvasRendererScope';
import { r3fStateProbe } from '../testing/R3FStateProbe';
import { hasShadowPass } from '../testing/shadowPassMark';
import { canvasShaderTime } from '../shaderTime/canvasShaderTime';
import { RunningGameScope } from '../contexts/EditorHintContext';
import { ProvidedAnimationTransport, type AnimationTransport } from '../contexts/AnimationTransportContext';

const IGNORED = () => {};

const STOPPED_PLAYER: AnimationTransport = {
  activePath: 'Main/AnimationPlayer',
  setActivePath: IGNORED,
  clips: ['slide'],
  selectedClip: 'slide',
  autoplayClip: null,
  hasPlayer: true,
  playState: 'stopped',
  time: 0,
  seeks: 0,
  duration: 2,
  playbackSpeed: 1,
  setPlaybackSpeed: IGNORED,
  loopOverride: 'auto',
  setLoopOverride: IGNORED,
  registerPlayer: () => IGNORED,
  play: IGNORED,
  pause: IGNORED,
  stop: IGNORED,
  seek: IGNORED,
  selectClip: IGNORED,
  reportTime: IGNORED,
};

describe('CanvasRendererScope', () => {
  it('installs the shadow pass on its renderer', async () => {
    const { Probe, state } = r3fStateProbe();

    await ReactThreeTestRenderer.create(
      <CanvasRendererScope>
        <Probe />
      </CanvasRendererScope>
    );

    expect(hasShadowPass(state().gl)).toBe(true);
  });

  it('wraps the shadow pass once when it mounts again', async () => {
    const { Probe, state } = r3fStateProbe();
    const rendered = await ReactThreeTestRenderer.create(
      <CanvasRendererScope key="a">
        <Probe />
      </CanvasRendererScope>
    );
    const wrapped = state().gl.shadowMap.render;

    await rendered.update(
      <CanvasRendererScope key="b">
        <Probe />
      </CanvasRendererScope>
    );

    expect(state().gl.shadowMap.render).toBe(wrapped);
  });

  it('mounts its children', async () => {
    const rendered = await ReactThreeTestRenderer.create(
      <CanvasRendererScope>
        <mesh name="drawn" />
      </CanvasRendererScope>
    );

    expect(rendered.scene.findAllByProps({ name: 'drawn' })).toHaveLength(1);
  });

  it('advances the shader TIME of its renderer each frame in a running game, with no sky in the scene', async () => {
    const { Probe, state } = r3fStateProbe();
    const rendered = await ReactThreeTestRenderer.create(
      <RunningGameScope>
        <CanvasRendererScope>
          <Probe />
        </CanvasRendererScope>
      </RunningGameScope>
    );

    await rendered.advanceFrames(3, 0.5);

    expect(canvasShaderTime(state().gl).time).toBeGreaterThan(0);
  });

  it('advances the shader TIME in a running game while the Animation controls stand stopped', async () => {
    const { Probe, state } = r3fStateProbe();
    const rendered = await ReactThreeTestRenderer.create(
      <RunningGameScope>
        <ProvidedAnimationTransport transport={STOPPED_PLAYER}>
          <CanvasRendererScope>
            <Probe />
          </CanvasRendererScope>
        </ProvidedAnimationTransport>
      </RunningGameScope>
    );

    await rendered.advanceFrames(3, 0.5);

    expect(canvasShaderTime(state().gl).time).toBeGreaterThan(0);
  });

  it('holds the shader TIME still in an editor view with no Animation controls', async () => {
    const { Probe, state } = r3fStateProbe();
    const rendered = await ReactThreeTestRenderer.create(
      <CanvasRendererScope>
        <Probe />
      </CanvasRendererScope>
    );

    await rendered.advanceFrames(3, 0.5);

    expect(canvasShaderTime(state().gl).time).toBe(0);
  });

  it('advances the shader TIME in an editor view while the Animation controls play', async () => {
    const { Probe, state } = r3fStateProbe();
    const rendered = await ReactThreeTestRenderer.create(
      <ProvidedAnimationTransport transport={{ ...STOPPED_PLAYER, playState: 'playing' }}>
        <CanvasRendererScope>
          <Probe />
        </CanvasRendererScope>
      </ProvidedAnimationTransport>
    );

    await rendered.advanceFrames(3, 0.5);

    expect(canvasShaderTime(state().gl).time).toBeGreaterThan(0);
  });
});
