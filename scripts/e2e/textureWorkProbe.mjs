/**
 * Watches a procedural texture build from outside the app (ADR-0042): the long tasks
 * the page runs, the job workers it starts and their replies, and when the shell's
 * texture work status attaches and detaches. Everything installs through
 * `context.addInitScript`, as `cameraProbe.mjs` does, so no production file carries a hook.
 */

/* global document, MutationObserver */

/** How often the wait for the status reads the probe. */
const STATE_POLL_MS = 100;

/** The Long Tasks API's threshold and the web gate's limit for work after a reply. */
export const LONG_TASK_LIMIT_MS = 50;

/**
 * Installed before the app's scripts run. Self-contained, since no closure over this
 * module survives `Function.prototype.toString` serialisation.
 */
export function installTextureWorkProbe(statusTestId) {
  const counts = () => ({ sent: 0, sendFailures: 0, replies: 0, errorReplies: 0 });
  const probe = {
    timeOrigin: performance.timeOrigin,
    longTasks: [],
    statusAttached: [],
    statusDetached: [],
    workers: 0,
    replies: 0,
    replyTimes: [],
    jobs: {
      'noise-texture-2d': counts(),
      'noise-texture-3d': counts(),
      'occluder-bvh': counts(),
      'padded-atlas': counts(),
    },
  };
  globalThis.__textureWorkProbe = probe;
  const share = shareWithThePage(probe);

  // A worker runs no long task the page waits on, and its job workers are the render worker's.
  if (globalThis.document)
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        probe.longTasks.push({ startTime: entry.startTime, duration: entry.duration });
      }
    }).observe({ type: 'longtask', buffered: true });

  function requestOf(data) {
    if (data === null || typeof data !== 'object') return;
    try {
      // Read only the runner's data properties, without invoking getters on unrelated messages.
      const id = Object.getOwnPropertyDescriptor(data, 'id')?.value;
      const job = Object.getOwnPropertyDescriptor(data, 'job')?.value;
      if (Number.isSafeInteger(id) && typeof job === 'string' && Object.hasOwn(probe.jobs, job))
        return { id, counts: probe.jobs[job] };
    } catch {
      // A proxy can refuse inspection. Leave the native send to report any error.
    }
  }

  const NativeWorker = globalThis.Worker;
  globalThis.Worker = class ProbedWorker extends NativeWorker {
    #pending = new Map();

    constructor(...args) {
      super(...args);
      probe.workers += 1;
      share();
      this.addEventListener('error', () => this.#pending.clear());
      this.addEventListener('message', ({ data }) => {
        const job = this.#pending.get(data?.id);
        if (!job) return;
        if (data.ok === false && Object.hasOwn(data, 'error')) {
          this.#pending.delete(data.id);
          job.errorReplies += 1;
          share();
          return;
        }
        if (data.ok !== true || !Object.hasOwn(data, 'output')) return;
        this.#pending.delete(data.id);
        job.replies += 1;
        probe.replies += 1;
        probe.replyTimes.push(performance.now());
        share();
      });
    }

    postMessage(...args) {
      const request = requestOf(args[0]);
      if (!request) return super.postMessage(...args);
      let result;
      try {
        result = super.postMessage(...args);
      } catch (error) {
        request.counts.sendFailures += 1;
        share();
        throw error;
      }
      request.counts.sent += 1;
      share();
      this.#pending.set(request.id, request.counts);
      return result;
    }

    terminate(...args) {
      this.#pending.clear();
      return super.terminate(...args);
    }
  };

  const selector = `[data-testid="${statusTestId}"]`;
  const statusesIn = (node) => {
    if (node.nodeType !== 1) return [];
    return node.matches(selector) ? [node] : [...node.querySelectorAll(selector)];
  };
  // Each status element is counted when it joins or leaves this set, by the records of a
  // batch, not by the page after it: a status that attaches and detaches in one batch leaves the
  // page as it was, and a status inside a wrapper that attaches in the same batch has two records.
  const attached = new Set();
  const observe = () => {
    new MutationObserver((records) => {
      for (const { addedNodes, removedNodes } of records) {
        for (const node of addedNodes) {
          for (const status of statusesIn(node)) {
            if (attached.has(status)) continue;
            attached.add(status);
            probe.statusAttached.push(performance.now());
          }
        }
        for (const node of removedNodes) {
          for (const status of statusesIn(node)) {
            if (!attached.delete(status)) continue;
            probe.statusDetached.push(performance.now());
          }
        }
      }
    }).observe(document.documentElement, { childList: true, subtree: true });
  };
  if (!globalThis.document) return;
  if (document.documentElement) observe();
  else document.addEventListener('DOMContentLoaded', observe);

  /** A render worker's probe sends each count to the page's, under `inWorkers`, where the gate reads it. */
  function shareWithThePage(sharedProbe) {
    const channel = new BroadcastChannel('textureWorkProbe');
    if (globalThis.document) {
      sharedProbe.inWorkers = {};
      channel.onmessage = ({ data }) => (sharedProbe.inWorkers[data.id] = data.probe);
      return () => {};
    }
    const id = crypto.randomUUID();
    return () => channel.postMessage({ id, probe: sharedProbe });
  }
}

/** Holds the first job message a worker is sent for `delayMs`, as a slow build would. */
export function installWorkerDelay(delayMs) {
  const post = globalThis.Worker.prototype.postMessage;
  let delayed = false;
  globalThis.Worker.prototype.postMessage = function delayedPostMessage(...args) {
    if (delayed) return post.apply(this, args);
    delayed = true;
    setTimeout(() => post.apply(this, args), delayMs);
    return undefined;
  };
}

/**
 * Blocks the main thread for `stallMs` in the task that receives the first job reply, as
 * a main-thread build step after the reply would. Installed after the probe, so the probe
 * has seen the reply first.
 */
export function installReplyStall(stallMs) {
  const ProbedWorker = globalThis.Worker;
  let stalled = false;
  globalThis.Worker = class StallingWorker extends ProbedWorker {
    constructor(...args) {
      super(...args);
      this.addEventListener('message', () => {
        if (stalled || !globalThis.__textureWorkProbe.replies) return;
        stalled = true;
        const until = performance.now() + stallMs;
        while (performance.now() < until) {
          // Busy, on purpose: the stall is the point.
        }
      });
    }
  };
}

/** Refuses every worker, as a CSP without `worker-src` would, so jobs fall back in-thread. */
export function installWorkerBlock() {
  globalThis.Worker = class BlockedWorker {
    constructor() {
      throw new Error('worker blocked by the long-task control');
    }
  };
}

/**
 * One line for a failed wait: what the status did, and whether a worker started and replied.
 * The three show a build that never started, one that never answered, and a status that stuck.
 */
export function describeTextureWorkState({ isShowing, probe }) {
  const { statusAttached, statusDetached, workers, replies, longTasks } = probe;
  const seen = `job workers ${workers}, replies ${replies}, long tasks ${longTasks.length}`;
  if (statusAttached.length === 0) return `the status never attached (${seen})`;
  const counts = `the status attached ${statusAttached.length}, detached ${statusDetached.length}`;
  return `${counts}, and ${isShowing ? 'it still shows' : 'it is gone'} (${seen})`;
}

/** The page's probe with the workers' job counts, their reply times moved onto the page's clock. */
export function withWorkerJobs(pageProbe, workerProbes) {
  const jobs = structuredClone(pageProbe.jobs);
  for (const [job, counts] of Object.entries(jobs)) {
    for (const key of Object.keys(counts)) {
      counts[key] = workerProbes.reduce((sum, probe) => sum + probe.jobs[job][key], 0);
    }
  }
  const sum = (key) => workerProbes.reduce((total, probe) => total + probe[key], 0);
  // The origins are subtracted first: one holds a time to 0.0002 ms only.
  const replyTimes = workerProbes.flatMap((probe) =>
    probe.replyTimes.map((time) => time + (probe.timeOrigin - pageProbe.timeOrigin))
  );
  return { ...pageProbe, workers: sum('workers'), replies: sum('replies'), replyTimes, jobs };
}

/** The page's probe, with the render worker's job counts when a render worker draws the view. */
export function withSharedWorkerJobs(pageProbe) {
  const workerProbes = Object.values(pageProbe.inWorkers ?? {});
  return workerProbes.length > 0 ? withWorkerJobs(pageProbe, workerProbes) : pageProbe;
}

export async function readTextureWorkProbe(page) {
  return withSharedWorkerJobs(await page.evaluate(() => globalThis.__textureWorkProbe));
}

/** The page's probe and whether the status shows, or the reason it cannot be read (a closed page). */
async function readTextureWorkState(page, statusTestId) {
  try {
    const state = await page.evaluate(
      (testId) => ({
        probe: globalThis.__textureWorkProbe,
        isShowing: document.querySelector(`[data-testid="${testId}"]`) !== null,
      }),
      statusTestId
    );
    return state.probe ? state : { error: 'the probe never installed' };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Waits until the status has attached and detached the same number of times, at least once.
 * It returns at the first such moment, so a status that attaches again later is not waited for.
 * It polls on a timer, not on animation frames: the check reads recorded state and needs no
 * frame, and a frame waits on the GPU process. A timeout throws what the page saw
 * (`describeTextureWorkState`) and its load errors, not only that the time ran out.
 */
export async function waitForTextureWorkToClear(page, { statusTestId, timeoutMs, diagnostics }) {
  try {
    await page.waitForFunction(
      () => {
        const { statusAttached, statusDetached } = globalThis.__textureWorkProbe;
        return statusAttached.length > 0 && statusDetached.length === statusAttached.length;
      },
      undefined,
      { timeout: timeoutMs, polling: STATE_POLL_MS }
    );
  } catch (error) {
    const state = await readTextureWorkState(page, statusTestId);
    const loadErrors = [...diagnostics.consoleErrors, ...diagnostics.pageErrors].slice(0, 3);
    const seen = state.error
      ? `the page state could not be read (${state.error})`
      : describeTextureWorkState(state);
    throw new Error(
      `texture work did not clear within ${timeoutMs} ms: ${seen}` +
        (loadErrors.length > 0 ? `; load errors: ${loadErrors.join(' | ')}` : ''),
      { cause: error }
    );
  }
}

/**
 * From the first time the status attached to the last time it detached, in page
 * milliseconds. Null when the status never showed or still shows: nothing to measure.
 */
function textureWorkWindow({ statusAttached, statusDetached }) {
  if (statusAttached.length === 0 || statusDetached.length < statusAttached.length) return null;
  return { start: Math.min(...statusAttached), end: Math.max(...statusDetached) };
}

/**
 * The long tasks over `limitMs` that start inside the texture work window, or null when
 * there is no window, so a gate cannot pass on a build it never saw. The task that
 * attaches the status starts before it: that task mounts the scene and only queues the
 * build, and every scene's boot runs such tasks, texture or not.
 */
export function longTasksDuringTextureWork(probe, limitMs) {
  const span = textureWorkWindow(probe);
  if (!span) return null;
  return probe.longTasks.filter(
    ({ startTime, duration }) => duration > limitMs && startTime >= span.start && startTime < span.end
  );
}

/**
 * The long tasks over `limitMs` that run from the first job reply until the status
 * clears, or null when no worker replied or there is no window. For a material that
 * arrives in its own file: it links its program in the moment its build starts, which
 * is the material showing, not the texture. Before the reply, the build is the worker's.
 * A task counts when it ends after the reply, so the task that received it counts too.
 */
export function longTasksAfterFirstReply(probe, limitMs) {
  const span = textureWorkWindow(probe);
  if (!span || probe.replyTimes.length === 0) return null;
  const firstReply = Math.min(...probe.replyTimes);
  return probe.longTasks.filter(
    ({ startTime, duration }) =>
      duration > limitMs && startTime + duration > firstReply && startTime < span.end
  );
}

/**
 * Runs `run` once, and once more when `isStalled` finds a stall in the first result;
 * returns the last result. A stall that comes twice is not runner noise.
 */
export async function runAgainIfStalled(run, isStalled) {
  const first = await run();
  return isStalled(first) ? run() : first;
}
