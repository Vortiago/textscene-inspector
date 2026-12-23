import { act, useRef, type ReactNode } from 'react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { useFrame } from '@react-three/fiber';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { TscnSceneContents } from '../SceneContents';
import { TscnSceneProvider } from '../TscnSceneProvider';
import { openScene } from '../../scene/openScene';
import { variant } from '../../scene/variant';
import { settleLoads } from '../testing/settleLoads';
import { settleLazyImports } from '../../testing/lazyImports';
import { r3fStateProbe } from '../testing/R3FStateProbe';
import { createPendingProbe } from '../../resources/testing/pendingProbe';
import { CanvasViewReport } from '../viewStatus/CanvasViewReport';
import { ViewStatusProvider } from '../viewStatus/ViewStatusContext';
import { createViewStatusStore } from '../viewStatus/viewStatus';
import { isReflectionProbe } from './reflectionProbeObject';
import '../nodes';

const bakes = vi.hoisted(() => ({ count: 0 }));

vi.mock('../../shaders/sky/radiance/skyLayers', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../shaders/sky/radiance/skyLayers')>();
  return {
    ...original,
    bakeAtlasLayers: (...args: Parameters<typeof original.bakeAtlasLayers>) => {
      bakes.count++;
      original.bakeAtlasLayers(...args);
    },
  };
});

const PROBE_COUNT = 30;
/** More than the settle of a load and one capture a probe take. */
const MAX_FRAMES = 100;

const probeNode = (index: number) => `[node name="Probe${index}" type="ReflectionProbe" parent="."]\n`;

const SOURCE = `[gd_scene format=3]

[node name="Main" type="Node3D"]

[node name="Marker" type="Marker3D" parent="."]

${Array.from({ length: PROBE_COUNT }, (_, index) => probeNode(index)).join('\n')}`;

/** Moves the probes in its first frame, after they capture in it, as a player that mounts later does. */
function ProbeMover(): null {
  const hasMoved = useRef(false);
  useFrame(({ scene }) => {
    if (hasMoved.current) return;
    hasMoved.current = true;
    scene.traverse((object) => {
      if (isReflectionProbe(object)) object.position.set(-5, 0, 0);
    });
  });
  return null;
}

/** A view of `SOURCE` whose every probe has captured. */
async function capturedView() {
  const status = createViewStatusStore();
  const scene = openScene({ source: SOURCE, provider: { loadResource: async () => null } });
  const { Probe, state } = r3fStateProbe();
  const view = createPendingProbe();
  const viewWith = (extra: ReactNode) => (
    <TscnSceneProvider scene={scene}>
      <ViewStatusProvider store={status}>
        <Probe />
        <view.Probe />
        <TscnSceneContents />
        <CanvasViewReport />
        {extra}
      </ViewStatusProvider>
    </TscnSceneProvider>
  );
  const renderer = await ReactThreeTestRenderer.create(viewWith(null));
  onTestFinished(() => renderer.unmount());
  await settleLoads();
  await act(settleLazyImports);
  // Whole frames, the render and its after effects included, which `advanceFrames` does not run.
  const drawFrame = () => act(async () => state().advance(state().clock.elapsedTime + 1 / 60));
  await drawUntil(drawFrame, () => status.settled() !== null && !status.isConverging());
  return {
    status,
    scene,
    work: view.work,
    drawFrame,
    mount: (extra: ReactNode) => renderer.update(viewWith(extra)),
  };
}

type CapturedView = Awaited<ReturnType<typeof capturedView>>;

async function drawUntil(drawFrame: () => Promise<void>, isDone: () => boolean): Promise<void> {
  for (let frame = 0; frame < MAX_FRAMES && !isDone(); frame++) await drawFrame();
  expect(isDone()).toBe(true);
}

/** The bakes the probes drew before a capture asked for in the first settled frame after `change`. */
async function bakesBeforeCapture(
  { status, drawFrame }: CapturedView,
  change: () => unknown
): Promise<number> {
  bakes.count = 0;
  await act(async () => void (await change()));
  await drawUntil(drawFrame, () => status.settled() !== null);
  let bakesRead: number | null = null;
  void status.captureImage().then(() => (bakesRead = bakes.count));
  await drawUntil(drawFrame, () => bakesRead !== null);
  return bakesRead!;
}

describe('a view whose probes capture again', () => {
  it('gives a capture asked for once a load ends the reflections of every probe', async () => {
    const view = await capturedView();
    const endLoad = view.work().resources.begin();
    await view.drawFrame();

    expect(await bakesBeforeCapture(view, endLoad)).toBe(PROBE_COUNT);
  });

  it('gives a capture asked for after an edit that moves three probes their new reflections', async () => {
    const view = await capturedView();
    const move = () =>
      Promise.all(
        ['Probe0', 'Probe1', 'Probe2'].map((path) =>
          view.scene.getNode(path).set('position', variant('Vector3(-5, 0, 0)'))
        )
      );

    expect(await bakesBeforeCapture(view, move)).toBe(3);
  });

  it('is converging after a frame that moves its probes once they have captured', async () => {
    const view = await capturedView();
    await view.mount(<ProbeMover />);
    await view.drawFrame();

    expect(view.status.isConverging()).toBe(true);
    await drawUntil(view.drawFrame, () => !view.status.isConverging());
  });

  it('is final after an edit that no probe captures again (edge case)', async () => {
    const view = await capturedView();
    const move = () => view.scene.getNode('Marker').set('position', variant('Vector3(-5, 0, 0)'));

    expect(await bakesBeforeCapture(view, move)).toBe(0);
  });
});
