import { afterEach, describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { CanvasRendererScope } from './CanvasRendererScope';
import { r3fStateProbe } from '../testing/R3FStateProbe';
import { hasShadowPass } from '../testing/shadowPassMark';
import { canvasShaderTime, pinShaderTime } from '../shaderTime/canvasShaderTime';
import type { ReactNode } from 'react';
import { RunningGameScope } from '../contexts/EditorHintContext';
import { ViewShowProvider } from '../viewShow/ViewShowContext';
import { ProvidedAnimationTransport, type AnimationTransport } from '../contexts/AnimationTransportContext';
import { transportWithNoControls } from '../contexts/animationTransport.testkit';

const PLAYING_PLAYER: AnimationTransport = {
  ...transportWithNoControls(),
  hasPlayer: true,
  playState: 'playing',
};

/** The renderer's `TIME` after three half-second frames of a scope mounted inside `wrap`. */
async function shaderTimeAfterFrames(wrap: (scope: ReactNode) => ReactNode): Promise<number> {
  const { Probe, state } = r3fStateProbe();
  const rendered = await ReactThreeTestRenderer.create(
    <>
      {wrap(
        <CanvasRendererScope>
          <Probe />
        </CanvasRendererScope>
      )}
    </>
  );
  await rendered.advanceFrames(3, 0.5);
  return canvasShaderTime(state().gl).time;
}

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

  it('advances the shader TIME in a running game while Play shaders is off', async () => {
    const time = await shaderTimeAfterFrames((scope) => (
      <RunningGameScope>
        <ViewShowProvider show={{ playShaders: false }}>{scope}</ViewShowProvider>
      </RunningGameScope>
    ));

    expect(time).toBeGreaterThan(0);
  });

  it('advances the shader TIME by default, as a renderer page with no Display menu draws it', async () => {
    expect(await shaderTimeAfterFrames((scope) => scope)).toBeGreaterThan(0);
  });

  it('holds the shader TIME at 0 in an editor view while Play shaders is off', async () => {
    const time = await shaderTimeAfterFrames((scope) => (
      <ViewShowProvider show={{ playShaders: false }}>{scope}</ViewShowProvider>
    ));

    expect(time).toBe(0);
  });

  it('holds the shader TIME in an editor view while the Animation controls play', async () => {
    const time = await shaderTimeAfterFrames((scope) => (
      <ViewShowProvider show={{ playShaders: false }}>
        <ProvidedAnimationTransport transport={PLAYING_PLAYER}>{scope}</ProvidedAnimationTransport>
      </ViewShowProvider>
    ));

    expect(time).toBe(0);
  });

  describe('with the shader TIME pinned, as a capture pins it', () => {
    afterEach(() => pinShaderTime(null));

    it('draws the pinned TIME while Play shaders is off', async () => {
      pinShaderTime(0.75);
      const time = await shaderTimeAfterFrames((scope) => (
        <ViewShowProvider show={{ playShaders: false }}>{scope}</ViewShowProvider>
      ));

      expect(time).toBe(0.75);
    });

    it('draws the pinned TIME in a running game', async () => {
      pinShaderTime(0.75);

      expect(await shaderTimeAfterFrames((scope) => <RunningGameScope>{scope}</RunningGameScope>)).toBe(0.75);
    });
  });
});
