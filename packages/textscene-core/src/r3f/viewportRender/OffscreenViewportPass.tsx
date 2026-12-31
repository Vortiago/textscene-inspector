/**
 * Owns a sub-viewport's render target, drives its offscreen pass and publishes the result.
 */

import { lazy, useCallback, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { createPortal, useThree } from '@react-three/fiber';
import { CanvasWorldContext, useCanvasWorld, useDrawCanvasWorld } from '../environment/canvasWorldScene';
import {
  CanvasWorldScope,
  SharedWorldEnvironmentScope,
  ViewportPassEnvironment,
  WorldEnvironmentScope,
} from '../environment/WorldEnvironmentScope';
import { drawWith } from '../environment/sceneEnvironment';
import type { CanvasColorSpace } from '../canvasColorSpace';
import { CanvasSpaceProvider } from '../canvasRootScope';
import { WorldRootProvider } from '../parentSpaceScope';
import * as THREE from 'three';

import type { NodeComponentProps } from '../NodeComponentRegistry';
import { ViewportDescriptionProvider } from './viewportDescriptionContext';
import { CanvasOverWorldScopeProvider } from './canvasOverWorldScope';
import { CanvasWorkspaceProvider } from '../contexts/CanvasWorkspaceContext';
import { useSceneShadowFit } from '../SceneShadowFitter';
import { useSceneDepthPrepass } from '../depthPrepass/SceneDepthPrepass';
import { useSceneBackBuffers } from '../backBuffers/SceneBackBuffers';
import type { ViewportShadowAtlas } from '../../shaders/shadows/positional/viewportShadowAtlas';
import { useViewportShadowAtlas } from '../positionalShadow/useViewportShadowAtlas';
import { World2DLightingBoundary } from '../lighting2d/World2DLightingBoundary';
import { CanvasLightPass } from '../lighting2d/CanvasLightPass';
import { createViewportLightPassHost } from './viewportLightPassHost';
import type { LightPassHost } from '../lighting2d/lightPassHost';
import { viewportTransfer } from '../texelCopy';
import type { createCanvasFrame } from '../world2D/canvasFrame';
import type { EnvironmentSettings } from '../../resources/environment/types';
import type { Rgba } from '../../godot/math/math';
import {
  applyOrthoFrame,
  godotCanvasPlacement,
  frameOverView,
  orthoFrameForCamera2D,
  orthoFrameForSize,
  cameraAtPath,
  camera2DAtPath,
  viewportAspect,
} from './viewportFraming';
import { createCanvasTarget, createSceneTarget } from '../offscreen/targets';
import { BLACK, renderToOffscreenTarget } from '../offscreen/draw';
import {
  CanvasFrameStepsProvider,
  createCanvasFrameSteps,
  runCanvasFrame,
  type CanvasFrameSteps,
} from '../world2D/canvasFrameSequence';
import { viewportCanvasColorSpace } from './viewportTargetOptions';
import { OffscreenToneMapStage, type OffscreenToneMap } from '../environment/offscreenToneMap';
import { ViewportPassAttributes } from '../environment/worldExposure';
import { useCurrentCamera2D } from '../currentCamera';
import type { Camera2DTag } from './camera2DView';
import { fitToAspect, fittedAspect } from './projectionFit';
import { PendingSuspense } from '../../resources/PendingSuspense';
import { usePublishViewportPass } from './usePublishViewportPass';
import { useGatedViewport } from './useGatedViewport';
import type { RenderClear } from './renderGate';
import { useCanvasPass } from './useCanvasPass';
import type { SubViewportProperties } from '../../nodes/viewport/subviewport/types';
import type { Vector2 } from '../../godot/math/vector';
import { useProjectClearColor } from '../useProjectClearColor.js';
import type { ViewportDescription } from './viewportDescription';
import { renderScene3D } from '../sceneCull/renderScene3D';
import { frameOnScreen } from '../canvasShader/sceneScreen';
import { drawWorld, type WorldRender } from './worldRender';
import { useDisposeOnRelease } from '../useDisposeOnRelease';
import { hideEditorHelpers, showObjects } from '../editorHelpers';
import { snappedView } from './canvasSnap';
import { viewAnchorMatrix } from '../viewportLayerAnchor';
import { drawCanvasKeys } from '../canvasKeyWindow';
import { BackgroundMode } from '../../godot/scene/environment';
import { canvasBackdropBound, drawOverBackground, isBehindWorld, isOverWorld } from './canvasBackdrop';
import { useBackdropTarget } from './useBackdropTarget';
import { canvasLayerRanks } from '../canvasPaintOrder';
import { countViewDraw } from '../frameProfile/viewDraw';
import { ROOT_VIEWPORT_PATH } from '../contexts/EnclosingViewportContext';

const CanvasOverWorld = lazy(() =>
  import('./CanvasOverWorld.js').then((m) => ({ default: m.CanvasOverWorld }))
);

export interface OffscreenViewportPassProps extends NodeComponentProps {
  path: string;
  size: Vector2;
  /** The pixels Godot renders, before the cap: the 3D camera's aspect. */
  renderSize: Vector2;
  /** The viewport's visible rect, which a Camera2D centres in. `size` is the capped target. */
  layoutSize: Vector2;
  /** The canvas units the target shows, which frame the canvas: `layoutSize` unless a window scales its content. */
  viewSize: Vector2;
  kind: '2d' | '3d';
  rendersInline: boolean;
  /** The tint of this viewport's own canvas, where its light accumulation starts. */
  canvasModulate: Rgba;
  /** The 2D items and Controls a 3D pass draws over its world in one tree-order draw, else null. */
  canvasOverWorld: ReactNode | null;
  /** Whether the subtree holds a 2D item, which the viewport's World2D lights. */
  holdsCanvasItems: boolean;
  /** A SubViewport's from its properties, the root's from the project. */
  viewport: ViewportDescription;
}

/**
 * Owns the render target, drives the offscreen pass and publishes the result.
 * A separate component, so a Control-only sub-viewport mounts none of its hooks
 * and leaves the key to `ControlRasterPass.tsx`.
 */
export function OffscreenViewportPass({
  node,
  path,
  size,
  renderSize,
  layoutSize,
  viewSize,
  kind,
  rendersInline,
  canvasModulate,
  canvasOverWorld,
  holdsCanvasItems,
  viewport,
  children,
}: OffscreenViewportPassProps) {
  const properties = node.properties as SubViewportProperties;
  const { own_world_3d: ownWorld3D, snap_2d_transforms_to_pixel: snapsTransforms } = properties;
  const transparentBg = viewport.transparentBackground;
  const { x: width, y: height } = size;

  const gl = useThree((state) => state.gl);
  const clearColor = useProjectClearColor();
  const mainScene = useThree((state) => state.scene);
  const canvasCamera = useThree((state) => state.camera);
  // A portalled 3D pass in a shared world draws the canvas's world, which owns its scene's lights.
  const portals3D = kind === '3d' && !rendersInline;
  const canvasWorld = useCanvasWorld();
  const drawnCanvasWorld = portals3D && !ownWorld3D ? canvasWorld : null;
  useDrawCanvasWorld(drawnCanvasWorld);
  // The scene the pass draws: the parent's for an inline pass, else the one the portal fills.
  const passScene = useMemo(
    () => (rendersInline ? mainScene : (drawnCanvasWorld?.scene ?? createPassScene(node.name, 'offscreen'))),
    [rendersInline, mainScene, drawnCanvasWorld, node.name]
  );

  const canvasSpace = viewportCanvasColorSpace(properties);
  // One sample: a 3D pass multisamples its world buffer, and a 2D pass its canvas frame.
  const target = useMemo(
    () =>
      kind === '3d'
        ? createSceneTarget(width, height, node.name, canvasSpace)
        : createCanvasTarget(width, height, node.name, canvasSpace),
    [kind, width, height, node.name, canvasSpace]
  );
  useDisposeOnRelease(target);
  const { gate, clearMode, renderState } = useGatedViewport(path, properties);
  const drawsCanvasOverWorld = canvasOverWorld !== null;
  const msaaMode = kind === '3d' ? viewport.msaa3D : viewport.msaa2D;
  // Written only by the stage below while it is mounted.
  const toneMapStage = useRef<OffscreenToneMap | null>(null);
  // Godot tonemaps through the Environment of the world `find_world_3d()` resolves, so the stage
  // mounts in that world: beside an inline pass, and inside a portal, whose scope answers for both.
  // It reads the attributes and the Environment of this pass's own camera, which the world draws with.
  const stage =
    kind === '3d' ? (
      <ViewportPassAttributes path={path}>
        <ViewportPassEnvironment>
          <OffscreenToneMapStage
            stage={toneMapStage}
            target={target}
            msaaMode={msaaMode}
            width={width}
            height={height}
            transparentBackground={transparentBg}
            usesDebanding={viewport.usesDebanding}
            usesFxaa={viewport.usesFxaa}
            drawsEffects={viewport.debugDraw.drawsEffects}
            name={node.name}
          />
        </ViewportPassEnvironment>
      </ViewportPassAttributes>
    ) : null;
  // A 3D portal of its own world renders its lights only through this pass, so it fits them itself
  // and draws its own depth prepass. An inline pass renders the parent scene, which its own canvas
  // serves, the canvas's world serves its own scene, and a 2D portal holds no 3D surface.
  const portalLightScene = portals3D && !drawnCanvasWorld ? passScene : null;
  useSceneShadowFit(portalLightScene, viewport.positionalShadowAtlas);
  useSceneDepthPrepass(portalLightScene);
  useSceneBackBuffers(portalLightScene);
  const shadowAtlas = useViewportShadowAtlas(viewport.positionalShadowAtlas);
  const { worldRender, canvasRender } = useWorldRenders(viewport, shadowAtlas, viewSize);

  // Both canvas draws take the viewport's `msaa_2d`: the 2D world's and the Controls'.
  const canvasMsaaMode = viewport.msaa2D;
  const { camera: orthoCamera, frame } = useCanvasPass(
    viewSize.x,
    viewSize.y,
    kind === '2d' || drawsCanvasOverWorld ? canvasMsaaMode : 0,
    canvasSpace
  );
  const backdropTarget = useBackdropTarget(width, height, node.name, canvasSpace);
  const canvasLayers = useMemo(() => canvasLayerRanks(node.children), [node]);
  // The scene the canvas of a 3D pass draws into, apart from the world's.
  const canvasScene = useMemo(
    () => (drawsCanvasOverWorld ? createPassScene(node.name, 'canvas') : null),
    [drawsCanvasOverWorld, node.name]
  );
  // This viewport's own World2D is lit by its own pass, run below once the camera is framed.
  // A resize reaches the host through `resize`, which keeps the host and the context it feeds.
  const firstSize = useRef(size).current;
  const litCanvasScene = kind === '2d' ? passScene : holdsCanvasItems ? canvasScene : null;
  const lightHost = useMemo(
    () => (litCanvasScene ? createViewportLightPassHost(litCanvasScene, orthoCamera, path, firstSize) : null),
    [litCanvasScene, orthoCamera, path, firstSize]
  );
  useLayoutEffect(() => lightHost?.resize(size), [lightHost, size]);
  // The steps of this viewport's canvas, which its shadow samplers join. With no lit canvas they
  // hold no light pass.
  const frameSteps = useMemo(() => canvasFrameStepsOf(lightHost), [lightHost]);

  // The canvas items of a viewport draw after its 3D render, into the same target. In sRGB, the frame's
  // bytes return to the SRGB8_ALPHA8 storage decoded, which the hardware encodes back to the same
  // bytes. A linear frame returns to the half-float storage as it is.
  const canvasFrameTransfer = canvasSpace.isLinear ? 'none' : 'decode';
  const canvasFramePass = useMemo(
    (): CanvasFramePass => ({
      frame,
      gl,
      scene: canvasScene!,
      camera: orthoCamera,
      colour: 'none',
      isTransparent: false,
    }),
    [frame, gl, canvasScene, orthoCamera]
  );
  // `inWindow` null draws every layer, which no BG_CANVAS split asks for.
  const renderCanvas = useCallback(
    (into: THREE.WebGLRenderTarget, color: THREE.Color, inWindow: ((key: number) => boolean) | null) =>
      renderToOffscreenTarget(gl, {
        target: into,
        clearColor: color,
        transparentBg,
        /** @perFrame */
        draw: () => {
          canvasFramePass.colour = canvasFrameTransfer;
          canvasFramePass.isTransparent = transparentBg;
          if (inWindow) drawCanvasKeys(canvasScene!, inWindow, renderCanvasFrame, canvasFramePass);
          else renderCanvasFrame(canvasFramePass);
        },
      }),
    [gl, transparentBg, canvasScene, canvasFrameTransfer, canvasFramePass]
  );
  const worldPass = useMemo(
    (): WorldPass => ({
      gl,
      scene: passScene,
      camera: orthoCamera,
      environment: null,
      exposure: null,
      backdrop: null,
      countsView: path === ROOT_VIEWPORT_PATH,
    }),
    [gl, passScene, orthoCamera, path]
  );

  // Godot draws a viewport's canvas through its canvas transform, the identity until a Camera2D in
  // the subtree makes itself current, so the pass narrows this camera to that view each frame.
  const camera2DPath = useCurrentCamera2D(path);
  const backdropAnchor = useRef<THREE.Group>(null);
  const anchorBackdrop = useCallback(() => {
    const anchor = backdropAnchor.current;
    if (!anchor) return;
    viewAnchorMatrix(orthoCamera, viewSize, anchor.matrix);
    anchor.matrixWorldNeedsUpdate = true;
  }, [orthoCamera, viewSize]);
  const frameCanvas = useCallback(
    (canvas: THREE.Scene) => {
      // The camera's world matrix is what carries an instanced sub-scene's
      // transform, and nothing has refreshed it yet this frame: `gl.render`
      // updates matrices, and this pass runs before the main one.
      canvas.updateMatrixWorld(true);
      const camera2d = camera2DAtPath(canvas, camera2DPath);
      const tag = camera2d?.userData.camera2d as Camera2DTag | undefined;
      const framed =
        camera2d && tag
          ? orthoFrameForCamera2D(tag, godotCanvasPlacement(camera2d), layoutSize)
          : orthoFrameForSize(layoutSize);
      canvasRender.canvasSnap = snapsTransforms
        ? { view: framed, canvasSize: layoutSize, viewportSize: renderSize }
        : undefined;
      const drawn = canvasRender.canvasSnap ? snappedView(canvasRender.canvasSnap) : framed;
      applyOrthoFrame(orthoCamera, frameOverView(drawn, layoutSize, viewSize));
      frameOnScreen(canvas, orthoCamera, size);
      anchorBackdrop();
    },
    [
      orthoCamera,
      layoutSize,
      viewSize,
      size,
      renderSize,
      anchorBackdrop,
      camera2DPath,
      canvasRender,
      snapsTransforms,
    ]
  );

  const drawPass = useCallback(() => {
    const toneMap = kind === '3d' ? toneMapStage.current : null;
    const clear = renderState.beginRender(clearMode, clearColor);
    const worldCamera = toneMap ? cameraAtPath(passScene, toneMap.cameraPath) : null;
    const worldBackground = toneMap?.environment?.background;
    // `renderer_viewport.cpp:650-658`
    const isEmptyWorld = !worldCamera && worldBackground?.mode === BackgroundMode.BG_CANVAS;
    const camera = !toneMap || isEmptyWorld ? orthoCamera : worldCamera;
    const rendersWorld = toneMap !== null && camera !== null;
    const exposure = toneMap?.exposure ?? null;
    // Under BG_CANVAS the layers below `behindTo` draw first, and the world shows them as its background.
    const background = camera ? worldBackground : undefined;
    const drawsBackground = !rendersWorld || viewport.debugDraw.drawsBackground;
    const behindTo = canvasScene ? canvasBackdropBound(background, canvasLayers) : null;
    const backdrop = backdropTarget(behindTo !== null && drawsBackground);
    if (backdrop) renderCanvas(backdrop, clear.color, isBehindWorld(behindTo!));
    const keepsColor = drawsBackground && background?.mode === BackgroundMode.BG_KEEP;
    const clearsToOwnColor = drawsBackground && showsOwnColor(background, behindTo !== null);

    // Godot's rendered size, not the 2D override (`renderer_viewport.cpp:318`). The canvas gets its own back.
    const aspect = viewportAspect(renderSize);
    const restoreAspect = camera === canvasCamera ? fittedAspect(camera) : null;
    if (camera && fittedAspect(camera) !== aspect) fitToAspect(camera, aspect);

    try {
      renderToOffscreenTarget(gl, {
        target: rendersWorld ? toneMap.worldBuffer : target,
        clearColor: clearsToOwnColor ? clear.color : BLACK,
        transparentBg,
        keepsColor,
        // No camera is not an error: Godot renders the clear colour and nothing else.
        /** @perFrame */
        draw: () => {
          // A 3D pass clears its target itself where no render will, as `CanvasFrame.render`
          // explains. A 2D pass copies over it.
          const rendersClear = camera !== null && gl.autoClear;
          if (kind === '3d' && !rendersClear) gl.clear(!keepsColor, true, true);
          if (!camera) return;
          const hiddenChrome = viewport.drawsEditorChrome ? null : hideEditorHelpers(passScene);
          try {
            if (kind === '2d') {
              frame.draw(gl, passScene, camera, clear.clears, viewportTransfer('none', transparentBg));
              return;
            }
            worldPass.scene = isEmptyWorld ? EMPTY_WORLD : passScene;
            worldPass.camera = camera;
            worldPass.environment = toneMap!.environment;
            worldPass.exposure = exposure;
            worldPass.backdrop = backdrop ? backdrop.texture : null;
            drawWorld(worldRender, isEmptyWorld ? drawOverBackdrop : drawWithEnvironment, worldPass);
          } finally {
            if (hiddenChrome) showObjects(hiddenChrome);
          }
        },
      });
      if (rendersWorld) toneMap.toneMap(worldCamera);
      if (canvasScene) renderCanvas(target, clear.color, behindTo === null ? null : isOverWorld(behindTo));
    } finally {
      if (camera && restoreAspect !== null && restoreAspect !== aspect) fitToAspect(camera, restoreAspect);
    }
    return clear;
  }, [
    canvasCamera,
    passScene,
    kind,
    orthoCamera,
    gl,
    target,
    frame,
    viewport,
    worldRender,
    clearColor,
    transparentBg,
    renderSize,
    canvasScene,
    renderCanvas,
    backdropTarget,
    canvasLayers,
    renderState,
    clearMode,
    worldPass,
  ]);

  // The camera is framed before the canvas runs its steps: the light pass reads it.
  const renderPass = useMemo(() => {
    let clear: RenderClear | null = null;
    const draw = () => {
      clear = drawPass();
    };
    const drawCanvas = () => runCanvasFrame(gl, frameSteps, canvasScene ?? passScene, draw);
    return (): RenderClear | null => {
      // A 3D pass waits for its stage, which mounts before the frame that first publishes the target.
      if (kind === '3d' && !toneMapStage.current) return null;
      if (kind === '2d') frameCanvas(passScene);
      if (canvasScene) frameCanvas(canvasScene);
      // A plain 3D pass needs no canvas steps or second walk of the world.
      const worldOnly =
        kind === '3d' &&
        !canvasScene &&
        !frameSteps.lightPass &&
        !frameSteps.recordWriters.size &&
        !frameSteps.shadowSamplers.size;
      clear = null;
      drawWorld(canvasRender, worldOnly ? draw : drawCanvas);
      return clear;
    };
  }, [kind, frameCanvas, passScene, canvasScene, frameSteps, drawPass, canvasRender, gl]);

  // Consumers sample the texture directly. The ordered driver runs every
  // non-cyclic pass before R3F's own render, so a sampler sees this frame's
  // content, even on the frame the target is first published.
  usePublishViewportPass({
    path,
    node,
    target,
    width,
    height,
    isTransparent: transparentBg,
    gate,
    renderState,
    render: renderPass,
  });

  const canvasBackdropAndItems = canvasOverWorld ? (
    <>
      <PendingSuspense>
        <CanvasOverWorld world={target.texture} size={viewSize} anchor={backdropAnchor} />
      </PendingSuspense>
      <CanvasOverWorldScopeProvider>{canvasOverWorld}</CanvasOverWorldScopeProvider>
    </>
  ) : null;
  const canvasPortal =
    canvasScene &&
    createPortal(
      <CanvasWorkspaceProvider workspace="2d">
        <WorldRootProvider value={canvasScene}>
          <CanvasSpaceProvider value={null}>
            <LitCanvas
              host={lightHost}
              steps={frameSteps}
              canvasModulate={canvasModulate}
              space={canvasSpace}
            >
              {canvasBackdropAndItems}
            </LitCanvas>
          </CanvasSpaceProvider>
        </WorldRootProvider>
      </CanvasWorkspaceProvider>,
      canvasScene
    );
  if (rendersInline) {
    return (
      <>
        {stage}
        {canvasPortal}
      </>
    );
  }
  const WorldScope = !ownWorld3D
    ? SharedWorldEnvironmentScope
    : kind === '2d'
      ? OwnCanvasWorldScope
      : OwnWorldEnvironmentScope;
  // The portal declares the workspace its content needs, not the host's, which
  // could drop it. The portal scene is detached, so no host CanvasItem transform
  // reaches it and a canvas root inside cancels nothing (`canvasRootScope.tsx`).
  // It is the world a node inside escapes to, too (`parentSpaceScope.tsx`). A WorldEnvironment
  // inside applies to an own world, and to the parent's world through a shared one.
  const portal = createPortal(
    <CanvasWorkspaceProvider workspace={kind === '3d' ? '3d' : '2d'}>
      <ViewportDescriptionProvider description={viewport}>
        <WorldRootProvider value={passScene}>
          <WorldScope>
            {stage}
            <CanvasSpaceProvider value={null}>
              <LitCanvas
                host={kind === '2d' ? lightHost : null}
                steps={frameSteps}
                canvasModulate={canvasModulate}
                space={canvasSpace}
              >
                {children}
              </LitCanvas>
            </CanvasSpaceProvider>
          </WorldScope>
        </WorldRootProvider>
      </ViewportDescriptionProvider>
    </CanvasWorkspaceProvider>,
    passScene
  );
  return (
    <>
      {canvasPortal}
      {portal}
    </>
  );
}

/**
 * `render_forward_clustered.cpp:1981-2036`
 * @perFrame
 */
function showsOwnColor(
  background: EnvironmentSettings['background'] | undefined,
  hasLayersBehind: boolean
): boolean {
  if (!background || background.mode === BackgroundMode.BG_CLEAR_COLOR) return true;
  return background.mode === BackgroundMode.BG_CANVAS && !hasLayersBehind;
}

/** What one frame draws of a pass's canvas. Written only by the pass's canvas draw, and read inside it. */
interface CanvasFramePass {
  frame: ReturnType<typeof createCanvasFrame>;
  gl: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.Camera;
  colour: 'none' | 'decode';
  isTransparent: boolean;
}

/** @perFrame */
function renderCanvasFrame({ frame, gl, scene, camera, colour, isTransparent }: CanvasFramePass): void {
  frame.render(gl, scene, camera, viewportTransfer(colour, isTransparent));
}

/** What a viewport under Canvas with no camera draws over the layers behind its world. */
const EMPTY_WORLD = new THREE.Scene();

/** What one frame draws of a pass's world. Written only by the pass's draw, and read inside it. */
interface WorldPass {
  gl: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.Camera;
  environment: EnvironmentSettings | null;
  exposure: number | null;
  /** The canvas layers behind the world, which show as its background, or null for none. */
  backdrop: THREE.Texture | null;
  /** The root viewport's world draw is the one Godot's monitor counts. */
  countsView: boolean;
}

/** @perFrame */
function drawWithEnvironment(pass: WorldPass): void {
  drawWith(pass.scene, pass.environment, pass.exposure, drawOverBackdrop, pass);
}

/** @perFrame */
function drawOverBackdrop(pass: WorldPass): void {
  if (pass.backdrop) drawOverBackground(pass.scene, pass.backdrop, drawCountedView, pass);
  else drawCountedView(pass);
}

/** @perFrame */
function drawCountedView(pass: WorldPass): void {
  if (pass.countsView) countViewDraw(pass.gl, pass.scene, drawScene, pass);
  else drawScene(pass);
}

/** @perFrame */
function drawScene({ gl, scene, camera }: WorldPass): void {
  renderScene3D(gl, scene, camera);
}

/** A canvas lit by its viewport's light pass, or unlit with no `host`: its `steps` run either way. */
function LitCanvas({
  host,
  steps,
  canvasModulate,
  space,
  children,
}: {
  host: LightPassHost | null;
  steps: CanvasFrameSteps;
  canvasModulate: Rgba;
  space: CanvasColorSpace;
  children: ReactNode;
}) {
  return (
    <CanvasFrameStepsProvider steps={steps}>
      {host ? (
        <CanvasLightPass host={host} canvasModulate={canvasModulate} space={space}>
          {children}
        </CanvasLightPass>
      ) : (
        <World2DLightingBoundary canvasModulate={canvasModulate} space={space}>
          {children}
        </World2DLightingBoundary>
      )}
    </CanvasFrameStepsProvider>
  );
}

/** The pass's 3D world draw, and the canvas draw around the whole pass. */
function useWorldRenders(
  viewport: ViewportDescription,
  shadowAtlas: ViewportShadowAtlas,
  viewSize: Vector2
): { worldRender: WorldRender; canvasRender: WorldRender } {
  return useMemo(
    () => ({
      worldRender: { viewport, shadowAtlas, canvasView: null },
      canvasRender: { viewport, shadowAtlas, canvasView: viewSize },
    }),
    [viewport, shadowAtlas, viewSize]
  );
}

/** A detached scene a pass fills through a portal: the world's (`offscreen`) or the canvas's (`canvas`). */
function createPassScene(name: string, role: 'offscreen' | 'canvas'): THREE.Scene {
  const scene = new THREE.Scene();
  scene.name = `${name}::${role}`;
  return scene;
}

/**
 * The world of a viewport with `own_world_3d`. It hides the enclosing canvas's world, so a shared
 * viewport nested below reaches this world, as `find_world_3d()` does (`viewport.cpp:4670-4681`).
 */
function OwnWorldEnvironmentScope({ children }: { children: ReactNode }) {
  return (
    <WorldEnvironmentScope world="subViewport">
      <CanvasWorldContext.Provider value={null}>{children}</CanvasWorldContext.Provider>
    </WorldEnvironmentScope>
  );
}

/** An own world drawn as a 2D canvas, whose shared viewports draw its World3D, not the parent's. */
export function OwnCanvasWorldScope({ children }: { children: ReactNode }) {
  return (
    <OwnWorldEnvironmentScope>
      <CanvasWorldScope>{children}</CanvasWorldScope>
    </OwnWorldEnvironmentScope>
  );
}

/** The steps of a viewport's canvas, whose light step runs `host`, or no light step with no host. */
function canvasFrameStepsOf(host: LightPassHost | null): CanvasFrameSteps {
  const steps = createCanvasFrameSteps();
  if (host) steps.lightPass = () => host.run.current?.();
  return steps;
}
