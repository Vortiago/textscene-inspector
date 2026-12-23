/**
 * The probe holder tells its scene's probes how much is still on its way, so none bakes a capture
 * that a later load changes. A scene font is on its way until its metrics settle, or a probe bakes
 * the text in the bundled default font.
 */

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { ResourceLoader } from '../../resources/ResourceLoader';
import { ResourceLoaderProvider } from '../../resources/ResourceLoaderContext';
import { createPendingProbe } from '../../resources/testing/pendingProbe';
import type { ViewWork } from '../../resources/viewWork';
import { sceneHoldsReflectionProbes, useSceneProbes } from './useSceneProbes';
import { ViewportDescriptionProvider } from '../viewportRender/viewportDescriptionContext';
import { rootViewportDescription } from '../viewportRender/viewportDescription';
import type { ProbeFrame } from './sceneProbes';
import { takeConvergingFrame } from '../viewStatus/awaitedWork';
import { r3fStateProbe } from '../testing/R3FStateProbe';

const updates = vi.hoisted(() => [] as number[]);
const frames = vi.hoisted(() => [] as ProbeFrame[]);
const captures = vi.hoisted(() => ({ isStale: false }));
/** Whether the mocked probes hold a probe. A test that needs one sets it, and `afterEach` clears it. */
const probes = vi.hoisted(() => ({ areHeld: false }));

vi.mock('./sceneProbes', () => ({
  SceneProbes: class {
    update(pendingResources: number, frame: ProbeFrame): boolean {
      updates.push(pendingResources);
      frames.push(frame);
      return captures.isStale;
    }
    hasUncapturedProbe(): boolean {
      return false;
    }
    holdsProbes(): boolean {
      return probes.areHeld;
    }
    dispose(): void {}
  },
}));

function Holder() {
  useSceneProbes();
  return null;
}

// A cold import of the probe bake and the node shaders outlasts the 1 s of `vi.waitFor` on a busy CPU.
beforeAll(async () => {
  await Promise.all([
    import('../../shaders/sky/radiance/skyLayers.js'),
    import('../../shaders/nodesHandler.js'),
  ]);
});

/** A holder in a view of its own, after its probe bake and nodes handler have loaded. */
async function readyHolder() {
  const { Probe, work } = createPendingProbe();
  const renderer = await ReactThreeTestRenderer.create(
    <ResourceLoaderProvider loader={new ResourceLoader()}>
      <Probe />
      <Holder />
    </ResourceLoaderProvider>
  );
  await vi.waitFor(async () => {
    await renderer.advanceFrames(1, 16);
    expect(frames.at(-1)?.bakeAtlasLayers).toBeTypeOf('function');
  });
  return { renderer, work };
}

/** The pending count the probes hear in one frame, after `startWork` starts work in the view. */
async function pendingSeenInOneFrame(startWork: (work: ViewWork) => void = () => {}): Promise<number> {
  const { renderer, work } = await readyHolder();
  startWork(work());
  updates.length = 0;
  await renderer.advanceFrames(1, 16);
  const seen = updates.at(-1);
  await renderer.unmount();
  return seen ?? Number.NaN;
}

const ends: Array<() => void> = [];
afterEach(() => {
  ends.splice(0).forEach((end) => end());
  probes.areHeld = false;
});

describe('useSceneProbes', () => {
  it('reports nothing pending once no work is in flight', async () => {
    expect(await pendingSeenInOneFrame()).toBe(0);
  });

  it('reports a scene font load as pending, so a probe does not bake the fallback text', async () => {
    expect(await pendingSeenInOneFrame((work) => ends.push(work.fonts.begin()))).toBe(1);
  });

  it("filters with Godot's default low-quality taps in a project that sets none", async () => {
    const renderer = await ReactThreeTestRenderer.create(<Holder />);
    frames.length = 0;
    await renderer.advanceFrames(1, 16);
    await renderer.unmount();

    expect(frames.at(-1)?.fastFilterQuality).toBe('low');
  });

  it('reports a texture build as pending', async () => {
    expect(await pendingSeenInOneFrame((work) => ends.push(work.textures.begin()))).toBe(1);
  });
});

describe('a frame that captures a probe again', () => {
  afterEach(() => void (captures.isStale = false));

  /** Whether one frame is converging, when the probes capture in it or not. */
  async function isConvergingFrame(isStale: boolean): Promise<boolean> {
    const { Probe, state } = r3fStateProbe();
    const renderer = await ReactThreeTestRenderer.create(
      <>
        <Probe />
        <Holder />
      </>
    );
    captures.isStale = isStale;
    await renderer.advanceFrames(1, 16);
    const isConverging = takeConvergingFrame(state().gl);
    await renderer.unmount();
    return isConverging;
  }

  it('is converging, as the next frame can capture the next probe', async () => {
    expect(await isConvergingFrame(true)).toBe(true);
  });

  it('is not converging once each probe holds its capture', async () => {
    expect(await isConvergingFrame(false)).toBe(false);
  });
});

describe('useSceneProbes in a SubViewport', () => {
  it('captures with the description of the viewport that draws the scene', async () => {
    const own = { ...rootViewportDescription(null), mipmapBias: 1.5 };
    const renderer = await ReactThreeTestRenderer.create(
      <ViewportDescriptionProvider description={own}>
        <Holder />
      </ViewportDescriptionProvider>
    );
    frames.length = 0;
    await renderer.advanceFrames(1, 16);
    await renderer.unmount();

    expect(frames.at(-1)?.viewport).toBe(own);
  });
});

describe('sceneHoldsReflectionProbes', () => {
  /** Whether the scene of a mounted holder holds probes, read before the holder unmounts. */
  async function heldByMountedHolder(): Promise<boolean> {
    const renderer = await ReactThreeTestRenderer.create(<Holder />);
    try {
      return sceneHoldsReflectionProbes(renderer.scene.instance as THREE.Scene);
    } finally {
      await renderer.unmount();
    }
  }

  it('holds the probes of the holder that holds the scene', async () => {
    probes.areHeld = true;

    expect(await heldByMountedHolder()).toBe(true);
  });

  it('holds no probe while the holder of the scene holds none', async () => {
    expect(await heldByMountedHolder()).toBe(false);
  });

  it('holds no probe in a scene no holder holds (edge case)', () => {
    expect(sceneHoldsReflectionProbes(new THREE.Scene())).toBe(false);
  });
});
