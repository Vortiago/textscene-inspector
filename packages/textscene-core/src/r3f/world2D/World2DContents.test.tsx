/** What the 2D-world canvas mounts, rendered through @react-three/test-renderer. */
import { describe, expect, it, vi } from 'vitest';
import { waitFor } from '@testing-library/react';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { SelectionProvider } from '../contexts/SelectionContext';

// The real ControlCanvasLayer renders null here, so a visible stand-in makes
// its mount observable.
vi.mock('../controls/index.js', () => ({
  ControlCanvasLayer: () => <mesh name="native-controls-stub" />,
}));

const dispatched = vi.hoisted(() => ({ renders: 0 }));

// A stand-in dispatcher shows the edited root's `[editable]` paths that reach the nodes.
vi.mock('../NodeDispatcher.js', async () => {
  const { useInstanceOwners } = await import('../contexts/InstanceOwnersContext');
  const { useCanvasColorSpace } = await import('../canvasColorSpace');
  return {
    NodeDispatcher: () => (
      dispatched.renders++,
      (
        <>
          <mesh name={`editable:${useInstanceOwners()[0]!.editablePaths.join(',')}`} />
          <mesh name={`canvas-linear:${useCanvasColorSpace().isLinear}`} />
        </>
      )
    ),
  };
});

// The test renderer's context binds no framebuffer, which the real frame render draws into.
vi.mock('./CanvasFrameRender.js', () => ({
  CanvasFrameRender: () => <mesh name="canvas-frame-render-stub" />,
}));

const translatorLoads = vi.hoisted(() => ({ count: 0 }));

vi.mock('../canvasShader/loadCanvasShaderDraw.js', () => ({
  preloadCanvasShaderDraw: () => void translatorLoads.count++,
}));

import { World2DContents } from './World2DContents';
import { createExternalStore } from '@textscene/utils/externalStore';
import { useProjectSettings } from '../contexts/ProjectSettingsContext';
import { withProject } from '../testing/ProjectFixture';
import { TiledUploadQueue } from '../tiledUpload/TiledUploadQueue';
import { r3fStateProbe } from '../testing/R3FStateProbe';
import { hasShadowPass } from '../testing/shadowPassMark';

const baseProps = {
  nodes: [],
  internalResources: [],
  externalResources: [],
  view: createExternalStore({ pan: { x: 0, y: 0 }, zoom: 1 }),
};

describe('World2DContents native-controls mount seam', () => {
  it('lazily mounts ControlCanvasLayer (from the controls barrel) as a sibling after NodeDispatcher', async () => {
    const rendered = await ReactThreeTestRenderer.create(
      <SelectionProvider>
        <World2DContents {...baseProps} />
      </SelectionProvider>
    );
    expect(rendered.scene.findAllByProps({ name: 'native-controls-stub' })).toHaveLength(1);
  });
});

describe('World2DContents canvas translator', () => {
  it('starts loading the translator at mount, before any item has a texture to draw', async () => {
    const loads = translatorLoads.count;
    await ReactThreeTestRenderer.create(
      <SelectionProvider>
        <World2DContents {...baseProps} />
      </SelectionProvider>
    );
    expect(translatorLoads.count).toBe(loads + 1);
  });
});

describe('World2DContents edited root', () => {
  it('hands the scene `[editable]` paths to the nodes it dispatches', async () => {
    const rendered = await ReactThreeTestRenderer.create(
      <SelectionProvider>
        <World2DContents {...baseProps} editableInstances={['Door']} />
      </SelectionProvider>
    );
    expect(rendered.scene.findAllByProps({ name: 'editable:Door' })).toHaveLength(1);
  });
});

describe('World2DContents pan', () => {
  it('moves the camera without rendering the scene again', async () => {
    const view = createExternalStore({ pan: { x: 0, y: 0 }, zoom: 1 });
    await ReactThreeTestRenderer.create(
      <SelectionProvider>
        <World2DContents {...baseProps} view={view} />
      </SelectionProvider>
    );
    const renders = dispatched.renders;
    await ReactThreeTestRenderer.act(async () => view.set({ pan: { x: 40, y: 0 }, zoom: 1 }));
    expect(dispatched.renders).toBe(renders);
  });

  it('places the camera in the pan itself, with no React commit before the frame draws', async () => {
    const view = createExternalStore({ pan: { x: 0, y: 0 }, zoom: 1 });
    const { Probe, state } = r3fStateProbe();
    await ReactThreeTestRenderer.create(
      <SelectionProvider>
        <World2DContents {...baseProps} view={view} />
        <Probe />
      </SelectionProvider>
    );
    const { position } = state().camera;
    const before = position.x;
    view.set({ pan: { x: 40, y: 0 }, zoom: 1 });
    expect(position.x).not.toBe(before);
  });
});

describe('World2DContents canvas frame', () => {
  it("mounts the canvas frame render, which copies the y-down camera's rows upright", async () => {
    const rendered = await ReactThreeTestRenderer.create(
      <SelectionProvider>
        <World2DContents {...baseProps} />
      </SelectionProvider>
    );
    expect(rendered.scene.findAllByProps({ name: 'canvas-frame-render-stub' })).toHaveLength(1);
  });
});

describe('World2DContents canvas colour space', () => {
  const canvasIsLinearUnder = async (project: string | null) => {
    const ProjectFixture = withProject(project);
    let isSettled = false;
    const SettledProbe = () => {
      isSettled = useProjectSettings().isSettled;
      return null;
    };
    const rendered = await ReactThreeTestRenderer.create(
      <ProjectFixture>
        <SettledProbe />
        <SelectionProvider>
          <World2DContents {...baseProps} />
        </SelectionProvider>
      </ProjectFixture>
    );
    await waitFor(() => expect(isSettled).toBe(true));
    return rendered.scene.findAllByProps({ name: 'canvas-linear:true' }).length === 1;
  };

  it('draws its items linear when the project turns hdr_2d on', async () => {
    await waitFor(async () =>
      expect(await canvasIsLinearUnder('[rendering]\nviewport/hdr_2d=true\n')).toBe(true)
    );
  });

  it('draws its items in sRGB by default', async () => {
    expect(await canvasIsLinearUnder(null)).toBe(false);
  });

  it('draws its items in sRGB under gl_compatibility, with hdr_2d on too', async () => {
    expect(
      await canvasIsLinearUnder(
        '[rendering]\nrenderer/rendering_method="gl_compatibility"\nviewport/hdr_2d=true\n'
      )
    ).toBe(false);
  });
});

describe('World2DContents tiled uploads', () => {
  it('drives a tiled upload queue every frame, so large textures upload in bands', async () => {
    const tick = vi.spyOn(TiledUploadQueue.prototype, 'tick');
    const rendered = await ReactThreeTestRenderer.create(
      <SelectionProvider>
        <World2DContents {...baseProps} />
      </SelectionProvider>
    );
    tick.mockClear();
    await rendered.advanceFrames(2, 16);

    expect(tick).toHaveBeenCalledTimes(2);
    tick.mockRestore();
  });
});

describe('World2DContents renderer', () => {
  it('installs the shadow pass, so a 3D SubViewport on the 2D canvas draws its shadows', async () => {
    const { Probe, state } = r3fStateProbe();

    await ReactThreeTestRenderer.create(
      <SelectionProvider>
        <World2DContents {...baseProps} />
        <Probe />
      </SelectionProvider>
    );

    expect(hasShadowPass(state().gl)).toBe(true);
  });
});
