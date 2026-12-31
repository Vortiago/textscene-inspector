/**
 * The native (WebGL) render-to-texture publisher for a sub-viewport with no world content
 * (`viewportContentAt(…).kind === 'dom'`), which `<SubViewport>`'s own pass declines. It
 * mounts the Control walker into a detached scene, draws it through a fixed camera
 * framing the target rect, and publishes a texture consumers sample directly. A viewport
 * with no Control publishes the clear alone.
 */
import { Fragment, useCallback, useMemo } from 'react';
import { createPortal, useThree } from '@react-three/fiber';
import * as THREE from 'three';

import { projectRenderingMethod } from '../../../parser/projectSettingsParser.js';
import { useProjectSettings } from '../../../r3f/contexts/ProjectSettingsContext.js';
import { useViewportSize } from '../../../r3f/contexts/ViewportSizeContext.js';
import type { Vector2 } from '../../../godot/math/vector.js';
import { useViewportRect } from '../../../r3f/contexts/ViewportRectContext.js';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext.js';
import { SubViewportCanvasScope } from './SubViewportCanvasScope';
import { ViewportControls } from './ViewportControls.js';
import { YSortProvider } from '../../../r3f/contexts/YSortContext.js';
import { viewportTransfer } from '../../../r3f/texelCopy.js';
import { createCanvasTarget } from '../../../r3f/offscreen/targets.js';
import { renderToOffscreenTarget } from '../../../r3f/offscreen/draw.js';
import { useSubViewportCanvasColorSpace } from '../../../r3f/viewportRender/viewportCanvasColorSpace.js';
import { useSubViewportDescription } from '../../../r3f/viewportRender/useSubViewportDescription.js';
import { frameOnScreen } from '../../../r3f/canvasShader/sceneScreen.js';
import { drawWorld, type WorldRender } from '../../../r3f/viewportRender/worldRender.js';
import { useMultisampledTarget } from '../../../r3f/offscreen/multisampledTarget.js';
import { useCanvasPass } from '../../../r3f/viewportRender/useCanvasPass.js';
import { useResolvedGate } from '../../../r3f/viewportRender/useViewportGate.js';
import { usePublishViewportPass } from '../../../r3f/viewportRender/usePublishViewportPass.js';
import { useViewportRenderState } from '../../../r3f/viewportRender/useGatedViewport.js';
import type { ControlRasterViewport } from './controlRasterViewports.js';
import { viewportLayoutSize, viewportPassSizes } from './targetSize.js';
import { useEmbedderStretch } from './useEmbedderStretch.js';
import type { SubViewportProperties } from './types.js';
import { useProjectClearColor } from '../../../r3f/useProjectClearColor.js';
import { useCanvasModulateColor } from '../../../r3f/canvasModulate.js';
import { World2DLightingBoundary } from '../../../r3f/lighting2d/World2DLightingBoundary.js';
import { useStableVector2 } from '../../../r3f/hooks/useStableVector2';

export interface ControlRasterPassesProps {
  /** The sub-viewports with no world content found in the scene, each with its own resource scope (ADR-0009). */
  viewports: readonly ControlRasterViewport[];
}

/** One native offscreen pass per sub-viewport with no world content in the scene. */
export function ControlRasterPasses({ viewports }: ControlRasterPassesProps) {
  // The key as in `ViewportMount`: another renderer takes new targets.
  const renderingMethod = projectRenderingMethod(useProjectSettings().settings);
  return (
    <Fragment key={renderingMethod}>
      {viewports.map((viewport) => (
        <ControlRasterPass key={viewport.path} viewport={viewport} />
      ))}
    </Fragment>
  );
}

/** The visible size of the viewport around this one: its layout size, else the project's. */
function useEnclosingViewportSize(embedder: ControlRasterViewport['embedder']): Vector2 {
  const projectSize = useViewportSize();
  const forced = useViewportRect(embedder?.path ?? null);
  const layout = embedder ? viewportLayoutSize(embedder.node, forced) : projectSize;
  return useStableVector2(layout);
}

function ControlRasterPass({ viewport }: { viewport: ControlRasterViewport }) {
  const { path, node, inheritedRtl, themeOwners, embedder, internalResources, externalResources } = viewport;
  const gate = useResolvedGate(viewport.gate, path);

  const properties = node.properties as SubViewportProperties;
  const { render_target_clear_mode: clearMode } = properties;
  const description = useSubViewportDescription(properties);
  const sizes = viewportPassSizes(node, useViewportRect(path), useEmbedderStretch(embedder));
  const viewSize = useStableVector2(sizes.view);
  const canvasRender = useMemo<WorldRender>(
    () => ({ viewport: description, shadowAtlas: null, canvasView: viewSize }),
    [description, viewSize]
  );
  const transparentBg = canvasRender.viewport.transparentBackground;
  const targetSize = useStableVector2(sizes.target);
  const renderSize = useStableVector2(sizes.render);
  const { x: width, y: height } = targetSize;

  const gl = useThree((state) => state.gl);
  const clearColor = useProjectClearColor();

  const portalScene = useMemo(() => {
    const scene = new THREE.Scene();
    scene.name = `${node.name}::control-raster`;
    return scene;
  }, [node.name]);

  // Godot draws canvas items after the tonemap pass (`RendererViewport::_draw_viewport`), so the
  // target holds sRGB values with no curve, and a 3D consumer applies its curve once: a 0.5 grey
  // ColorRect reaches it as rgb(162), not a pre-tonemapped rgb(196).
  const canvasSpace = useSubViewportCanvasColorSpace(properties);
  const createTarget = useCallback(
    () => createCanvasTarget(width, height, node.name, canvasSpace),
    [width, height, node.name, canvasSpace]
  );
  // The frame takes the 2D buffer's multisampling, so the target it copies into never multisamples.
  const target = useMultisampledTarget(0, createTarget);
  const { camera, frame } = useCanvasPass(viewSize.x, viewSize.y, canvasRender.viewport.msaa2D, canvasSpace);

  const canvasModulate = useCanvasModulateColor(node.children);
  const controlsSize = useStableVector2(sizes.layout);
  const enclosingViewportSize = useEnclosingViewportSize(embedder);

  const renderState = useViewportRenderState(path, gate.updateMode);
  const renderPass = useCallback(() => {
    const clear = renderState.beginRender(clearMode, clearColor);
    frameOnScreen(portalScene, camera, targetSize);
    drawWorld(canvasRender, () =>
      renderToOffscreenTarget(gl, {
        target,
        clearColor: clear.color,
        transparentBg,
        draw: () =>
          frame.draw(gl, portalScene, camera, clear.clears, viewportTransfer('none', transparentBg)),
      })
    );
    return clear;
  }, [
    gl,
    target,
    frame,
    clearColor,
    clearMode,
    renderState,
    transparentBg,
    portalScene,
    camera,
    targetSize,
    canvasRender,
  ]);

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

  return createPortal(
    <SceneResourcesProvider internalResources={internalResources} externalResources={externalResources}>
      <World2DLightingBoundary canvasModulate={canvasModulate} space={canvasSpace}>
        <SubViewportCanvasScope properties={properties} size={renderSize}>
          {/* The viewport's canvas sorts its own y-sorted Controls, as a 2D viewport's does. */}
          <YSortProvider>
            <ViewportControls
              path={path}
              viewport={node}
              size={controlsSize}
              inheritedRtl={inheritedRtl}
              themeOwners={themeOwners}
              enclosingViewportSize={enclosingViewportSize}
            />
          </YSortProvider>
        </SubViewportCanvasScope>
      </World2DLightingBoundary>
    </SceneResourcesProvider>,
    portalScene
  );
}
