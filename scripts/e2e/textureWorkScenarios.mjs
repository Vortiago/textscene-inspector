/**
 * The web gate's procedural texture scenarios (ADR-0042). One proves the capture
 * harness waits for a texture still building, with a control that shows the wait
 * matters. The other proves a large build and its upload leave the main thread free,
 * with a control that shows the probe can see a long task.
 */
import {
  installStyle,
  paintedOutChromeCss,
  settleCanvas,
  TEXTURE_WORK_STATUS_TESTID,
  TEXTURE_WORK_WAIT_MS,
} from '../visual/previewServer.mjs';
import { LOADING_SCREEN_TESTID } from '../visual/preview/appContract.mjs';
import { launchGpuCompositedBrowser } from '../showcase/browser.mjs';
import { openFixture } from './openFixture.mjs';
import {
  installReplyStall,
  installTextureWorkProbe,
  installWorkerBlock,
  installWorkerDelay,
  LONG_TASK_LIMIT_MS,
  longTasksAfterFirstReply,
  longTasksDuringTextureWork,
  readTextureWorkProbe,
  runAgainIfStalled,
  waitForTextureWorkToClear,
} from './textureWorkProbe.mjs';

/** The 1024x1024 noise golden's scene: too large to build at once (ADR-0104), so the worker builds it. */
export const DELAY_FIXTURE = 'unit-noisetexture2d-tiled.tscn';
/** 4096x4096 seamless: a build and an upload far past 50 ms if either ran on the main thread. */
export const LARGE_FIXTURE = 'unit-noisetexture2d-4096-seamless.tscn';
/** The same texture inside an external `.tres` material on a 3D mesh. */
export const LARGE_TRES_FIXTURE = 'unit-noisetexture2d-4096-tres.tscn';

/** How long the delayed arm holds the build back: far past the settle gate's first shot at 1.2 s. */
const WORKER_DELAY_MS = 6000;
/** The stall control's block in the reply task: well past the limit, well short of a timeout. */
const REPLY_STALL_MS = 120;

const PROBE = [installTextureWorkProbe, TEXTURE_WORK_STATUS_TESTID];

/** With `workerScripts`, a render worker draws and the probe runs there too. Without them, the page draws. */
function openProbedFixture(browser, baseUrl, fixture, { initScripts = [], workerScripts }) {
  return openFixture(browser, baseUrl, {
    fixture,
    label: 'texture',
    params: workerScripts ? {} : { renderThread: 'page' },
    initScripts: [PROBE, ...initScripts],
    workerScripts: workerScripts && [PROBE, ...workerScripts],
  });
}

const DELAY = [installWorkerDelay, WORKER_DELAY_MS];

/** `isDelayed` holds the first job back in `thread`, the page or the render worker, which starts the jobs. */
async function captureSettled(browser, baseUrl, { thread, isDelayed, waitForTextureWork }) {
  // Hide the spinner without detaching the loading status so its animation cannot delay the early frame.
  const hideScreen = `[data-testid="${LOADING_SCREEN_TESTID}"] { visibility: hidden !important }`;
  const initScripts = [[installStyle, paintedOutChromeCss({ canvas2D: false }) + hideScreen]];
  const delays = isDelayed ? [DELAY] : [];
  const workerScripts = thread === 'renderWorker' ? delays : undefined;
  if (!workerScripts) initScripts.push(...delays);
  const { context, page, canvas } = await openProbedFixture(browser, baseUrl, DELAY_FIXTURE, {
    initScripts,
    workerScripts,
  });
  const startedAt = Date.now();
  const { buffer, reason } = await settleCanvas(page, canvas, { waitForTextureWork });
  const settledMs = Date.now() - startedAt;
  const probe = await readTextureWorkProbe(page);
  await context.close();
  return {
    buffer,
    reason,
    settledMs,
    workers: probe.workers,
    replies: probe.jobs['noise-texture-2d'].replies,
  };
}

// A worker's frame is compared only with its own: the browser composites a transferred canvas differently.
export async function runSettleControl(browser, baseUrl) {
  const capture = (thread, isDelayed, waitForTextureWork = true) =>
    captureSettled(browser, baseUrl, { thread, isDelayed, waitForTextureWork });
  return {
    baseline: await capture('page', false),
    delayed: await capture('page', true),
    unwaited: await capture('page', true, false),
    inWorker: {
      baseline: await capture('renderWorker', false),
      delayed: await capture('renderWorker', true),
    },
  };
}

/**
 * The long-task arms and their controls, in a GPU-composited browser of their own. The
 * default launch's software compositor would put GPU-process time on the main thread
 * (`browser.mjs`). `blocked` refuses the worker, so the build falls back to the main
 * thread. `stalled` blocks the task that receives the reply. Each control must show a
 * long task in its window, or that window proves nothing. An arm that sees a long task
 * after the reply runs once more (`runAgainIfStalled`), and the gate judges the second run.
 */
export async function runLongTaskArms(baseUrl) {
  const browser = await launchGpuCompositedBrowser();
  try {
    const withWorker = await runWorkerArm(browser, baseUrl, LARGE_FIXTURE, {});
    const fromTres = await runWorkerArm(browser, baseUrl, LARGE_TRES_FIXTURE, {});
    const inRenderWorker = await runWorkerArm(browser, baseUrl, LARGE_FIXTURE, { workerScripts: [] });
    const blocked = await runLongTaskScenario(browser, baseUrl, LARGE_FIXTURE, {
      initScripts: [[installWorkerBlock, undefined]],
    });
    const stalled = await runLongTaskScenario(browser, baseUrl, LARGE_FIXTURE, {
      initScripts: [[installReplyStall, REPLY_STALL_MS]],
    });
    return { withWorker, fromTres, inRenderWorker, blocked, stalled };
  } finally {
    await browser.close();
  }
}

function tasksAfterReply({ probe }) {
  return longTasksAfterFirstReply(probe, LONG_TASK_LIMIT_MS) ?? [];
}

/**
 * A shared runner under load adds 50 to 100 ms tasks after the reply to any scene, so a
 * stall fails the arm only when a second run stalls too. Both runs' tasks are logged.
 */
async function runWorkerArm(browser, baseUrl, fixture, scripts) {
  let firstRunTasks = [];
  const arm = await runAgainIfStalled(
    () => runLongTaskScenario(browser, baseUrl, fixture, scripts),
    (first) => {
      firstRunTasks = tasksAfterReply(first);
      return firstRunTasks.length > 0;
    }
  );
  if (firstRunTasks.length > 0) {
    console.log(
      `[gate] ${fixture}: tasks over ${LONG_TASK_LIMIT_MS} ms after the reply, first run ` +
        `${JSON.stringify(firstRunTasks)}, second run ${JSON.stringify(tasksAfterReply(arm))}`
    );
  }
  return arm;
}

/** Records the page's long tasks until the texture work status has come and gone. */
async function runLongTaskScenario(browser, baseUrl, fixture, scripts) {
  const { context, page, canvas, diagnostics } = await openProbedFixture(browser, baseUrl, fixture, scripts);
  await waitForTextureWorkToClear(page, {
    statusTestId: TEXTURE_WORK_STATUS_TESTID,
    timeoutMs: TEXTURE_WORK_WAIT_MS,
    diagnostics,
  });
  const settled = await settleCanvas(page, canvas);
  const probe = await readTextureWorkProbe(page);
  await context.close();
  return { probe, settled, diagnostics };
}

/** The settle control's claims, as `gate.check` calls. */
export function checkSettleControl(gate, { baseline, delayed, unwaited, inWorker }) {
  gate.check(!!baseline.buffer, `[texture settle] the baseline capture never settled: ${baseline.reason}`);
  gate.check(!!delayed.buffer, `[texture settle] the delayed capture never settled: ${delayed.reason}`);
  gate.check(
    delayed.workers > 0,
    '[texture settle] the page started no job worker, so the delay held back nothing and proves nothing'
  );
  // The worker's reply, not `settledMs`: the hold starts while the page opens, before the
  // settle clock does, so a capture that waited can read under `WORKER_DELAY_MS`.
  gate.check(
    delayed.replies > 0,
    '[texture settle] the delayed capture settled before the held build replied: it cannot have ' +
      'waited for the texture'
  );
  if (baseline.buffer && delayed.buffer) {
    gate.check(
      delayed.buffer.equals(baseline.buffer),
      '[texture settle] the delayed capture differs from the baseline: the harness settled on a ' +
        'frame without the texture'
    );
  }
  checkDelayedInWorker(gate, inWorker);
  gate.check(
    !!unwaited.buffer,
    `[texture settle] with the wait off, the capture never settled: ${unwaited.reason}`
  );
  if (unwaited.buffer) {
    gate.check(
      unwaited.workers > 0 && unwaited.replies === 0,
      '[texture settle] with the wait off, expected a capture while the worker was still building'
    );
  }
  if (baseline.buffer && unwaited.buffer) {
    gate.check(
      !unwaited.buffer.equals(baseline.buffer),
      '[texture settle] with the wait off, the delayed capture still matches the baseline: the ' +
        'delay is not visible, so the waited capture proves nothing'
    );
  }
}

/** The capture held back in the render worker waited for the texture, as the page's did. */
function checkDelayedInWorker(gate, { baseline, delayed }) {
  const label = '[texture settle, render worker]';
  gate.check(!!baseline.buffer, `${label} the baseline capture never settled: ${baseline.reason}`);
  gate.check(!!delayed.buffer, `${label} the delayed capture never settled: ${delayed.reason}`);
  gate.check(delayed.workers > 0, `${label} the render worker started no job worker the probe saw`);
  gate.check(delayed.replies > 0, `${label} the capture settled before the held build replied`);
  if (baseline.buffer && delayed.buffer) {
    gate.check(
      delayed.buffer.equals(baseline.buffer),
      `${label} the delayed capture differs from the baseline: it settled on a frame without the texture`
    );
  }
}

/**
 * The long-task claims for each worker arm, labelled by `label`: the worker answered, no task
 * over the limit ran from its first reply until the status cleared, and the texture drew. The
 * window opens at the reply, not at the status: the scene's start-up tasks, such as its first
 * program link, can still run after the status attaches.
 */
export function checkWorkerArm(gate, label, arm, { inkOf, inkFloor }) {
  const during = longTasksAfterFirstReply(arm.probe, LONG_TASK_LIMIT_MS);
  gate.check(
    during !== null,
    `[${label}] the texture work status never came and went, or no worker replied: nothing was measured`
  );
  gate.check(
    arm.probe.jobs['noise-texture-2d'].replies > 0,
    `[${label}] no worker returned a NoiseTexture2D image`
  );
  if (during !== null) {
    gate.check(
      during.length === 0,
      `[${label}] ${during.length} task(s) over ${LONG_TASK_LIMIT_MS} ms while the texture built and uploaded: ` +
        JSON.stringify(during.slice(0, 5))
    );
  }
  const ink = arm.settled.buffer ? inkOf(arm.settled.buffer) : null;
  gate.check(
    !!ink && ink.inkPixels >= inkFloor,
    `[${label}] the 4096x4096 texture drew ${ink?.inkPixels} ink pixels, floor ${inkFloor}`
  );
}

/** The control that blocks the worker must see a long task, or the probe cannot see one. */
export function checkBlockedControl(gate, blocked) {
  const blockedDuring = longTasksDuringTextureWork(blocked.probe, LONG_TASK_LIMIT_MS);
  gate.check(
    blockedDuring !== null && blockedDuring.length > 0,
    '[long tasks] with the worker blocked, the in-thread build showed no long task: the probe ' +
      'cannot see one, so the worker arm proves nothing'
  );
}

/** The control that stalls the reply task must see a long task after the reply. */
export function checkStalledControl(gate, stalled) {
  const afterReply = longTasksAfterFirstReply(stalled.probe, LONG_TASK_LIMIT_MS);
  gate.check(
    afterReply !== null && afterReply.length > 0,
    `[long tasks] a ${REPLY_STALL_MS} ms stall in the reply task showed no long task after the ` +
      'reply: that window cannot see one, so the .tres arm proves nothing'
  );
}
