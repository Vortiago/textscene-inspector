import {
  checkEyeAndHover,
  EYE_AND_HOVER_FIXTURE,
  measureEyeAndHover,
  runEyeAndHoverScenario,
} from './eyeAndHoverScenario.mjs';
import { checkViewStatus, runViewStatusScenario, VIEW_STATUS_FIXTURE } from './viewStatusScenario.mjs';
import {
  checkLoadingScreen,
  LOADING_SCREEN_FIXTURE,
  runLoadingScreenScenario,
} from './loadingScreenScenario.mjs';
import {
  checkPerformanceRun,
  measurePerformanceRun,
  PERFORMANCE_RUN_FIXTURE,
  runPerformanceRunScenario,
} from './performanceRunScenario.mjs';
import { checkProfileSceneSwitch, runProfileSceneSwitch } from './profileSceneSwitchScenario.mjs';
import { checkProximity, runProximityScenario } from './proximityScenario.mjs';
import { checkViewKeys, measureViewKeys, runViewKeysScenario } from './viewKeysScenario.mjs';
import { checkFrameFit, measureFrameFit, runFrameFitScenario } from './frameFitScenario.mjs';
import { checkZoomButtons, measureZoomButtons, runZoomButtonsScenario } from './zoomButtonsScenario.mjs';
import { checkParseError, measureParseError, runParseErrorScenario } from './parseErrorScenario.mjs';
import { checkDragPan2D, measureDragPan2D, runDragPan2DScenario } from './dragPan2DScenario.mjs';
import { checkSelect2D, measureSelect2D, runSelect2DScenario } from './select2DScenario.mjs';
import {
  checkPanLightEdge2D,
  measurePanLightEdge2D,
  PAN_LIGHT_EDGE_FIXTURE,
  runPanLightEdge2DScenario,
} from './panLightEdge2DScenario.mjs';
import { inkStats } from '../vscode/pixels.mjs';
import { shardOf } from '../shards/shards.mjs';
import { longTasksAfterFirstReply, longTasksDuringTextureWork } from './textureWorkProbe.mjs';
import {
  checkBlockedControl,
  checkStalledControl,
  checkWorkerArm,
  checkSettleControl,
  DELAY_FIXTURE,
  LARGE_FIXTURE,
  LARGE_TRES_FIXTURE,
  runLongTaskArms,
  runSettleControl,
} from './textureWorkScenarios.mjs';
import { checkDiagnostics } from './diagnostics.mjs';
import { checkPhoneLayout, runPhoneScenario } from './phoneScenario.mjs';
import { checkUploadScenarios, runUploadScenarios } from './uploadScenarios.mjs';
import {
  CAMERA_PREVIEW_FIXTURE,
  checkCameraPreview,
  runCameraPreviewScenario,
} from './cameraPreviewScenario.mjs';
import { checkInGame, IN_GAME_FIXTURE, runInGameScenario } from './inGameScenario.mjs';
import { checkInGameStretch, runInGameStretchScenario, STRETCH_FIXTURE } from './inGameStretchScenario.mjs';
import { checkShaderTime, runShaderTimeScenario, SHADER_TIME_FIXTURE } from './shaderTimeScenario.mjs';
import {
  checkTileAnimation,
  runTileAnimationScenario,
  TILE_ANIMATION_FIXTURE,
} from './tileAnimationScenario.mjs';
import { checkShadowAtlas, runShadowAtlasScenario } from './shadowAtlasScenario.mjs';
import {
  checkParticlesPlay,
  PARTICLES_PLAY_FIXTURE,
  runParticlesPlayScenario,
} from './particlesPlayScenario.mjs';
import {
  CASES as CAMERA_BUTTON_CASES,
  checkCameraButtons,
  runCameraButtonsCase,
} from './cameraButtonsScenario.mjs';
import { checkInGameToolbar, runInGameToolbarScenario } from './inGameToolbarScenario.mjs';
import { checkModeSwitch, runModeSwitchScenario } from './modeSwitchScenario.mjs';
import { checkWorkspace, runWorkspaceScenario, WORKSPACE_FIXTURE } from './workspaceScenario.mjs';
import { checkSceneStats, runSceneStatsScenario } from './sceneStatsScenario.mjs';
import { checkTreeRows, runTreeRowsScenario, TREE_ROWS_FIXTURE } from './treeRowsScenario.mjs';
import { checkPanels, PANELS_FIXTURE, runPanelsScenario } from './panelsScenario.mjs';
import { checkReopen, runReopenScenario } from './reopenScenario.mjs';
import {
  CAMERA_FRAME_2D_FIXTURE,
  checkCameraFrame2D,
  runCameraFrame2DScenario,
} from './cameraFrame2DScenario.mjs';
import {
  checkEditorHelpers,
  measureEditorHelpers,
  runEditorHelpersScenario,
} from './editorHelpersScenario.mjs';
import { checkKeptPrograms, measureKeptPrograms, runKeptProgramsScenario } from './keptProgramsScenario.mjs';
import {
  check2D,
  check3D,
  EXPECTED_3D_PATHS,
  FIXTURE_2D,
  FIXTURE_3D,
  measure2D,
  measure3D,
  run2DScenario,
  run3DScenario,
  SELECT_A,
} from './editorViewScenarios.mjs';
import {
  checkInstanceClick,
  INSTANCE_CLICK_FIXTURE,
  measureInstanceClick,
  runInstanceClickScenario,
} from './instanceClickScenario.mjs';
import {
  checkClickTravel,
  CLICK_TRAVEL_FIXTURE,
  measureClickTravel,
  runClickTravelScenario,
} from './clickTravelScenario.mjs';
import { checkPixelRatio, runPixelRatioScenario } from './pixelRatioScenario.mjs';
import { checkDrawingBuffer, runDrawingBufferScenario } from './drawingBufferScenario.mjs';
import { checkContextRestore, runContextRestoreScenario } from './contextRestoreScenario.mjs';
import {
  checkSettleTriggers,
  measureSettleTriggers,
  runSettleTriggersScenario,
  SETTLE_TRIGGERS_FIXTURE,
  TRIGGERS as SETTLE_TRIGGERS,
} from './settleTriggersScenario.mjs';
import { checkFramePacing, PAGE_FRAME_MS, runFramePacingScenario } from './framePacingScenario.mjs';

// The 4096x4096 noise field, drawn at 1/8 scale, fills a 512x512 square: most of it is ink.
const INK_FLOOR_LARGE_TEXTURE = 20000;

/** The Long Tasks API reports only tasks over 50 ms, so 0 means it saw none in the window. */
const longest = (tasks) => Math.max(0, ...(tasks ?? []).map((task) => task.duration));

function checkLongTasks(gate, { withWorker, fromTres, inRenderWorker, blocked, stalled }) {
  const largeTexture = { inkOf: inkStats, inkFloor: INK_FLOOR_LARGE_TEXTURE };
  // The status clears only after the banded upload, so a cleared status and a reply prove off-thread work.
  checkWorkerArm(gate, 'long tasks', withWorker, largeTexture);
  checkWorkerArm(gate, 'long tasks, .tres material', fromTres, largeTexture);
  checkWorkerArm(gate, 'long tasks, render worker', inRenderWorker, largeTexture);
  checkBlockedControl(gate, blocked);
  checkStalledControl(gate, stalled);
  checkDiagnostics(gate, '[long tasks]', withWorker.diagnostics);
  checkDiagnostics(gate, '[long tasks, .tres material]', fromTres.diagnostics);
  checkDiagnostics(gate, '[long tasks, render worker]', inRenderWorker.diagnostics);
}

const measureLongTasks = ({ withWorker, fromTres, inRenderWorker, blocked, stalled }) =>
  `long tasks in the texture window  worker after the reply: replies=${withWorker.probe.replies} ` +
  `longest=${longest(longTasksAfterFirstReply(withWorker.probe, 0))}ms | ` +
  `.tres material after the reply: replies=${fromTres.probe.replies} ` +
  `longest=${longest(longTasksAfterFirstReply(fromTres.probe, 0))}ms | ` +
  `render worker after the reply: replies=${inRenderWorker.probe.replies} ` +
  `longest=${longest(longTasksAfterFirstReply(inRenderWorker.probe, 0))}ms | ` +
  `blocked: longest=${longest(longTasksDuringTextureWork(blocked.probe, 0))}ms | ` +
  `stalled after the reply: longest=${longest(longTasksAfterFirstReply(stalled.probe, 0))}ms`;

/** In run order. CI splits them into shards of equal `seconds`, each one's time on a fast CI runner. */
export const SCENARIOS = [
  {
    name: '3D',
    title: `3D scenario: ${FIXTURE_3D}`,
    seconds: 48,
    run: run3DScenario,
    check: check3D,
    measure: measure3D,
  },
  {
    name: 'instance click',
    title: `instance click: ${INSTANCE_CLICK_FIXTURE}`,
    seconds: 29,
    run: runInstanceClickScenario,
    check: checkInstanceClick,
    measure: measureInstanceClick,
  },
  {
    name: 'click travel',
    title: `click travel: ${CLICK_TRAVEL_FIXTURE}`,
    seconds: 50,
    run: runClickTravelScenario,
    check: checkClickTravel,
    measure: measureClickTravel,
  },
  {
    name: 'eye and hover',
    title: `tree eye and row hover: ${EYE_AND_HOVER_FIXTURE}`,
    seconds: 47,
    run: runEyeAndHoverScenario,
    check: checkEyeAndHover,
    measure: measureEyeAndHover,
  },
  {
    name: 'view keys',
    title: `view keys: F, O and Shift+F in the 3D and 2D views`,
    seconds: 60,
    run: runViewKeysScenario,
    check: checkViewKeys,
    measure: measureViewKeys,
  },
  {
    name: 'frame fit',
    title: 'frame fit: F in a tall orthographic view, and frame on open',
    seconds: 89,
    run: runFrameFitScenario,
    check: checkFrameFit,
    measure: measureFrameFit,
  },
  {
    name: 'zoom buttons',
    title: `zoom buttons: clicks on the 2D zoom HUD reach both ends of the range`,
    seconds: 21,
    run: runZoomButtonsScenario,
    check: checkZoomButtons,
    measure: measureZoomButtons,
  },
  {
    name: 'parse error',
    title: 'parse error: a broken source text and its fix keep the 2D zoom',
    seconds: 6,
    run: runParseErrorScenario,
    check: checkParseError,
    measure: measureParseError,
  },
  {
    name: 'drag pan 2D',
    title: 'drag pan 2D: each mouse drag pans the full travel, with a text selection on the page too',
    seconds: 4,
    run: runDragPan2DScenario,
    check: checkDragPan2D,
    measure: measureDragPan2D,
  },
  {
    name: 'select 2D',
    title: `select 2D: a click picks the item and a tree row draws its frame, on the page and worker paths`,
    seconds: 20,
    run: runSelect2DScenario,
    check: checkSelect2D,
    measure: measureSelect2D,
  },
  {
    name: 'pan light edge 2D',
    title: `pan light edge 2D: a pan that moves a light across the view edge draws it that frame: ${PAN_LIGHT_EDGE_FIXTURE}`,
    seconds: 20,
    run: runPanLightEdge2DScenario,
    check: checkPanLightEdge2D,
    measure: measurePanLightEdge2D,
  },
  {
    name: 'workspace',
    title: `workspace by the root's class: ${WORKSPACE_FIXTURE} and its .glb`,
    seconds: 2,
    run: runWorkspaceScenario,
    check: checkWorkspace,
  },
  {
    name: 'scene stats',
    title: 'scene stats node count by owner: a .glb instance and an inherited root',
    seconds: 9,
    run: runSceneStatsScenario,
    check: checkSceneStats,
  },
  {
    name: 'tree rows',
    title: `Scene tree rows as Godot's dock lists them: ${TREE_ROWS_FIXTURE}`,
    seconds: 33,
    run: runTreeRowsScenario,
    check: checkTreeRows,
  },
  {
    name: 'panels',
    title: `Animation tab playback and the controls help: ${PANELS_FIXTURE}`,
    seconds: 21,
    run: runPanelsScenario,
    check: checkPanels,
  },
  {
    name: 'reopen',
    title: `each scene reopens at the pose it was left at: ${FIXTURE_3D} and ${FIXTURE_2D}`,
    seconds: 53,
    run: runReopenScenario,
    check: checkReopen,
  },
  {
    name: 'camera frame 2D',
    title: `Cameras panel frame of a Camera2D: ${CAMERA_FRAME_2D_FIXTURE}`,
    seconds: 7,
    run: runCameraFrame2DScenario,
    check: checkCameraFrame2D,
  },
  {
    name: 'view status',
    title: `view status notes: ${VIEW_STATUS_FIXTURE}`,
    seconds: 39,
    run: runViewStatusScenario,
    check: checkViewStatus,
  },
  {
    name: 'loading screen',
    title: `loading screen in the boot splash until the first whole frame: ${LOADING_SCREEN_FIXTURE}`,
    seconds: 10,
    run: runLoadingScreenScenario,
    check: checkLoadingScreen,
  },
  {
    name: 'performance run',
    title: `performance run: Record run and Send to GitHub over ${PERFORMANCE_RUN_FIXTURE}`,
    seconds: 79,
    run: runPerformanceRunScenario,
    check: checkPerformanceRun,
    measure: measurePerformanceRun,
  },
  {
    name: 'profile scene switch',
    title: `profile scene switch: frame and draw windows after opening ${IN_GAME_FIXTURE}`,
    seconds: 11,
    run: runProfileSceneSwitch,
    check: checkProfileSceneSwitch,
  },
  {
    name: '2D',
    title: `2D scenario: ${FIXTURE_2D}`,
    seconds: 4,
    run: run2DScenario,
    check: check2D,
    measure: measure2D,
  },
  {
    name: 'texture settle',
    title: `texture settle control: ${DELAY_FIXTURE}`,
    seconds: 23,
    run: runSettleControl,
    check: checkSettleControl,
    measure: ({ baseline, delayed, unwaited, inWorker }) =>
      `texture settle  baseline=${baseline.settledMs}ms delayed=${delayed.settledMs}ms ` +
      `render worker baseline=${inWorker.baseline.settledMs}ms delayed=${inWorker.delayed.settledMs}ms ` +
      `unwaited=${unwaited.settledMs}ms workers=${delayed.workers} replies=${delayed.replies}`,
  },
  {
    name: 'long tasks',
    title: `long tasks: ${LARGE_FIXTURE} with the worker, in a render worker, blocked and stalled, and ${LARGE_TRES_FIXTURE}`,
    seconds: 125,
    run: (_browser, baseUrl) => runLongTaskArms(baseUrl),
    check: checkLongTasks,
    measure: measureLongTasks,
  },
  {
    name: 'depth regions',
    title: 'depth regions: three proximity fades before and during a full depth capture',
    seconds: 7,
    run: runProximityScenario,
    check: checkProximity,
    measure: ({ regional, full, difference, clipped, clippedDifference }) =>
      `depth regions  ${regional.calls} blits, ${regional.pixels} of ${full.pixels} pixels, ${difference} changed` +
      `, clipped ${clipped.calls} blits, ${clippedDifference} changed`,
  },
  {
    name: 'drawing buffer',
    title: 'drawing buffer: colour only in 3D, 2D and In-game on the page and in the render worker',
    seconds: 55,
    run: runDrawingBufferScenario,
    check: checkDrawingBuffer,
    measure: ({ page, worker }) =>
      `drawing buffer  page=${JSON.stringify(page.views)} worker=${JSON.stringify(worker.views)}`,
  },
  {
    name: 'pixel ratio',
    title: `pixel ratio: ${FIXTURE_3D} drawn by the page and by the render worker`,
    seconds: 12,
    run: (browser, baseUrl) => runPixelRatioScenario(browser, baseUrl, FIXTURE_3D),
    check: checkPixelRatio,
    measure: ({ page, worker }) =>
      `pixel ratio  page=${page.width}x${page.height} worker=${worker.width}x${worker.height}`,
  },
  ...[
    ['context restore', FIXTURE_3D],
    ['shadow context restore', 'unit-spatial-shader-omni-spot.tscn'],
    ['prepass context restore', 'unit-environment-ssao-normals.tscn'],
    ['indirect light context restore', 'unit-environment-ssil.tscn'],
  ].map(([name, fixture]) => ({
    name,
    title: `context restore: ${fixture} drawn by the page and by the render worker`,
    seconds: 20,
    run: (browser, baseUrl) => runContextRestoreScenario(browser, baseUrl, fixture),
    check: (gate, results) => checkContextRestore(gate, results, fixture),
    measure: ({ page, worker }) =>
      `context restore  ${fixture}  changed page=${page.changed} worker=${worker.changed} px`,
  })),
  {
    name: 'shadow atlas',
    title: 'shadow atlas after a light size or shader edit',
    seconds: 80,
    run: runShadowAtlasScenario,
    check: checkShadowAtlas,
    measure: (results) =>
      results
        .map(({ name, difference, edited, reference }) => {
          const sample =
            reference.neighbour === undefined ? '' : ` neighbour=${edited.neighbour}/${reference.neighbour}`;
          return `${name} changed=${edited.changed}px difference=${difference}px${sample}`;
        })
        .join(', '),
  },
  {
    name: 'settle triggers',
    title: `settle triggers: ${SETTLE_TRIGGERS_FIXTURE} after ${SETTLE_TRIGGERS.map(({ name }) => name).join(', ')}`,
    seconds: 40,
    run: runSettleTriggersScenario,
    check: checkSettleTriggers,
    measure: measureSettleTriggers,
  },
  {
    name: 'frame pacing',
    title: `frame pacing: ${FIXTURE_3D} drawn by the render worker while the page draws slowly`,
    seconds: 10,
    run: (browser, baseUrl) => runFramePacingScenario(browser, baseUrl, FIXTURE_3D),
    check: checkFramePacing,
    measure: ({ workerFrameMs }) => `frame pacing  worker=${workerFrameMs} ms page=${PAGE_FRAME_MS} ms`,
  },
  {
    name: 'phone',
    title: `phone scenario: ${FIXTURE_3D}`,
    seconds: 30,
    run: (browser, baseUrl) =>
      runPhoneScenario(browser, baseUrl, { fixture: FIXTURE_3D, selectPath: SELECT_A }),
    check: (gate, phone) =>
      checkPhoneLayout(gate, phone, { expectedPaths: EXPECTED_3D_PATHS, selectName: 'Title' }),
    measure: ({ canvasBox, dockBox, collapsedCanvasBox }) =>
      `phone  canvas=${canvasBox?.width}x${canvasBox?.height} sheet=${dockBox?.width}x${dockBox?.height} ` +
      `collapsed-canvas=${collapsedCanvasBox?.width}x${collapsedCanvasBox?.height}`,
  },
  {
    name: 'uploads',
    title: `upload scenarios: file input, drop, repeated drop and a headerless scene over ${FIXTURE_3D}`,
    seconds: 51,
    run: (browser, baseUrl) => runUploadScenarios(browser, baseUrl, FIXTURE_3D),
    check: checkUploadScenarios,
    measure: ({ fileInput, drop, repeatedDrop, headerless }) =>
      `uploads  file-input ink=${fileInput.ink?.inkPixels} drop ink=${drop.ink?.inkPixels} ` +
      `scene-only drop ink=${repeatedDrop.sceneOnly.ink?.inkPixels} ` +
      `texture drop ink=${repeatedDrop.filled.ink?.inkPixels} headerless ink=${headerless.ink?.inkPixels}`,
  },
  {
    name: 'camera preview',
    title: `camera preview: ${CAMERA_PREVIEW_FIXTURE}`,
    seconds: 59,
    run: runCameraPreviewScenario,
    check: checkCameraPreview,
  },
  {
    name: 'In-game',
    title: `In-game mode: ${IN_GAME_FIXTURE}`,
    seconds: 4,
    run: runInGameScenario,
    check: checkInGame,
    measure: ({ openedIn, isPressed, dims, ink }) =>
      `in-game  opened-in=${openedIn} pressed=${isPressed} canvas=${dims.width}x${dims.height} ink=${ink?.inkPixels}`,
  },
  {
    name: 'Shader time',
    title: `Shader TIME and Play shaders: ${SHADER_TIME_FIXTURE}`,
    seconds: 12,
    run: runShaderTimeScenario,
    check: checkShaderTime,
    measure: ({ animationPlaying, shadersPlaying, shadersHeld, game }) =>
      `shader time  animation=${JSON.stringify(animationPlaying)} playing=${JSON.stringify(shadersPlaying)} held=${JSON.stringify(shadersHeld)} game=${JSON.stringify(game)}`,
  },
  {
    name: 'Tile animation',
    title: `Play shaders advances both tile layers: ${TILE_ANIMATION_FIXTURE}`,
    seconds: 12,
    run: runTileAnimationScenario,
    check: checkTileAnimation,
    measure: ({ initial, playing, held, game }) =>
      `tile animation  ${JSON.stringify({ initial, playing, held, game })}`,
  },
  {
    name: 'Particles play',
    title: `Play shaders steps particles: ${PARTICLES_PLAY_FIXTURE}`,
    seconds: 32,
    run: runParticlesPlayScenario,
    check: checkParticlesPlay,
    measure: ({ held, playing, game, capture }) =>
      `particles play  held=${JSON.stringify(held)} playing=${JSON.stringify(playing)} game=${JSON.stringify(game)} capture=${JSON.stringify(capture)}`,
  },
  {
    name: 'In-game stretch',
    title: `In-game window stretch: ${STRETCH_FIXTURE}`,
    seconds: 12,
    run: runInGameStretchScenario,
    check: checkInGameStretch,
    measure: ({ pixels }) => `in-game stretch  ${JSON.stringify(pixels)}`,
  },
  // One scenario a case, so the shards share the cases: together they take 319 s on a CI runner.
  ...CAMERA_BUTTON_CASES.map((testCase) => ({
    name: `camera buttons: ${testCase.name}`,
    title: `camera buttons: ${testCase.name}`,
    seconds: 29,
    run: (browser, baseUrl) => runCameraButtonsCase(browser, baseUrl, testCase),
    check: (gate, result) => checkCameraButtons(gate, [result]),
  })),
  {
    name: 'In-game toolbar',
    title: 'In-game toolbar: the notes, the disabled toggles and the selection',
    seconds: 138,
    run: runInGameToolbarScenario,
    check: checkInGameToolbar,
    measure: ({ notes, selection }) =>
      `in-game toolbar  notes=${JSON.stringify(notes.notes)} ` +
      `selection-box 3D=${selection.threeD.pixels}px In-game=${selection.inGame.pixels}px`,
  },
  {
    name: 'mode switch',
    title: 'mode switch: 3D, 2D, In-game and back',
    seconds: 59,
    run: runModeSwitchScenario,
    check: checkModeSwitch,
    measure: ({ inGamePixels, back3DPixels }) =>
      `mode switch  In-game against 3D=${inGamePixels}px 3D after the round trip=${back3DPixels}px`,
  },
  {
    name: 'editor helpers',
    title: 'editor helpers: each Display toggle on and off in the 3D view',
    seconds: 162,
    run: runEditorHelpersScenario,
    check: checkEditorHelpers,
    measure: measureEditorHelpers,
  },
  {
    name: 'kept programs',
    title:
      'kept programs: a Display toggle off and on frees and compiles no program, and shows the update badge',
    seconds: 100,
    run: runKeptProgramsScenario,
    check: checkKeptPrograms,
    measure: measureKeptPrograms,
  },
];

/** The scenarios of `shard`, in run order, or every scenario for a null shard. */
export function scenariosOf(shard) {
  if (!shard) return SCENARIOS;
  const seconds = Object.fromEntries(SCENARIOS.map(({ name, seconds }) => [name, seconds]));
  return shardOf(SCENARIOS, shard, seconds);
}
