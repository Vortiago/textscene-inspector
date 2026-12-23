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
import { SceneProbes, type ProbeFrame } from './sceneProbes';
import { takeFramesToConverge } from '../viewStatus/awaitedWork';
import { fireSceneRender, fireSceneRenderEnd } from '../testing/fireSceneRender';
import { drawAsProbeCapture } from '../testing/worldRenders';
import { r3fStateProbe } from '../testing/R3FStateProbe';

const updates = vi.hoisted(() => [] as boolean[]);
const frames = vi.hoisted(() => [] as ProbeFrame[]);
const captures = vi.hoisted(() => ({ framesLeft: 0 }));
/** Whether the mocked probes hold a probe. A test that needs one sets it, and `afterEach` clears it. */
const probes = vi.hoisted(() => ({ areHeld: false }));

vi.mock('./sceneProbes', () => ({
  SceneProbes: class {
    update(isWorking: boolean, frame: ProbeFrame): void {
      updates.push(isWorking);
      frames.push(frame);
    }
    framesToCapture(): number {
      return captures.framesLeft;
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

/** Whether the probes hear of work in each of the two frames after `startWork` ran between frames. */
async function workHeardInTwoFrames(startWork: (work: ViewWork, scene: THREE.Scene) => void = () => {}) {
  const { renderer, work } = await readyHolder();
  startWork(work(), renderer.scene.instance as unknown as THREE.Scene);
  updates.length = 0;
  await renderer.advanceFrames(2, 16);
  const heard = [...updates];
  await renderer.unmount();
  return heard;
}

const ends: Array<() => void> = [];
afterEach(() => {
  ends.splice(0).forEach((end) => end());
  probes.areHeld = false;
});

describe('useSceneProbes', () => {
  it('reports no work once none is in flight', async () => {
    expect(await workHeardInTwoFrames()).toEqual([false, false]);
  });

  it('reports a scene font load as work, so a probe does not bake the fallback text', async () => {
    expect(await workHeardInTwoFrames((work) => ends.push(work.fonts.begin()))).toEqual([true, true]);
  });

  it('reports a load that starts and ends between two frames, once', async () => {
    expect(await workHeardInTwoFrames((work) => work.resources.begin()())).toEqual([true, false]);
  });

  it('reports no work that a frame starts and ends itself, as an occluder that moves does', async () => {
    const buildInRender = (work: ViewWork, scene: THREE.Scene) => {
      work.resources.begin()();
      fireSceneRenderEnd(scene, new THREE.PerspectiveCamera());
    };

    expect(await workHeardInTwoFrames(buildInRender)).toEqual([false, false]);
  });

  it("filters with Godot's default low-quality taps in a project that sets none", async () => {
    const renderer = await ReactThreeTestRenderer.create(<Holder />);
    frames.length = 0;
    await renderer.advanceFrames(1, 16);
    await renderer.unmount();

    expect(frames.at(-1)?.fastFilterQuality).toBe('low');
  });

  it('reports a texture build as work', async () => {
    expect(await workHeardInTwoFrames((work) => ends.push(work.textures.begin()))).toEqual([true, true]);
  });
});

describe('the frames a view waits for its probes', () => {
  afterEach(() => void (captures.framesLeft = 0));

  /** The frames noted in a scene of `holders` probes whose next captures take `framesLeft`, by `render`. */
  async function framesNoted(
    framesLeft: number,
    render: (scene: THREE.Scene) => void = renderScene,
    holders = 1
  ): Promise<number> {
    const { Probe, state } = r3fStateProbe();
    const renderer = await ReactThreeTestRenderer.create(
      <>
        <Probe />
        {Array.from({ length: holders }, (_, index) => (
          <Holder key={index} />
        ))}
      </>
    );
    const { gl, scene } = state();
    takeFramesToConverge(gl);
    captures.framesLeft = framesLeft;
    render(scene);
    const noted = takeFramesToConverge(gl);
    await renderer.unmount();
    return noted;
  }

  function renderScene(scene: THREE.Scene): void {
    fireSceneRender(scene, new THREE.PerspectiveCamera());
    fireSceneRenderEnd(scene, new THREE.PerspectiveCamera());
  }

  const CAPTURE = { isInterior: false, hasShadows: false, isRealTime: false, meshLodThreshold: 1 };

  it('are those until the last capture shows, as each frame before it draws old reflections', async () => {
    expect(await framesNoted(38)).toBe(38);
  });

  it('are none once each probe holds its capture', async () => {
    expect(await framesNoted(0)).toBe(0);
  });

  it('are asked once a render, by the probe that drives the others', async () => {
    const framesToCapture = vi.spyOn(SceneProbes.prototype, 'framesToCapture');

    await framesNoted(38, renderScene, 3);

    expect(framesToCapture).toHaveBeenCalledOnce();
  });

  it('are not asked by the render of a capture, which the frame makes before its view (edge case)', async () => {
    expect(await framesNoted(38, (scene) => drawAsProbeCapture(CAPTURE, () => renderScene(scene)))).toBe(0);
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
