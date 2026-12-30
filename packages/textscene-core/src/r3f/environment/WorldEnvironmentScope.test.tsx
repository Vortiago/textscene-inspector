/**
 * Each world draws with the first WorldEnvironment that holds a valid Environment, and the root falls
 * back to the editor preview or to none. Markers stand in for the layers and the compositor, whose
 * own tests draw them.
 */
import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import type * as THREE from 'three';
import { decodeSky } from '../../resources/sky/decode';
import { skyMaterialText } from '../../resources/sky/skyMaterialText';
import type { AuthoredSky } from '../../resources/sky/types';
import { BackgroundMode } from '../../godot/scene/environment';
import { isOwnSky } from './sceneEnvironment';
import { withProject } from '../testing/ProjectFixture';
import { useOptionalExposureFactor } from './worldExposure';
import { ViewShowProvider } from '../viewShow/ViewShowContext';
import { CanvasWorkspaceProvider } from '../contexts/CanvasWorkspaceContext';
import { TreeOrderProvider, type TreeOrder } from '../contexts/TreeOrderContext';
import type { EnvironmentLayerProps } from './EnvironmentLayer';
import {
  WorldEnvironmentScope,
  usePublishEnvironment,
  type EnvironmentResolution,
} from './WorldEnvironmentScope';
import { NO_RESOLUTION, PENDING_RESOLUTION } from './worldGroup';
import { ViewportDescriptionProvider } from '../viewportRender/viewportDescriptionContext';
import { gameViewportDescription } from '../viewportRender/viewportDescription';

vi.mock('./EnvironmentLayer', async () => {
  const { previewEnvironment } = await import('../preview/godotPreviewLighting');
  return {
    EnvironmentLayer: ({ settings }: EnvironmentLayerProps) => (
      <group
        name={settings === previewEnvironment().settings ? 'PreviewEnvironment' : 'EnvironmentLayer'}
        userData={{ settings }}
      />
    ),
  };
});
vi.mock('./NoEnvironmentLayer', () => ({
  NoEnvironmentLayer: () => <group name="NoEnvironmentLayer" />,
}));
vi.mock('./Compositor', () => ({
  Compositor: () => <group name="Compositor" />,
}));
/** Each path the fallback hook was asked to load, in call order. Cleared by the test that reads it. */
const askedFallbacks = vi.hoisted(() => [] as (string | null)[]);
vi.mock('./fallbackEnvironment', () => ({
  // The fallback resolves to a settings object named after its path, and to none with no path.
  useFallbackEnvironment: (path: string | null): EnvironmentResolution => {
    askedFallbacks.push(path);
    return path ? resolved(path) : NO_RESOLUTION;
  },
}));
vi.mock('../preview/PreviewSun', () => ({
  PreviewSun: () => <group name="PreviewSun" />,
}));

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

const LAYERS = ['EnvironmentLayer', 'NoEnvironmentLayer', 'PreviewEnvironment'];

function mountedLayers(renderer: Renderer): string[] {
  return renderer.scene
    .findAll((node) => LAYERS.includes(node.props.name as string))
    .map((node) => node.props.name as string);
}

const decodeProceduralSky = () => decodeSky({}, skyMaterialText('ProceduralSkyMaterial', {}, {})!)!;

function resolved(
  name: string,
  sky: AuthoredSky | null = null,
  mode: number = BackgroundMode.BG_SKY,
  fog: object | null = null
): EnvironmentResolution {
  const settings = { name, background: { mode }, fog } as unknown as EnvironmentLayerProps['settings'];
  return {
    status: 'resolved',
    environment: { settings, sky, glowMap: null, colorCorrection: null },
  };
}

function Publisher({ resolution }: { resolution: EnvironmentResolution }) {
  usePublishEnvironment(resolution);
  return null;
}

/** Publishes as a WorldEnvironment does: from the node itself, whose children mount first. */
function PublishingNode({
  resolution,
  children,
}: {
  resolution: EnvironmentResolution;
  children?: ReactNode;
}) {
  usePublishEnvironment(resolution);
  return children;
}

/** A WorldEnvironment at `order` in the tree, with `children` below it. */
function PublisherAt({
  order,
  resolution,
  children,
}: {
  order: TreeOrder;
  resolution: EnvironmentResolution;
  children?: ReactNode;
}) {
  return (
    <TreeOrderProvider order={order}>
      <PublishingNode resolution={resolution}>{children}</PublishingNode>
    </TreeOrderProvider>
  );
}

function appliedName(renderer: Renderer): unknown {
  const layer = renderer.scene.find((node) => node.props.name === 'EnvironmentLayer');
  return layer.props.userData.settings.name;
}

function inRoot(children: ReactNode, showPreviewEnvironment = true, showPreviewSun = true) {
  return (
    <ViewShowProvider show={{ previewEnvironment: showPreviewEnvironment, previewSun: showPreviewSun }}>
      <WorldEnvironmentScope world="root">{children}</WorldEnvironmentScope>
    </ViewShowProvider>
  );
}

function inSubViewport(children: ReactNode) {
  return <WorldEnvironmentScope world="subViewport">{children}</WorldEnvironmentScope>;
}

function previewSunCount(renderer: Renderer): number {
  return renderer.scene.findAll((node) => node.props.name === 'PreviewSun').length;
}

function compositorCount(renderer: Renderer): number {
  return renderer.scene.findAll((node) => node.props.name === 'Compositor').length;
}

describe('<WorldEnvironmentScope world="root">', () => {
  it('withdraws Practical attributes when the physical preview yields to an authored world or is hidden', async () => {
    const Project = withProject('[rendering]\nlights_and_shadows/use_physical_light_units=true\n');
    let exposure: number | null = null;
    function ReadExposure() {
      exposure = useOptionalExposureFactor();
      return null;
    }
    const view = (authored: boolean, show = true) => (
      <Project>
        {inRoot(
          <>
            <ReadExposure />
            {authored && <Publisher resolution={resolved('authored')} />}
          </>,
          show,
          false
        )}
      </Project>
    );
    const renderer = await ReactThreeTestRenderer.create(view(false));
    expect(exposure).toBe(100 / 3072007);
    await renderer.update(view(true));
    expect(exposure).toBeNull();
    await renderer.update(view(false));
    expect(exposure).toBe(100 / 3072007);
    await renderer.update(view(false, false));
    expect(exposure).toBeNull();
    await renderer.unmount();
  });

  it('draws the preview environment for a world with no WorldEnvironment', async () => {
    expect(mountedLayers(await ReactThreeTestRenderer.create(inRoot(null)))).toEqual(['PreviewEnvironment']);
  });

  it('draws with no Environment when the user turns the preview off', async () => {
    const renderer = await ReactThreeTestRenderer.create(inRoot(null, false));
    expect(mountedLayers(renderer)).toEqual(['NoEnvironmentLayer']);
  });

  it('draws a resolved Environment', async () => {
    const renderer = await ReactThreeTestRenderer.create(inRoot(<Publisher resolution={resolved('a')} />));
    expect(mountedLayers(renderer)).toEqual(['EnvironmentLayer']);
  });

  it("names the sky of the first resolved Environment the world's own", async () => {
    const [first, second] = [decodeProceduralSky(), decodeProceduralSky()];
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(
        <>
          <Publisher resolution={resolved('first', first)} />
          <Publisher resolution={resolved('second', second)} />
        </>
      )
    );
    const scene = renderer.scene.instance as THREE.Scene;
    expect([isOwnSky(scene, first), isOwnSky(scene, second)]).toEqual([true, false]);
  });

  it("names no sky that its Environment holds behind a colour the world's own", async () => {
    const sky = decodeProceduralSky();
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(<Publisher resolution={resolved('colour', sky, BackgroundMode.BG_COLOR)} />)
    );
    expect(isOwnSky(renderer.scene.instance as THREE.Scene, sky)).toBe(false);
  });

  it("names a sky that only depth fog over a colour reads the world's own", async () => {
    const sky = decodeProceduralSky();
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(<Publisher resolution={resolved('fogged', sky, BackgroundMode.BG_COLOR, {})} />)
    );
    expect(isOwnSky(renderer.scene.instance as THREE.Scene, sky)).toBe(true);
  });

  it('draws with no Environment for a WorldEnvironment whose Environment is missing', async () => {
    const renderer = await ReactThreeTestRenderer.create(inRoot(<Publisher resolution={NO_RESOLUTION} />));
    expect(mountedLayers(renderer)).toEqual(['NoEnvironmentLayer']);
  });

  it('draws nothing while the Environment loads', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(<Publisher resolution={PENDING_RESOLUTION} />)
    );
    expect(mountedLayers(renderer)).toEqual([]);
  });

  it('passes over a WorldEnvironment with no valid Environment to the next one', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(
        <>
          <Publisher resolution={NO_RESOLUTION} />
          <Publisher resolution={resolved('second')} />
        </>
      )
    );
    const layer = renderer.scene.find((node) => node.props.name === 'EnvironmentLayer');
    expect(layer.props.userData.settings).toMatchObject({ name: 'second' });
  });

  it('keeps the first valid WorldEnvironment when two resolve', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(
        <>
          <Publisher resolution={resolved('first')} />
          <Publisher resolution={resolved('second')} />
        </>
      )
    );
    const layer = renderer.scene.find((node) => node.props.name === 'EnvironmentLayer');
    expect(layer.props.userData.settings).toMatchObject({ name: 'first' });
  });

  it('keeps the first WorldEnvironment first when its Environment changes', async () => {
    const tree = (first: EnvironmentResolution) =>
      inRoot(
        <>
          <Publisher resolution={first} />
          <Publisher resolution={resolved('second')} />
        </>
      );
    const renderer = await ReactThreeTestRenderer.create(tree(PENDING_RESOLUTION));
    await renderer.update(tree(resolved('first')));
    const layer = renderer.scene.find((node) => node.props.name === 'EnvironmentLayer');
    expect(layer.props.userData.settings).toMatchObject({ name: 'first' });
  });

  it('puts an ancestor WorldEnvironment ahead of its descendant, as tree order does', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(
        <PublisherAt order={[0]} resolution={resolved('ancestor')}>
          <PublisherAt order={[0, 0]} resolution={resolved('descendant')} />
        </PublisherAt>
      )
    );
    expect(appliedName(renderer)).toBe('ancestor');
  });

  it('gives a WorldEnvironment that mounts late its place in tree order', async () => {
    const tree = (hasEarlier: boolean) =>
      inRoot(
        <>
          {hasEarlier && <PublisherAt order={[0]} resolution={resolved('earlier')} />}
          <PublisherAt order={[1]} resolution={resolved('later')} />
        </>
      );
    const renderer = await ReactThreeTestRenderer.create(tree(false));
    await renderer.update(tree(true));
    expect(appliedName(renderer)).toBe('earlier');
  });

  it('follows a WorldEnvironment that moves ahead in the tree without remounting', async () => {
    const tree = (aOrder: TreeOrder, bOrder: TreeOrder) =>
      inRoot(
        <>
          <PublisherAt key="a" order={aOrder} resolution={resolved('a')} />
          <PublisherAt key="b" order={bOrder} resolution={resolved('b')} />
        </>
      );
    const renderer = await ReactThreeTestRenderer.create(tree([0], [1]));
    await renderer.update(tree([1], [0]));
    expect(appliedName(renderer)).toBe('b');
  });

  it('returns to the preview when the WorldEnvironment leaves', async () => {
    const renderer = await ReactThreeTestRenderer.create(inRoot(<Publisher resolution={resolved('a')} />));
    await renderer.update(inRoot(null));
    expect(mountedLayers(renderer)).toEqual(['PreviewEnvironment']);
  });
});

describe('<WorldEnvironmentScope world="root"> compositor', () => {
  it('tonemaps the canvas with no Environment', async () => {
    expect(compositorCount(await ReactThreeTestRenderer.create(inRoot(null, false)))).toBe(1);
  });

  it('tonemaps the canvas while the Environment loads, as every 3D frame draws through it', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(<Publisher resolution={PENDING_RESOLUTION} />)
    );
    expect(compositorCount(renderer)).toBe(1);
  });

  it('mounts no compositor on a 2D canvas, whose canvas items Godot draws after its tonemap pass', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <CanvasWorkspaceProvider workspace="2d">{inRoot(null)}</CanvasWorkspaceProvider>
    );
    expect(compositorCount(renderer)).toBe(0);
  });
});

describe('<WorldEnvironmentScope world="root"> preview sun', () => {
  it('draws the preview sun for a scene with no DirectionalLight3D', async () => {
    expect(previewSunCount(await ReactThreeTestRenderer.create(inRoot(null)))).toBe(1);
  });

  it('draws no preview sun when the user turns it off', async () => {
    expect(previewSunCount(await ReactThreeTestRenderer.create(inRoot(null, true, false)))).toBe(0);
  });

  it('keeps the preview sun while the Environment loads (edge case)', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(<Publisher resolution={PENDING_RESOLUTION} />)
    );
    expect(previewSunCount(renderer)).toBe(1);
  });
});

describe('<WorldEnvironmentScope world="root"> of a viewport that previews nothing', () => {
  /** The root as a game draws it, whatever the toolbar toggles hold. */
  function inGameRoot(children: ReactNode) {
    return (
      <ViewportDescriptionProvider description={gameViewportDescription(null)}>
        {inRoot(children)}
      </ViewportDescriptionProvider>
    );
  }

  it('draws no preview environment', async () => {
    expect(mountedLayers(await ReactThreeTestRenderer.create(inGameRoot(null)))).toEqual([
      'NoEnvironmentLayer',
    ]);
  });

  it('draws no preview sun', async () => {
    expect(previewSunCount(await ReactThreeTestRenderer.create(inGameRoot(null)))).toBe(0);
  });
});

describe('<WorldEnvironmentScope world="subViewport">', () => {
  it('draws a resolved Environment', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inSubViewport(<Publisher resolution={resolved('a')} />)
    );
    expect(mountedLayers(renderer)).toEqual(['EnvironmentLayer']);
  });

  it('adds no layer for a missing Environment, so the pass keeps its own clear colour', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inSubViewport(<Publisher resolution={NO_RESOLUTION} />)
    );
    expect(mountedLayers(renderer)).toEqual([]);
  });

  it('draws no preview sun, which belongs to the root world', async () => {
    expect(previewSunCount(await ReactThreeTestRenderer.create(inSubViewport(null)))).toBe(0);
  });

  it('mounts no compositor, which would draw to the canvas, not the sub-viewport target', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inSubViewport(<Publisher resolution={resolved('a')} />)
    );
    expect(compositorCount(renderer)).toBe(0);
  });

  it('keeps its WorldEnvironment out of the root world', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(inSubViewport(<Publisher resolution={resolved('a')} />))
    );
    expect(mountedLayers(renderer).sort()).toEqual(['EnvironmentLayer', 'PreviewEnvironment']);
  });
});

describe('<WorldEnvironmentScope world="root"> of an editor viewport with a fallback Environment', () => {
  const FALLBACK = 'res://default_env.tres';

  function inEditorRoot(showPreviewEnvironment: boolean) {
    return (
      <ViewportDescriptionProvider
        description={{
          ...gameViewportDescription(null),
          previewsEnvironment: true,
          fallbackEnvironment: FALLBACK,
        }}
      >
        {inRoot(null, showPreviewEnvironment)}
      </ViewportDescriptionProvider>
    );
  }

  it('loads no fallback file while the preview environment stands in', async () => {
    askedFallbacks.length = 0;
    await ReactThreeTestRenderer.create(inEditorRoot(true));
    expect(askedFallbacks.filter((path) => path !== null)).toEqual([]);
  });

  it('draws the fallback when the user turns the preview off', async () => {
    expect(appliedName(await ReactThreeTestRenderer.create(inEditorRoot(false)))).toBe(FALLBACK);
  });
});

describe('<WorldEnvironmentScope world="subViewport"> of a viewport with a fallback Environment', () => {
  const FALLBACK = 'res://default_env.tres';

  function inGameRoot(children: ReactNode) {
    return (
      <ViewportDescriptionProvider
        description={{ ...gameViewportDescription(null), fallbackEnvironment: FALLBACK }}
      >
        {inSubViewport(children)}
      </ViewportDescriptionProvider>
    );
  }

  it('draws the fallback for a world with no WorldEnvironment', async () => {
    expect(appliedName(await ReactThreeTestRenderer.create(inGameRoot(null)))).toBe(FALLBACK);
  });

  it("draws a WorldEnvironment's Environment ahead of the fallback", async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inGameRoot(<Publisher resolution={resolved('a')} />)
    );
    expect(appliedName(renderer)).toBe('a');
  });

  it('draws the fallback past a WorldEnvironment whose Environment is missing (edge case)', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inGameRoot(<Publisher resolution={NO_RESOLUTION} />)
    );
    expect(appliedName(renderer)).toBe(FALLBACK);
  });

  it('draws nothing while the WorldEnvironment loads, which holds its place', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inGameRoot(<Publisher resolution={PENDING_RESOLUTION} />)
    );
    expect(mountedLayers(renderer)).toEqual([]);
  });
});

describe('usePublishEnvironment', () => {
  it('refuses a WorldEnvironment outside any world', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(ReactThreeTestRenderer.create(<Publisher resolution={NO_RESOLUTION} />)).rejects.toThrow(
      /expected a world environment scope/
    );
  });
});
