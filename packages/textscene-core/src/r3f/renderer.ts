/**
 * The entry that `@textscene/renderer` bundles: the react-three-fiber renderer without the
 * previewer UI. It exports only the public API, since each name here is a promise to every
 * consumer of the package.
 */

// Every node-type component registers itself on first import.
import './nodes/index.js';

export { openScene, type Scene } from '../scene/openScene.js';
export type { GlbPart, NodeHandle } from '../scene/nodeHandle.js';
export type { EditorCameraNode } from './editorView/editorCamera/editorCameras.js';
export type { CameraState } from '../scene/viewportCameras.js';
export type { SceneFailure, SceneFile, SceneFileFailure, SceneFileState } from '../scene/sceneFiles.js';
export { variant, type SceneValue, type Variant } from '../scene/variant.js';
export { mountScene, type View, type ViewOptions, type ViewUpdate } from './mountScene.js';
export type { ViewFreelook, ViewLoading, ViewStatus } from './viewStatus/viewStatus.js';
export type { BootSplash } from '../parser/projectBootSplash.js';
export type { UndrawnNode } from './viewStatus/undrawnNodes.js';
export type { ViewportMode } from './viewportMode.js';
export type { ViewShow, ViewQuality } from '@textscene/utils/viewShow';
export { TscnCanvas, type CanvasView } from './TscnCanvas.js';
export type { ResourceProvider } from '../resources/ResourceProvider.js';
export { serveRenderWorker, type RenderWorkerOptions } from './renderThread/renderWorker.js';
export type { RenderWorkerHandle } from './renderThread/renderThread.js';
export { configureJobWorkers, type JobWidth } from '../workers/jobPolicy.js';
