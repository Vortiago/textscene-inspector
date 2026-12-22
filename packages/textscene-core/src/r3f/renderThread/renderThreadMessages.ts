import type { ViewQuality, ViewShow } from '@textscene/utils/viewShow';
import type { ViewportMode } from '../viewportMode.js';
import type { SceneCommand } from '../../scene/sceneCommands.js';
import type { PageEnvironment } from '../../utils/pageEnvironment.js';
import type { ImagePixels } from '../../resources/formats/image/imagePixels.js';
import type { ContentBox } from '../controls/native/text/svg/contentBox/contentBox.js';
import type { SvgGlyphPlacement } from '../controls/native/text/svg/svgGlyphPlacement.js';
import type { World2DReads } from '../editorView/Canvas2DStage/FocusSelection2D.js';
import type { FreelookState } from '../editorView/freelook.js';
import type { StageView } from '../world2D/stageView.js';
import type { AnimationTransportProtocol } from './animationTransportRelay.js';
import type { CaptureProtocol } from './captureRelay.js';
import type { EditorCameraProtocol } from './editorCameraRelay.js';
import type { FrameRecorderProtocol } from './frameRecorderRelay.js';
import type { JobRecordingProtocol } from './jobRecordingRelay.js';
import type { PlaybackProtocol } from './playbackRelay.js';
import type { ProviderReach, RemoteProviderProtocol } from './remoteProvider.js';
import type { WorkerStatusReport } from './remoteViewStatus.js';
import type { WarningProtocol } from './warningRelay.js';
import type { World2DProtocol } from './WorkerWorld2D.js';

/** The page opened, or switched to, a scene: the worker opens its own copy, and its commands follow. */
export interface WorkerSceneOpen {
  rootScenePath: string;
  reach: ProviderReach;
}

/** The view's options as data: a node crosses as its path, and a callback as whether there is one. */
export interface WorkerViewOptions {
  visible?: boolean;
  camera?: string | null;
  show?: Partial<ViewShow>;
  quality?: Partial<ViewQuality>;
  /** As `selected`: undefined leaves the outline to the view, null outlines nothing. */
  selected?: string | null;
  hasOnSelect: boolean;
}

/** The canvas element's size in CSS pixels. */
export interface StageSize {
  width: number;
  height: number;
  /** The page's `devicePixelRatio`, which a worker has none of. */
  devicePixelRatio: number;
}

/** A new stage: a mode's canvas, transferred, which replaces the stage before it. */
export interface StageMount {
  /** Numbers the stage, so a late report of the stage it replaced settles nothing. */
  view: number;
  canvas: OffscreenCanvas;
  mode: ViewportMode;
  options: WorkerViewOptions;
  size: StageSize;
}

/** Where the page heard an input: on the stage's canvas, on its window, or on its document. */
export type StageInputScope = 'stage' | 'window' | 'document';

/** A page input event as data, its pointer in the stage's own CSS pixels. */
export interface StageInput {
  type: string;
  scope: StageInputScope;
  fields: Readonly<Record<string, string | number | boolean>>;
}

/** What the worker's stand-in element asks of the page's canvas, which owns the browser's answer. */
export type StageRequest =
  | { kind: 'pointerCapture'; pointerId: number; isCaptured: boolean }
  | { kind: 'pointerLock'; isLocked: boolean };

/** The messages of the view itself: the stage, its scene and its input. */
export interface ViewProtocol {
  page: {
    events: {
      environment: PageEnvironment;
      pageFrame: null;
      scene: WorkerSceneOpen;
      command: SceneCommand;
      mount: StageMount;
      options: WorkerViewOptions;
      resize: StageSize;
      input: StageInput;
      view2D: StageView;
      dispose: null;
    };
    serves: {
      decodeImage(url: string, scale: number): Promise<ImagePixels>;
      drawSvgGlyph(
        xml: string,
        box: ContentBox,
        placement: SvgGlyphPlacement
      ): Promise<Uint8ClampedArray | null>;
    };
  };
  worker: {
    events: {
      askFrame: null;
      status: WorkerStatusReport;
      failure: string;
      select: string | null;
      stageRequest: StageRequest;
      freelook: FreelookState | null;
    };
    serves: {
      rectOf2D: World2DReads['rectOf'];
      cameraView2D: World2DReads['cameraViewOf'];
      selectAt2D: World2DReads['selectAt'];
      assertCamera(path: string): void | Promise<void>;
    };
  };
}

/** Every message of the render channel: the view's, and each relay's. */
export type RenderProtocol = ViewProtocol &
  AnimationTransportProtocol &
  CaptureProtocol &
  EditorCameraProtocol &
  FrameRecorderProtocol &
  JobRecordingProtocol &
  PlaybackProtocol &
  RemoteProviderProtocol &
  WarningProtocol &
  World2DProtocol;
