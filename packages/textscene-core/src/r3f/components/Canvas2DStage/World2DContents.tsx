import { lazy, memo, useLayoutEffect, useState } from 'react';
import { useThree } from '@react-three/fiber';
import type { TscnNode, TscnExternalResource, TscnInternalResource } from '../../../parser/types.js';
import type { Vector2 } from '../../../godot/math/vector.js';
import { CanvasWorkspaceProvider } from '../../contexts/CanvasWorkspaceContext.js';
import { EditedRootProvider } from '../../contexts/InstanceOwnersContext.js';
import { SceneResourcesProvider } from '../../SceneResourcesContext.js';
import { NodeDispatcher } from '../../NodeDispatcher.js';
import { CanvasWorldScope } from '../../environment/WorldEnvironmentScope.js';
import { useProjectSettings } from '../../contexts/ProjectSettingsContext.js';
import { world2DCameraPose, type World2DCamera } from './world2DCamera.js';
import { CanvasLighting2DProvider } from '../../lighting2d/CanvasLighting2D.js';
import { useCanvasModulateColor } from '../../canvasModulate.js';
import { ControlRasterLayer } from '../../../nodes/viewport/subviewport/ControlRasterLayer.js';
import { ProjectClearColor } from '../../ProjectClearColor.js';
import { CanvasFrameRender } from './CanvasFrameRender.js';
import { CanvasFrameStepsProvider, createCanvasFrameSteps } from './canvasFrameSequence.js';
import { PendingSuspense } from '../../../resources/PendingSuspense.js';
import { useRootCanvasColorSpace } from '../../rootCanvasColorSpace.js';
import { YSortProvider } from '../../contexts/YSortContext.js';
import { FocusSelection2D } from './FocusSelection2D.js';
import { CanvasRendererScope } from '../../canvasRenderer/CanvasRendererScope.js';

// Through the controls barrel, whose side-effect imports register every Control
// type: the component file alone registers none. Lazy, so the registrations stay
// out of the initial bundle until a stage renders Controls.
const ControlCanvasLayer = lazy(() =>
  import('../../controls/index.js').then((m) => ({ default: m.ControlCanvasLayer }))
);

export interface World2DCanvasProps {
  nodes: readonly TscnNode[];
  internalResources: readonly TscnInternalResource[];
  externalResources: readonly TscnExternalResource[];
  editableInstances?: readonly string[];
  pan: Vector2;
  zoom: number;
}

/** Keeps the ortho camera glued to the stage's pan and zoom, with the project's viewport at its origin. */
function CameraRig({ pan, zoom }: { pan: Vector2; zoom: number }) {
  const camera = useThree((s) => s.camera) as World2DCamera;
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  const { width: viewportWidth, height: viewportHeight } = useProjectSettings().viewportSize;
  useLayoutEffect(() => {
    // The design size under any window stretch: the stage is Godot's 2D reference, not the window.
    camera.viewportSize = { x: viewportWidth, y: viewportHeight };
    // A demand frameloop draws only when asked, and the screen built-ins read this size.
    invalidate();
  }, [camera, viewportWidth, viewportHeight, invalidate]);
  const { x: panX, y: panY } = pan;
  useLayoutEffect(() => {
    const pose = world2DCameraPose({ x: panX, y: panY }, zoom, size.width, size.height);
    camera.position.set(pose.x, pose.y, 1000);
    camera.zoom = pose.zoom;
    camera.updateProjectionMatrix();
  }, [camera, panX, panY, zoom, size.width, size.height]);
  return null;
}

export function World2DContents({ pan, zoom, ...scene }: World2DCanvasProps) {
  return (
    <>
      <CameraRig pan={pan} zoom={zoom} />
      <World2DScene {...scene} />
    </>
  );
}

type World2DSceneProps = Omit<World2DCanvasProps, 'pan' | 'zoom'>;

// Memoised apart from the camera: a pan moves the camera at each pointer move, not the scene's items.
const World2DScene = memo(function World2DScene({
  nodes,
  internalResources,
  externalResources,
  editableInstances,
}: World2DSceneProps) {
  const canvasModulate = useCanvasModulateColor(nodes);
  const canvasSpace = useRootCanvasColorSpace();
  const [frameSteps] = useState(createCanvasFrameSteps);
  return (
    <CanvasWorkspaceProvider workspace="2d">
      <CanvasRendererScope>
        <SceneResourcesProvider internalResources={internalResources} externalResources={externalResources}>
          <EditedRootProvider editableInstances={editableInstances}>
            <ProjectClearColor />
            <CanvasFrameStepsProvider steps={frameSteps}>
              <CanvasFrameRender steps={frameSteps} />
              {/* The light accumulator starts from the canvas tint, the same pure
              function of `nodes` the dispatcher publishes to the items. */}
              <CanvasLighting2DProvider canvasModulate={canvasModulate} space={canvasSpace}>
                {/* One provider over both walks: a y-sorted node and the Controls beside it exchange origins and runs. */}
                <YSortProvider>
                  <CanvasWorldScope>
                    <NodeDispatcher nodes={nodes} />
                  </CanvasWorldScope>
                  {/* Inside the lighting provider, so a 2D light reaches a Control. */}
                  <PendingSuspense>
                    <ControlCanvasLayer nodes={nodes} />
                  </PendingSuspense>
                  <FocusSelection2D />
                </YSortProvider>
                {/* A `ViewportTexture` consumer may sample its target whoever draws
                the on-screen Controls. */}
                <ControlRasterLayer
                  nodes={nodes}
                  internalResources={internalResources}
                  externalResources={externalResources}
                />
              </CanvasLighting2DProvider>
            </CanvasFrameStepsProvider>
          </EditedRootProvider>
        </SceneResourcesProvider>
      </CanvasRendererScope>
    </CanvasWorkspaceProvider>
  );
});
