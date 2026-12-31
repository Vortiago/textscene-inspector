/**
 * Each world takes the CameraAttributes of the first WorldEnvironment that holds a valid one, apart
 * from which node holds the Environment (`world_environment.cpp:43-48`, `:87-93`). The factor its
 * consumers read is the attributes' `exposure_multiplier`, or none without attributes.
 */
import { describe, expect, it, vi } from 'vitest';
import { PRACTICAL_DOF_DEFAULTS } from '../../godot/rendering/environment/depthOfField';
import type { ReactNode } from 'react';
import * as THREE from 'three';
import { BackgroundMode } from '../../godot/scene/environment';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { ViewShowProvider } from '../viewShow/ViewShowContext';
import { EnclosingViewportProvider } from '../contexts/EnclosingViewportContext';
import { ViewportActionsProvider } from '../contexts/ViewportActionsContext';
import { TreeOrderProvider, type TreeOrder } from '../contexts/TreeOrderContext';
import type { EnvironmentLayerProps } from './EnvironmentLayer';
import { CanvasWorldScope, WorldEnvironmentScope, usePublishEnvironment } from './WorldEnvironmentScope';
import { useCanvasWorld, useDrawCanvasWorld } from './canvasWorldScene';
import type { EnvironmentResolution } from './WorldEnvironmentScope';
import { NO_RESOLUTION, PENDING_RESOLUTION } from './worldGroup';
import { worldExposureOfScene } from '../exposure/sceneExposure';
import { EMISSION_EXPOSURE } from '../exposure/emissionExposure';
import { fireSceneRender, fireSceneRenderEnd } from '../testing/fireSceneRender';
import { SceneCamerasProvider } from '../sceneCameras';
import { ViewportWorld } from '../testing/ViewportWorld';
import { ViewportDescriptionProvider } from '../viewportRender/viewportDescriptionContext';
import { gameViewportDescription } from '../viewportRender/viewportDescription';
import { CurrentCameras, type CurrentCameraPaths } from '../testing/CurrentCameras';
import { decodeCameraAttributes } from '../../resources/cameraattributes/decode';
import type { AutoExposure } from '../../resources/cameraattributes/types';
import {
  useAutoExposure,
  useExposureFactor,
  useOptionalExposureFactor,
  usePublishCameraAttributes,
  usePublishCamera,
  ViewportPassAttributes,
  type CameraAttributesResolution,
} from './worldExposure';

vi.mock('./EnvironmentLayer', async () => {
  const { useExposureFactor: exposureFactor } = await import('./worldExposure');
  return {
    EnvironmentLayer: function EnvironmentLayer({ settings }: EnvironmentLayerProps) {
      return <group name="EnvironmentLayer" userData={{ settings, exposure: exposureFactor() }} />;
    },
  };
});
vi.mock('./NoEnvironmentLayer', () => ({ NoEnvironmentLayer: () => <group name="NoEnvironmentLayer" /> }));
vi.mock('../preview/PreviewSun', () => ({ PreviewSun: () => <group name="PreviewSun" /> }));

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

function attributes(exposureMultiplier: number): CameraAttributesResolution {
  return {
    status: 'resolved',
    attributes: {
      frustum: null,
      exposureNormalization: 1,
      exposureMultiplier,
      autoExposure: null,
      dofBlur: PRACTICAL_DOF_DEFAULTS,
    },
  };
}

function environment(name: string): EnvironmentResolution {
  const settings = {
    name,
    background: { mode: BackgroundMode.BG_SKY },
  } as unknown as EnvironmentLayerProps['settings'];
  return {
    status: 'resolved',
    environment: { settings, sky: null, glowMap: null, colorCorrection: null },
  };
}

/** A WorldEnvironment at `order`: it publishes both slots, as the node does. */
function WorldEnvironmentAt({
  order,
  cameraAttributes = NO_RESOLUTION,
  env = NO_RESOLUTION,
}: {
  order: TreeOrder;
  cameraAttributes?: CameraAttributesResolution;
  env?: EnvironmentResolution;
}) {
  return (
    <TreeOrderProvider order={order}>
      <Publishing cameraAttributes={cameraAttributes} env={env} />
    </TreeOrderProvider>
  );
}

function Publishing({
  cameraAttributes,
  env,
}: {
  cameraAttributes: CameraAttributesResolution;
  env: EnvironmentResolution;
}) {
  usePublishEnvironment(env);
  usePublishCameraAttributes(cameraAttributes);
  return null;
}

/** Shows what a consumer in the world reads. */
function Reader({ name = 'Reader' }: { name?: string }) {
  const optionalFactor = useOptionalExposureFactor();
  const factor = useExposureFactor();
  const autoExposure = useAutoExposure();
  return <group name={name} userData={{ optionalFactor, factor, autoExposure }} />;
}

function read(renderer: Renderer): { optionalFactor: number | null; factor: number } {
  const { optionalFactor, factor } = renderer.scene.find((node) => node.props.name === 'Reader').props
    .userData;
  return { optionalFactor, factor };
}

function readAutoExposure(renderer: Renderer): AutoExposure | null {
  return renderer.scene.find((node) => node.props.name === 'Reader').props.userData.autoExposure;
}

/** A Camera3D at `order`: it publishes the attributes it holds, as the node does. */
function CameraAt({
  order,
  path,
  viewport = null,
  cameraAttributes = NO_RESOLUTION,
}: {
  order: TreeOrder;
  path: string;
  /** The nearest viewport above the camera, null for the root viewport. */
  viewport?: string | null;
  cameraAttributes?: CameraAttributesResolution;
}) {
  const camera = <PublishingCamera path={path} cameraAttributes={cameraAttributes} />;
  return (
    <TreeOrderProvider order={order}>
      {viewport === null ? (
        camera
      ) : (
        <EnclosingViewportProvider path={viewport}>{camera}</EnclosingViewportProvider>
      )}
    </TreeOrderProvider>
  );
}

function PublishingCamera({
  path,
  cameraAttributes,
}: {
  path: string;
  cameraAttributes: CameraAttributesResolution;
}) {
  usePublishCamera(path, { attributes: cameraAttributes, environment: NO_RESOLUTION });
  return null;
}

const NO_CURRENT_CAMERAS: CurrentCameraPaths = new Map();

function inRoot(
  children: ReactNode,
  previewedCameraPath: string | null = null,
  current: CurrentCameraPaths = NO_CURRENT_CAMERAS
) {
  return (
    <CurrentCameras cameras3D={current}>
      <ViewShowProvider>
        <ViewportActionsProvider initialPreviewedCameraPath={previewedCameraPath}>
          <SceneCamerasProvider>
            <WorldEnvironmentScope world="root">
              {children}
              <Reader />
            </WorldEnvironmentScope>
          </SceneCamerasProvider>
        </ViewportActionsProvider>
      </ViewShowProvider>
    </CurrentCameras>
  );
}

describe('the exposure of a world', () => {
  it('is none, and the factor 1, with no WorldEnvironment', async () => {
    const renderer = await ReactThreeTestRenderer.create(inRoot(null));
    expect(read(renderer)).toEqual({ optionalFactor: null, factor: 1 });
  });

  it('is the exposure_multiplier of a camera_attributes-only WorldEnvironment', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(<WorldEnvironmentAt order={[0]} cameraAttributes={attributes(2)} />)
    );
    expect(read(renderer)).toEqual({ optionalFactor: 2, factor: 2 });
  });

  it('is none for a WorldEnvironment with only an Environment', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(<WorldEnvironmentAt order={[0]} env={environment('a')} />)
    );
    expect(read(renderer)).toEqual({ optionalFactor: null, factor: 1 });
  });

  it('keeps a multiplier of 0, which is a valid exposure and not no exposure', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(<WorldEnvironmentAt order={[0]} cameraAttributes={attributes(0)} />)
    );
    expect(read(renderer)).toEqual({ optionalFactor: 0, factor: 0 });
  });

  it('takes the first WorldEnvironment with valid attributes when two resolve', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(
        <>
          <WorldEnvironmentAt order={[0]} cameraAttributes={attributes(3)} />
          <WorldEnvironmentAt order={[1]} cameraAttributes={attributes(5)} />
        </>
      )
    );
    expect(read(renderer).factor).toBe(3);
  });

  it('passes over a WorldEnvironment with no valid attributes to the next one', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(
        <>
          <WorldEnvironmentAt order={[0]} env={environment('first')} />
          <WorldEnvironmentAt order={[1]} cameraAttributes={attributes(4)} />
        </>
      )
    );
    expect(read(renderer).factor).toBe(4);
  });

  it('takes the Environment and the attributes from two different WorldEnvironments', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(
        <>
          <WorldEnvironmentAt order={[0]} env={environment('first')} />
          <WorldEnvironmentAt order={[1]} env={environment('second')} cameraAttributes={attributes(2)} />
        </>
      )
    );
    const layer = renderer.scene.find((node) => node.props.name === 'EnvironmentLayer');
    expect(layer.props.userData.settings).toMatchObject({ name: 'first' });
    expect(read(renderer).factor).toBe(2);
  });

  it('holds the place of a first WorldEnvironment whose attributes still load', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(
        <>
          <WorldEnvironmentAt order={[0]} cameraAttributes={PENDING_RESOLUTION} />
          <WorldEnvironmentAt order={[1]} cameraAttributes={attributes(5)} />
        </>
      )
    );
    expect(read(renderer)).toEqual({ optionalFactor: null, factor: 1 });
  });

  it('follows the attributes when they change', async () => {
    const tree = (multiplier: number) =>
      inRoot(<WorldEnvironmentAt order={[0]} cameraAttributes={attributes(multiplier)} />);
    const renderer = await ReactThreeTestRenderer.create(tree(2));
    await renderer.update(tree(6));
    expect(read(renderer).factor).toBe(6);
  });

  it('returns to none when the WorldEnvironment leaves', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(<WorldEnvironmentAt order={[0]} cameraAttributes={attributes(2)} />)
    );
    await renderer.update(inRoot(null));
    expect(read(renderer)).toEqual({ optionalFactor: null, factor: 1 });
  });

  it('keeps a sub-viewport world apart from the root world', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(
        <>
          <WorldEnvironmentAt order={[0]} cameraAttributes={attributes(2)} />
          <WorldEnvironmentScope world="subViewport">
            <WorldEnvironmentAt order={[1]} cameraAttributes={attributes(7)} />
            <Reader />
          </WorldEnvironmentScope>
        </>
      )
    );
    const factors = renderer.scene
      .findAll((node) => node.props.name === 'Reader')
      .map((node) => node.props.userData.factor);
    expect(factors.sort()).toEqual([2, 7]);
  });

  it('holds no exposure for a sub-viewport world without attributes, whatever the root holds', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(
        <>
          <WorldEnvironmentAt order={[0]} cameraAttributes={attributes(2)} />
          <WorldEnvironmentScope world="subViewport">
            <Reader />
          </WorldEnvironmentScope>
        </>
      )
    );
    const optionalFactors = renderer.scene
      .findAll((node) => node.props.name === 'Reader')
      .map((node) => node.props.userData.optionalFactor);
    expect(optionalFactors.sort()).toEqual([2, null]);
  });
});

/**
 * The viewport renders through one Camera3D, and its valid attributes replace the world's
 * (`renderer_scene_cull.cpp:2707`, `:3562-3565`).
 */
describe('the exposure of a world seen through a Camera3D', () => {
  it('takes the attributes of the camera the viewer looks through over the WorldEnvironment', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(
        <>
          <WorldEnvironmentAt order={[0]} cameraAttributes={attributes(2)} />
          <CameraAt order={[1]} path="Root/Camera3D" cameraAttributes={attributes(5)} />
        </>,
        'Root/Camera3D'
      )
    );
    expect(read(renderer)).toEqual({ optionalFactor: 5, factor: 5 });
  });

  // Godot draws the editor viewport through the previewed camera's own attributes, whichever
  // world holds the camera (`node_3d_editor_plugin.cpp:4497`, `renderer_scene_cull.cpp:3562-3565`).
  it('takes the attributes of a previewed camera inside an own-world SubViewport', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(
        <>
          <WorldEnvironmentAt order={[0]} cameraAttributes={attributes(2)} />
          <WorldEnvironmentScope world="subViewport">
            <CameraAt
              order={[1]}
              path="Root/Booth/Camera3D"
              viewport="Root/Booth"
              cameraAttributes={attributes(5)}
            />
          </WorldEnvironmentScope>
        </>,
        'Root/Booth/Camera3D'
      )
    );
    expect(read(renderer).factor).toBe(5);
  });

  it('applies the camera attributes with no WorldEnvironment at all', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(<CameraAt order={[0]} path="Root/Camera3D" cameraAttributes={attributes(3)} />, 'Root/Camera3D')
    );
    expect(read(renderer)).toEqual({ optionalFactor: 3, factor: 3 });
  });

  it('leaves the WorldEnvironment attributes in force with no camera preview', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(
        <>
          <WorldEnvironmentAt order={[0]} cameraAttributes={attributes(2)} />
          <CameraAt order={[1]} path="Root/Camera3D" cameraAttributes={attributes(5)} />
        </>
      )
    );
    expect(read(renderer).factor).toBe(2);
  });

  it('ignores a camera the viewer does not look through', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(
        <>
          <WorldEnvironmentAt order={[0]} cameraAttributes={attributes(2)} />
          <CameraAt order={[1]} path="Root/A" cameraAttributes={attributes(5)} />
          <CameraAt order={[2]} path="Root/B" cameraAttributes={attributes(9)} />
        </>,
        'Root/B'
      )
    );
    expect(read(renderer).factor).toBe(9);
  });

  it('keeps the WorldEnvironment attributes for a camera that holds none', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(
        <>
          <WorldEnvironmentAt order={[0]} cameraAttributes={attributes(2)} />
          <CameraAt order={[1]} path="Root/Camera3D" />
        </>,
        'Root/Camera3D'
      )
    );
    expect(read(renderer).factor).toBe(2);
  });

  it('keeps a camera multiplier of 0, which is a valid exposure', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(
        <>
          <WorldEnvironmentAt order={[0]} cameraAttributes={attributes(2)} />
          <CameraAt order={[1]} path="Root/Camera3D" cameraAttributes={attributes(0)} />
        </>,
        'Root/Camera3D'
      )
    );
    expect(read(renderer)).toEqual({ optionalFactor: 0, factor: 0 });
  });

  it('draws a sub-viewport through the current camera the scene holds for it', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(
        <ViewportWorld world="subViewport">
          <CameraAt order={[0]} path="Root/Sub/A" cameraAttributes={attributes(2)} />
          <CameraAt order={[1]} path="Root/Sub/B" cameraAttributes={attributes(3)} />
          <Reader />
        </ViewportWorld>,
        null,
        new Map([[null, 'Root/Sub/B']])
      )
    );
    const factors = renderer.scene
      .findAll((node) => node.props.name === 'Reader')
      .map((node) => node.props.userData.factor);
    expect(factors.sort()).toEqual([1, 3]);
  });

  it('draws a root that the game draws through the current camera the scene holds for it', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <ViewportDescriptionProvider description={gameViewportDescription(null)}>
        {inRoot(
          <>
            <CameraAt order={[0]} path="Root/A" cameraAttributes={attributes(2)} />
            <CameraAt order={[1]} path="Root/B" cameraAttributes={attributes(3)} />
          </>,
          null,
          new Map([[null, 'Root/B']])
        )}
      </ViewportDescriptionProvider>
    );
    expect(read(renderer).factor).toBe(3);
  });

  it('draws a root that the game draws with no camera at the factor 1 when the scene holds none', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <ViewportDescriptionProvider description={gameViewportDescription(null)}>
        {inRoot(<CameraAt order={[0]} path="Root/A" cameraAttributes={attributes(2)} />)}
      </ViewportDescriptionProvider>
    );
    expect(read(renderer).factor).toBe(1);
  });

  it('draws a root that the editor draws through its own camera with no current camera', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(
        <CameraAt order={[0]} path="Root/A" cameraAttributes={attributes(2)} />,
        null,
        new Map([[null, 'Root/A']])
      )
    );
    expect(read(renderer).factor).toBe(1);
  });

  it("holds the world's exposure while a camera's attributes still load", async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(
        <>
          <WorldEnvironmentAt order={[0]} cameraAttributes={attributes(2)} />
          <CameraAt order={[1]} path="Root/Camera3D" cameraAttributes={PENDING_RESOLUTION} />
        </>,
        'Root/Camera3D'
      )
    );
    expect(read(renderer)).toEqual({ optionalFactor: 2, factor: 2 });
  });

  it("keeps the world's own exposure for the scene while a camera's attributes replace the view's", async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(
        <>
          <WorldEnvironmentAt order={[0]} cameraAttributes={attributes(2)} />
          <CameraAt order={[1]} path="Root/Camera3D" cameraAttributes={attributes(5)} />
        </>,
        'Root/Camera3D'
      )
    );
    const scene = renderer.scene.instance as THREE.Scene;
    const camera = new THREE.PerspectiveCamera();
    fireSceneRender(scene, camera);
    const drawn = EMISSION_EXPOSURE[0];
    fireSceneRenderEnd(scene, camera);
    expect([drawn, worldExposureOfScene(scene)]).toEqual([5, 2]);
  });

  it('returns to the WorldEnvironment attributes when the camera leaves', async () => {
    const tree = (withCamera: boolean) =>
      inRoot(
        <>
          <WorldEnvironmentAt order={[0]} cameraAttributes={attributes(2)} />
          {withCamera && <CameraAt order={[1]} path="Root/Camera3D" cameraAttributes={attributes(5)} />}
        </>,
        'Root/Camera3D'
      );
    const renderer = await ReactThreeTestRenderer.create(tree(true));
    await renderer.update(tree(false));
    expect(read(renderer).factor).toBe(2);
  });
});

const AUTO_EXPOSURE: AutoExposure = { scale: 0.4, minLuminance: 0, maxLuminance: 1, speed: 0.5 };

function withAutoExposure(autoExposure: AutoExposure | null): CameraAttributesResolution {
  return {
    status: 'resolved',
    attributes: {
      frustum: null,
      exposureNormalization: 1,
      exposureMultiplier: 1,
      autoExposure,
      dofBlur: PRACTICAL_DOF_DEFAULTS,
    },
  };
}

/** A shared viewport of a 2D canvas, which keeps the canvas's world drawn and captures its scene. */
function CanvasWorldDrawer({ captured }: { captured: { scene: THREE.Scene | null } }) {
  const world = useCanvasWorld();
  useDrawCanvasWorld(world);
  captured.scene = world?.scene ?? null;
  return null;
}

describe('the exposure of a 2D canvas world', () => {
  it("draws the world's Environment at the exposure of the world's own attributes", async () => {
    const captured: { scene: THREE.Scene | null } = { scene: null };
    await ReactThreeTestRenderer.create(
      <CanvasWorldScope>
        <WorldEnvironmentAt order={[0]} cameraAttributes={attributes(2)} env={environment('canvas')} />
        <CanvasWorldDrawer captured={captured} />
      </CanvasWorldScope>
    );
    expect(captured.scene!.getObjectByName('EnvironmentLayer')!.userData.exposure).toBe(2);
  });
});

describe('the auto exposure of a world', () => {
  it('is none with no WorldEnvironment', async () => {
    expect(readAutoExposure(await ReactThreeTestRenderer.create(inRoot(null)))).toBeNull();
  });

  it('is none for attributes that hold none', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(<WorldEnvironmentAt order={[0]} cameraAttributes={attributes(2)} />)
    );
    expect(readAutoExposure(renderer)).toBeNull();
  });

  it('is the auto exposure of the first WorldEnvironment with valid attributes', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(<WorldEnvironmentAt order={[0]} cameraAttributes={withAutoExposure(AUTO_EXPOSURE)} />)
    );
    expect(readAutoExposure(renderer)).toBe(AUTO_EXPOSURE);
  });

  it("is the camera's, which replaces the world's attributes as a whole", async () => {
    const own: AutoExposure = { scale: 1, minLuminance: 0.1, maxLuminance: 2, speed: 0.5 };
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(
        <>
          <WorldEnvironmentAt order={[0]} cameraAttributes={withAutoExposure(AUTO_EXPOSURE)} />
          <CameraAt order={[1]} path="Root/Camera3D" cameraAttributes={withAutoExposure(own)} />
        </>,
        'Root/Camera3D'
      )
    );
    expect(readAutoExposure(renderer)).toBe(own);
  });

  it("is none under a camera whose attributes hold none, though the world's do (renderer_scene_cull.cpp:3562-3565)", async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(
        <>
          <WorldEnvironmentAt order={[0]} cameraAttributes={withAutoExposure(AUTO_EXPOSURE)} />
          <CameraAt order={[1]} path="Root/Camera3D" cameraAttributes={attributes(1)} />
        </>,
        'Root/Camera3D'
      )
    );
    expect(readAutoExposure(renderer)).toBeNull();
  });

  it("holds the world's while a camera's attributes still load", async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(
        <>
          <WorldEnvironmentAt order={[0]} cameraAttributes={withAutoExposure(AUTO_EXPOSURE)} />
          <CameraAt order={[1]} path="Root/Camera3D" cameraAttributes={PENDING_RESOLUTION} />
        </>,
        'Root/Camera3D'
      )
    );
    expect(readAutoExposure(renderer)).toBe(AUTO_EXPOSURE);
  });
});

/** A viewport pass at `Root/View` beside the root view: the world holds 2, the viewed camera 3. */
function passIn(children: ReactNode) {
  return inRoot(
    <>
      <WorldEnvironmentAt order={[0]} cameraAttributes={attributes(2)} />
      <CameraAt order={[1]} path="Root/Main" cameraAttributes={attributes(3)} />
      {children}
      <ViewportPassAttributes path="Root/View">
        <Reader name="PassReader" />
      </ViewportPassAttributes>
    </>,
    'Root/Main',
    new Map([['Root/View', 'Root/View/Camera3D']])
  );
}

/** What the Reader inside the pass reads. */
function readPass(renderer: Renderer): { factor: number; autoExposure: AutoExposure | null } {
  const { factor, autoExposure } = renderer.scene.find((node) => node.props.name === 'PassReader').props
    .userData;
  return { factor, autoExposure };
}

describe('the attributes of a viewport pass', () => {
  it('are those of the current camera of the viewport at its path, with their auto exposure', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      passIn(
        <CameraAt
          order={[2]}
          path="Root/View/Camera3D"
          viewport="Root/View"
          cameraAttributes={withAutoExposure(AUTO_EXPOSURE)}
        />
      )
    );
    expect(readPass(renderer)).toEqual({ factor: 1, autoExposure: AUTO_EXPOSURE });
  });

  it("are the world's, not the viewed camera's, for a camera that holds none", async () => {
    const renderer = await ReactThreeTestRenderer.create(
      passIn(
        <CameraAt
          order={[2]}
          path="Root/View/Camera3D"
          viewport="Root/View"
          cameraAttributes={NO_RESOLUTION}
        />
      )
    );
    expect(readPass(renderer).factor).toBe(2);
  });

  it("are the world's while the camera's attributes load", async () => {
    const renderer = await ReactThreeTestRenderer.create(
      passIn(
        <CameraAt
          order={[2]}
          path="Root/View/Camera3D"
          viewport="Root/View"
          cameraAttributes={PENDING_RESOLUTION}
        />
      )
    );
    expect(readPass(renderer).factor).toBe(2);
  });

  it("are none without a camera, though the world's hold an auto exposure (renderer_scene_cull.cpp:3645)", async () => {
    const renderer = await ReactThreeTestRenderer.create(
      inRoot(
        <>
          <WorldEnvironmentAt order={[0]} cameraAttributes={withAutoExposure(AUTO_EXPOSURE)} />
          <ViewportPassAttributes path="Root/View">
            <Reader name="PassReader" />
          </ViewportPassAttributes>
        </>
      )
    );
    expect(readPass(renderer)).toEqual({ factor: 1, autoExposure: null });
  });

  it('are none for a camera of a nested viewport', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      passIn(
        <CameraAt
          order={[2]}
          path="Root/View/Inner/Camera3D"
          viewport="Root/View/Inner"
          cameraAttributes={attributes(5)}
        />
      )
    );
    expect(readPass(renderer).factor).toBe(1);
  });

  it('are none for a camera of another viewport', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      passIn(
        <CameraAt
          order={[2]}
          path="Root/Other/Camera3D"
          viewport="Root/Other"
          cameraAttributes={attributes(5)}
        />
      )
    );
    expect(readPass(renderer).factor).toBe(1);
  });
});

describe('usePublishCameraAttributes', () => {
  it('refuses a WorldEnvironment outside any world', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(
      ReactThreeTestRenderer.create(<Publishing cameraAttributes={NO_RESOLUTION} env={NO_RESOLUTION} />)
    ).rejects.toThrow(/expected a world environment scope/);
  });
});

it('normalizes a shared SubViewport by its own camera', async () => {
  const attributes = decodeCameraAttributes(
    'CameraAttributesPhysical',
    { exposure_multiplier: '2', exposure_aperture: '8' },
    true
  );
  const r = await ReactThreeTestRenderer.create(
    passIn(
      <CameraAt
        order={[2]}
        path="Root/View/Camera3D"
        viewport="Root/View"
        cameraAttributes={{ status: 'resolved', attributes }}
      />
    )
  );
  expect(readPass(r).factor).toBe(2 / 7680);
  expect(read(r).factor).toBe(3);
  await r.unmount();
});
