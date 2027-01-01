import { lazy, useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { useThree } from '@react-three/fiber';
import type { TscnNode, TscnExternalResource, TscnInternalResource } from '../../parser/types.js';
import { CanvasWorkspaceProvider } from '../contexts/CanvasWorkspaceContext.js';
import { EditedRootProvider } from '../contexts/InstanceOwnersContext.js';
import { SceneResourcesProvider } from '../SceneResourcesContext.js';
import { useDispatchRoots } from '../contexts/HierarchyContext.js';
import { NodeDispatcher } from '../NodeDispatcher.js';
import { CanvasWorldScope } from '../environment/WorldEnvironmentScope.js';
import { world2DCameraPose, type World2DCamera } from './world2DCamera.js';
import type { StageView } from './stageView.js';
import type { ExternalStore } from '@textscene/utils/externalStore';
import { CanvasLighting2DProvider } from '../lighting2d/CanvasLighting2D.js';
import { useCanvasModulateColor } from '../canvasModulate.js';
import { ControlRasterLayer } from '../../nodes/viewport/subviewport/ControlRasterLayer.js';
import { ProjectClearColor } from '../ProjectClearColor.js';
import { CanvasFrameRender } from './CanvasFrameRender.js';
import { CanvasFrameStepsProvider, createCanvasFrameSteps } from './canvasFrameSequence.js';
import { PendingSuspense } from '../../resources/PendingSuspense.js';
import { useRootCanvasColorSpace } from '../viewportRender/viewportCanvasColorSpace.js';
import { YSortProvider } from '../contexts/YSortContext.js';
import { CanvasRendererScope } from '../canvasRenderer/CanvasRendererScope.js';
import { preloadCanvasShaderDraw } from '../canvasShader/loadCanvasShaderDraw.js';

// Through the controls barrel, whose side-effect imports register every Control
// type: the component file alone registers none. Lazy, so the registrations stay
// out of the initial bundle until a stage renders Controls.
const ControlCanvasLayer = lazy(() =>
  import('../controls/index.js').then((m) => ({ default: m.ControlCanvasLayer }))
);

export interface World2DCanvasProps {
  nodes: readonly TscnNode[];
  internalResources: readonly TscnInternalResource[];
  externalResources: readonly TscnExternalResource[];
  editableInstances?: readonly string[];
  /** Read outside React state, so a pan moves the camera without a render of the scene tree. */
  view: ExternalStore<StageView>;
  /** The 2D editor's own parts, which read the Controls the walk solves. */
  children?: ReactNode;
}

/** The pan places the camera itself: a React commit for each pan step is work no draw needs. */
function CameraRig({ view }: { view: ExternalStore<StageView> }) {
  const camera = useThree((s) => s.camera) as World2DCamera;
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  useLayoutEffect(() => {
    const place = () => {
      const { pan, zoom } = view.get();
      const pose = world2DCameraPose(pan, zoom, size.width, size.height);
      camera.position.set(pose.x, pose.y, 1000);
      camera.zoom = pose.zoom;
      camera.updateProjectionMatrix();
      invalidate();
    };
    place();
    return view.subscribe(place);
  }, [camera, view, size.width, size.height, invalidate]);
  return null;
}

export function World2DContents({
  nodes,
  internalResources,
  externalResources,
  editableInstances,
  view,
  children,
}: World2DCanvasProps) {
  const dispatchRoots = useDispatchRoots(nodes);
  const canvasModulate = useCanvasModulateColor(nodes);
  const canvasSpace = useRootCanvasColorSpace();
  const [frameSteps] = useState(createCanvasFrameSteps);
  // A first item would load it in the task its texture lands in.
  useEffect(preloadCanvasShaderDraw, []);
  return (
    <CanvasWorkspaceProvider workspace="2d">
      <CanvasRendererScope>
        <SceneResourcesProvider internalResources={internalResources} externalResources={externalResources}>
          <EditedRootProvider editableInstances={editableInstances}>
            <CameraRig view={view} />
            <ProjectClearColor />
            <CanvasFrameStepsProvider steps={frameSteps}>
              <CanvasFrameRender steps={frameSteps} />
              {/* The light accumulator starts from the canvas tint, the same pure
              function of `nodes` the dispatcher publishes to the items. */}
              <CanvasLighting2DProvider canvasModulate={canvasModulate} space={canvasSpace}>
                {/* One provider over both walks: a y-sorted node and the Controls beside it exchange origins and runs. */}
                <YSortProvider>
                  <CanvasWorldScope>
                    <NodeDispatcher nodes={dispatchRoots} />
                  </CanvasWorldScope>
                  {/* Inside the lighting provider, so a 2D light reaches a Control. */}
                  <PendingSuspense>
                    <ControlCanvasLayer nodes={nodes} />
                    {/* Below the same Suspense, so a read made before the Controls load waits for them. */}
                    {children}
                  </PendingSuspense>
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
}
