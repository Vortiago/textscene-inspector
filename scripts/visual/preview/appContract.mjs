/** `tscn-web-source-pane` in apps/textscene-web/src/sourcePane.ts. */
export const SOURCE_PANE_STORAGE_KEY = 'tscn-web-source-pane';
/** `FRAME_ON_OPEN_STORAGE_KEY` in ViewportModeContext.tsx. */
export const FRAME_ON_OPEN_STORAGE_KEY = 'tsi.frameOnOpen';
/** `FIT_ON_OPEN_2D_STORAGE_KEY` in ViewportModeContext.tsx. A test pins it: a stale key refits. */
export const FIT_ON_OPEN_2D_STORAGE_KEY = 'tsi.fitOnOpen2D';
/** The start of `editorPoseStorageKey` in SceneOpening/editorPoses.ts: one key per scene of a project. */
export const EDITOR_POSE_STORAGE_PREFIX = 'tsi.editorPose:';
/** `VIEWPORT_MODE_STORAGE_KEY` in ViewportModeContext.tsx: a `Node`-rooted 2D scene claims no mode. */
export const VIEWPORT_MODE_STORAGE_KEY = 'tsi.viewportMode';
/** `SHOW_STORAGE_KEYS.gizmos` in ViewportModeContext.tsx, pinned by `previewServer.test.mjs`. */
export const SHOW_GIZMOS_STORAGE_KEY = 'tsi.showGizmos';
/** `SHOW_STORAGE_KEYS.performance` in ViewportModeContext.tsx, pinned the same way. */
export const SHOW_PERFORMANCE_STORAGE_KEY = 'tsi.showPerformance';
/** The Performance overlay's testids, in r3f/frameProfile/performanceTestIds.ts. */
export const PERFORMANCE_TESTIDS = {
  overlay: 'performance-overlay',
  steps: 'performance-step-timings',
  geometry: 'performance-step-geometry',
  frameMs: 'performance-frame',
  drawCalls: 'performance-draws',
  sceneRenders: 'performance-scene-renders',
  programs: 'performance-programs',
  loadMs: 'performance-load',
};

export const VIEWPORT = { width: 1280, height: 800 };

/** Godot's default project viewport (`projectSettingsParser.ts`), at the origin of the stage at zoom 1. */
export const CANVAS_2D_CAPTURE = {
  width: 1152,
  height: 648,
  // The frame fits inside the stage at zoom 1: the window minus the dock and the top bar.
  viewport: { width: 1600, height: 900 },
};

/** What the shell's dock and top bar take out of the window before the stage or canvas. */
export const SHELL_CHROME = { width: 325, height: 44 };

/** The browser window whose 3D canvas is `canvas` pixels, the shell's chrome included. */
export function windowForCanvas(canvas) {
  return {
    width: canvas.width + SHELL_CHROME.width,
    height: canvas.height + SHELL_CHROME.height,
  };
}

/**
 * The browser window a 2D capture of a frame this size needs. The stage lays the project rect out
 * at 1:1, so a larger one hangs past its edge (1280x720 misses by five pixels). It never shrinks
 * below the default, which the committed 2D goldens were captured through.
 */
export function canvas2DViewportFor(frame) {
  const { width, height } = CANVAS_2D_CAPTURE.viewport;
  if (!frame) return { width, height };
  return {
    width: Math.max(width, Math.ceil(frame.width) + SHELL_CHROME.width),
    height: Math.max(height, Math.ceil(frame.height) + SHELL_CHROME.height),
  };
}

/** The 2D stage's chrome, painted out for a capture (see `createCaptureContext`). */
export const CANVAS_2D_TESTIDS = {
  stage: 'canvas-2d-stage',
  frame: 'canvas-2d-frame',
  captureFrame: 'canvas-2d-capture-frame',
  zoom: 'canvas-2d-zoom',
  originAxisX: 'origin-axis-x',
  originAxisY: 'origin-axis-y',
  selection: 'canvas-2d-selection',
};

/**
 * The canvas element's size inside VIEWPORT after the shell's chrome, as `settleCanvas` returns it.
 * The Godot harness defaults to it, so a probe at (x, y) addresses the same point on both sides.
 */
export const CANVAS_CAPTURE = {
  width: VIEWPORT.width - SHELL_CHROME.width,
  height: VIEWPORT.height - SHELL_CHROME.height,
};
/** The canvas element's size on the 2D stage around a project rect: its window less the shell's chrome. */
export function canvas2DCanvasFor(frame) {
  const window = canvas2DViewportFor(frame);
  return { width: window.width - SHELL_CHROME.width, height: window.height - SHELL_CHROME.height };
}

export const CANVAS_2D_CANVAS = canvas2DCanvasFor(null);
export const NETWORK_IDLE_MS = 20000; // Ceiling for the app's own resource chain to go quiet.
// Past useFrameOnOpen's last timer (1100 ms). The convergence loop below waits out a later fit on settle.
export const SETTLE_INITIAL_MS = 1200;
// Convergence, the frames until the picture stops changing, may differ per side: Godot steps a
// fixed count of process frames, and ours captures until two are byte-identical.
export const SETTLE_INTERVAL_MS = 350;
export const SETTLE_MAX_ATTEMPTS = 12;

/**
 * The shell's "Building textures…" status (`TscnPreviewShell/statusTestIds.ts`).
 * It is attached while a procedural texture builds or uploads, and a capture waits for it
 * to detach, because a texture that lands later gives a stable, wrong frame.
 */
export const TEXTURE_WORK_STATUS_TESTID = 'texture-work-status';
// Ceiling for a wait on the texture work alone. A 4096² seamless noise texture builds and uploads
// in well under it. A capture waits on every loading status at once, under SCENE_LOAD_WAIT_MS.
export const TEXTURE_WORK_WAIT_MS = 120000;

/**
 * The shell's "Loading scene…" status (`TscnPreviewShell/statusTestIds.ts`). It is attached from
 * the scene's first render until the canvas has drawn it and its resources have landed, and it
 * gives way to the texture work status. The work budget check waits until neither is attached.
 */
export const SCENE_LOAD_STATUS_TESTID = 'scene-load-status';
/** The message a render worker sends the page for each frame it draws (`renderThread/renderWorker.tsx`). */
export const WORKER_FRAME_ASK = 'askFrame';
/** A render worker canvas until it draws the page's last change (`renderThread/markBusyWhileDrawing.ts`). */
export const WORKER_DRAWING_SELECTOR = 'canvas[data-render-thread][aria-busy="true"]';
/** The loading screen over the viewport (`LoadingScreen/LoadingScreen.tsx`) until the first whole frame. */
export const LOADING_SCREEN_TESTID = 'loading-screen';
/** The "Updating preview…" corner badge while the view draws an edit or a Display change. */
export const UPDATE_BADGE_TESTID = 'update-badge';
/**
 * The web previewer's "Loading scene…" status while it fetches the fixture
 * (`apps/textscene-web/src/fixtureLoadingTestId.ts`). Until the fetch ends the shell has no scene,
 * so it shows no scene load status, and the work budget check waits for this one too.
 */
export const FIXTURE_LOADING_TESTID = 'fixture-loading';
// No load can go this long without finishing work. A worker opening has a second interval at most.
export const SCENE_LOAD_WAIT_MS = 180000;

// Capture at SceneTree load. AnimatedTexture fixtures pause rendering-time playback or finish a one-shot.
export const SETTLE_SIM_SECONDS = 0;
