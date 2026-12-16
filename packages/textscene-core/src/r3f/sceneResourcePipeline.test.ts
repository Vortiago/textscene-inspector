import { StrictMode } from 'react';
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openScene } from '../scene/openScene';
import { EditableProvider } from '@textscene/dev-kit';
import { NOISE_PIXEL_CASES } from '../resources/textures/noisetexture2d/pixelCases.testkit';
import { FakeWorker } from '../workers/fakeWorker.testkit';
import { resourcePipelineOf, useFollowedSceneFiles, useSceneLoader } from './sceneResourcePipeline';

const SOURCE = '[gd_scene format=3]\n\n[node name="Root" type="Node3D"]\n';

/** The workers the page started, each answering its jobs as the bundled script does. */
const started: FakeWorker[] = [];

afterEach(() => {
  started.length = 0;
  vi.unstubAllGlobals();
});

function stubWorkerGlobal(): void {
  vi.stubGlobal(
    'Worker',
    class extends FakeWorker {
      constructor() {
        super();
        started.push(this);
      }
    }
  );
}

describe("an opened scene's resource pipeline", () => {
  it('builds a procedural texture in a worker that the package starts', async () => {
    stubWorkerGlobal();
    const [pixelCase] = NOISE_PIXEL_CASES;
    if (!pixelCase) throw new Error('expected a noise pixel case');
    const scene = openScene({ source: SOURCE, provider: new EditableProvider() });

    const job = resourcePipelineOf(scene).loader.jobRunner.run('noise-texture-2d', pixelCase);
    await vi.waitFor(() => expect(started[0]?.held).toHaveLength(1));
    started[0]!.respond();

    const { levels } = await job;
    scene.dispose();
    expect(levels[0]?.data.length).toBe(pixelCase.tex.width * pixelCase.tex.height * 4);
  });

  it('watches the provider while a view is mounted, and stops at its unmount', () => {
    const provider = new EditableProvider();
    const scene = openScene({ source: SOURCE, provider });
    const view = renderHook(() => useSceneLoader(scene));
    expect(provider.watcherCount()).toBe(1);

    view.unmount();

    expect(provider.watcherCount()).toBe(0);
  });

  it('keeps watching through the remount StrictMode makes', () => {
    const provider = new EditableProvider();
    const scene = openScene({ source: SOURCE, provider });

    renderHook(() => useSceneLoader(scene), { wrapper: StrictMode });

    expect(provider.watcherCount()).toBe(1);
  });

  it('watches the provider while a render worker draws the scene, and stops at the unmount', () => {
    const provider = new EditableProvider();
    const scene = openScene({ source: SOURCE, provider });
    const view = renderHook(() => useFollowedSceneFiles(scene));
    expect(provider.watcherCount()).toBe(1);

    view.unmount();

    expect(provider.watcherCount()).toBe(0);
  });

  it('watches the provider once for a followed scene that a view also holds', () => {
    const provider = new EditableProvider();
    const scene = openScene({ source: SOURCE, provider });

    renderHook(() => useFollowedSceneFiles(scene));
    renderHook(() => useSceneLoader(scene));

    expect(provider.watcherCount()).toBe(1);
  });
});
