import { createExternalStore } from '@textscene/utils/externalStore';
import type { RgbaImage } from '../../utils/encodePng.js';
import {
  describePendingWork,
  hasPendingWork,
  isSamePendingWork,
  type PendingSceneWork,
} from '../sceneWork.js';
import type { FrameStats } from '../frameProfile/frameStats.js';
import type { BootSplash } from '../../parser/projectBootSplash.js';
import { Convergence } from './convergence.js';
import { createUndrawnNodes, type UndrawnNode, type UndrawnReason } from './undrawnNodes.js';

export interface ViewSettled {
  /** Godot readies each script before the first frame (`node.cpp:273`), and this view runs none. */
  scriptedNodeCount: number;
  /** A current Camera3D or Camera2D in the root viewport. */
  hasCurrentCamera: boolean;
}

/** What a view reports of itself now: `view.status()` and the `TscnCanvas` ref give it. */
export interface ViewStatus {
  /** The settled value, or null while the view is pending. */
  settled: ViewSettled | null;
  /** The loads, textures and fonts this view waits for. Another view's work is not counted. */
  pending: PendingSceneWork;
  /** The last window of frame numbers, or null before the first: its `timings` need `show.performance`. */
  frame: FrameStats | null;
  /** The time from the view's attach to its first settled frame, or null until it settles. */
  loadMs: number | null;
  /** Until a scene's first settled frame in any view: a host shows its loading screen while it is set. */
  loading: ViewLoading | null;
  /** Each node the view holds and does not draw as authored, in path order. */
  undrawn: readonly UndrawnNode[];
  /** The browser draws the view's WebGL in software, so every frame is slow. */
  isSoftwareRendering: boolean;
  /** The 3D mode's freelook: on from the toggle, and whether the projection has one. Null in other modes. */
  freelook: ViewFreelook | null;
}

export interface ViewLoading {
  /** The frames that a still scene has left to draw, when a pass has an estimate. */
  framesToConverge?: number;
  /** The project's boot splash, or null while the project file loads. */
  splash: BootSplash | null;
}

export interface ViewFreelook {
  isToggled: boolean;
  /** False in orthographic view, where Godot has no freelook. */
  isAvailable: boolean;
}

/** What a host has heard before a view reports: nothing settled, pending, measured, undrawn or found. */
export const EMPTY_VIEW_STATUS: ViewStatus = {
  settled: null,
  pending: { resources: 0, textures: 0, fonts: 0, modules: 0 },
  frame: null,
  loadMs: null,
  loading: { splash: null },
  undrawn: [],
  isSoftwareRendering: false,
  freelook: null,
};

export interface LiveScene {
  /** Changes with each change a frame draws, so a frame that drew the same revision shows the scene. */
  revision(): number;
  subscribe(listener: () => void): () => void;
}

export interface DrawnFrame {
  revision: number;
  isFullSize: boolean;
  /** The Camera3D the view names and this frame did not draw through, or null. */
  awaitedCamera: string | null;
  /** The frame drew before the scene answered whether it holds its own sun and sky. */
  isAwaitingYield: boolean;
  /** A visible reflection probe has no capture yet, so the frame lacks its reflections. */
  isAwaitingProbes: boolean;
  /** A sky's radiance lags a change, so the frame shows the sky before it. */
  isAwaitingSky: boolean;
  /** The context is lost, or restored before React redid the work the loss undid, such as a sky's bake. */
  isAwaitingRestore: boolean;
  /** The frames a still view draws after this one until its final picture, such as its fog's next jitters. */
  framesToConverge: number;
  work: PendingSceneWork;
  facts: ViewSettled;
}

/** What `viewAnswers` and a status listener read of a view, wherever it draws. */
export type ViewStatusSource = Pick<ViewStatusStore, 'status' | 'subscribe' | 'whenSettled' | 'captureImage'>;

export interface ViewStatusStore {
  /** One object while nothing in it changes, so a reader compares identities. */
  status(): ViewStatus;
  /** A load can start while no frame draws, so the counts change between frames too. */
  workChanged(work: PendingSceneWork): void;
  /** Opens one report of an undrawn node. Returns its end. */
  reportUndrawn(path: string, reason: UndrawnReason): () => void;
  /** A view never draws in hardware again once the browser falls back to software. */
  softwareRenderingFound(): void;
  /** The boot splash of the project the view's scene belongs to. */
  splashChanged(splash: BootSplash | null): void;
  /** Null once the profile stops. */
  frameMeasured(stats: FrameStats | null): void;
  /** Null once the 3D mode's canvas leaves. */
  freelookChanged(freelook: ViewFreelook | null): void;
  /** Null while pending, and with no view attached. The drawn frame's own facts, so a hook renders once. */
  settled(): ViewSettled | null;
  /** A settled view whose next frame draws another picture. A playing view counts as final after a while. */
  isConverging(): boolean;
  /** A change from outside the scene, such as a moved camera or a resize, starts the convergence over. */
  viewChanged(): void;
  /** An attached view that has not settled: no view at all waits on nothing. */
  isPending(): boolean;
  subscribe(listener: () => void): () => void;
  /** Pending until a view of `shown()`, read at each change, settles. Rejects once `signal` aborts. */
  whenSettled(signal?: AbortSignal, shown?: () => LiveScene): Promise<ViewSettled>;
  /** Waits for a converging view's last picture. Rejects before it settles, and names the pending work. */
  captureImage(): Promise<RgbaImage>;
  isCapturePending(): boolean;
  /** Null while another view is attached: one status serves one view. */
  attach(scene: LiveScene): (() => void) | null;
  /** Keeps `frame` as the last frame: a view may fill the same record again for its next frame. */
  frameDrawn(frame: DrawnFrame): void;
  /** A capture reads through it a microtask after a settled full-size frame. Returns the removal. */
  readWith(read: () => RgbaImage): () => void;
}

interface PendingCapture {
  image: Promise<RgbaImage>;
  /** Of the full-size frames after the request. No later change starts it over, so each capture ends. */
  convergence: Convergence;
  resolve(pixels: RgbaImage): void;
  reject(error: Error): void;
}

/** The first settle `settledFor` reads, now or at a later notice of `subscribe`, until `signal` aborts. */
export function whenSettledOn(
  subscribe: (listener: () => void) => () => void,
  settledFor: () => ViewSettled | null,
  signal?: AbortSignal
): Promise<ViewSettled> {
  const now = settledFor();
  if (now) return Promise.resolve(now);
  if (signal?.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const stopListening = subscribe(() => {
      const value = settledFor();
      if (!value) return;
      stop();
      resolve(value);
    });
    const abandon = () => {
      stop();
      reject(signal!.reason);
    };
    function stop(): void {
      stopListening();
      signal?.removeEventListener('abort', abandon);
    }
    signal?.addEventListener('abort', abandon, { once: true });
  });
}

export function createViewStatusStore(): ViewStatusStore {
  // A count of announcements, so the store notifies on each one.
  const announcements = createExternalStore(0);
  let live: LiveScene | null = null;
  let lastFrame: DrawnFrame | null = null;
  // What subscribers last heard, so a view that settles again on the same facts still tells them.
  let announced: ViewSettled | null = null;
  let isAnnouncedConverging = false;
  const convergence = new Convergence();
  let capture: PendingCapture | null = null;
  let reader: (() => RgbaImage) | null = null;
  let isReadQueued = false;
  const pending: PendingSceneWork = { resources: 0, textures: 0, fonts: 0, modules: 0 };
  let frame: FrameStats | null = null;
  // Written by `attach`, and by the first settle after it.
  let attachedAt = 0;
  let loadMs: number | null = null;
  let loading: ViewLoading = EMPTY_VIEW_STATUS.loading!;
  // Written by `attach` and a settle: a second view of a loaded scene, as a mode switch mounts, is loaded.
  let shownScene: LiveScene | null = null;
  let loadedScene: LiveScene | null = null;
  let isSoftwareRendering = false;
  let freelook: ViewFreelook | null = null;
  // Written only by `status`, and cleared by each change it shows.
  let shown: ViewStatus | null = null;
  const undrawn = createUndrawnNodes();
  // Many nodes report as a scene mounts, so their reports reach the subscribers once per task.
  let isUndrawnNoticeQueued = false;
  undrawn.subscribe(() => {
    shown = null;
    if (isUndrawnNoticeQueued) return;
    isUndrawnNoticeQueued = true;
    queueMicrotask(() => {
      isUndrawnNoticeQueued = false;
      notify();
    });
  });

  const showsDrawnState = () => live !== null && lastFrame !== null && live.revision() === lastFrame.revision;
  // Nested viewports draw before their parent in one frame, so one frame shows a revision whole.
  const settled = (): ViewSettled | null =>
    showsDrawnState() &&
    !hasPendingWork(lastFrame!.work) &&
    lastFrame!.awaitedCamera === null &&
    !lastFrame!.isAwaitingYield &&
    !lastFrame!.isAwaitingProbes &&
    !lastFrame!.isAwaitingSky &&
    !lastFrame!.isAwaitingRestore
      ? lastFrame!.facts
      : null;

  const isConverging = () => settled() !== null && convergence.isConverging;

  const notify = () => {
    shown = null;
    announcements.set(announcements.get() + 1);
  };

  /** A view reuses the frame object. Keep the estimate in the loading snapshot. @perFrame */
  function updateLoadingFrames(): boolean {
    const canEstimate = live !== loadedScene && showsDrawnState() && !hasPendingWork(lastFrame!.work);
    const frames = canEstimate ? lastFrame!.framesToConverge : 0;
    if (frames === (loading.framesToConverge ?? 0)) return false;
    const { splash } = loading;
    loading = frames ? { splash, framesToConverge: frames } : { splash };
    return true;
  }

  function announce(now = settled()): void {
    announced = now;
    isAnnouncedConverging = isConverging();
    if (now && loadMs === null) loadMs = performance.now() - attachedAt;
    if (now) loadedScene = live;
    updateLoadingFrames();
    notify();
  }

  function publish(hasWorkChange = false): void {
    const now = settled();
    if (now !== announced || isConverging() !== isAnnouncedConverging) announce(now);
    else if ((!now && updateLoadingFrames()) || hasWorkChange) notify();
  }

  function status(): ViewStatus {
    const now = settled();
    // An edit can change both the settled state and the frame estimate before the first notice.
    if ((!now && updateLoadingFrames()) || shown?.settled !== now) shown = null;
    shown ??= {
      settled: now,
      pending: { ...pending },
      frame,
      loadMs,
      loading: shownScene !== null && shownScene === loadedScene ? null : loading,
      undrawn: undrawn.nodes(),
      isSoftwareRendering,
      freelook,
    };
    return shown;
  }

  function updatePending(work: PendingSceneWork): boolean {
    if (isSamePendingWork(work, pending)) return false;
    Object.assign(pending, work);
    return true;
  }

  function pendingReason(): string {
    if (!live) return 'no view mounted';
    if (!lastFrame) return 'no frame drawn';
    if (hasPendingWork(lastFrame.work)) return `${describePendingWork(lastFrame.work)} still loading`;
    if (lastFrame.awaitedCamera !== null)
      return `the view does not draw through "${lastFrame.awaitedCamera}" yet`;
    if (lastFrame.isAwaitingYield) return 'the scene has not answered whether it holds a sun and a sky';
    if (lastFrame.isAwaitingProbes) return 'a reflection probe that has not captured yet';
    if (lastFrame.isAwaitingSky) return 'a sky whose radiance has not baked its last change';
    if (lastFrame.isAwaitingRestore) return 'a lost WebGL context, or work its restore has not redone';
    return 'a change to the scene that no frame has drawn';
  }

  function whenSettled(signal?: AbortSignal, shown?: () => LiveScene): Promise<ViewSettled> {
    // Read at each announcement, so a wait follows every scene switch after it.
    const settledFor = () => (shown === undefined || live === shown() ? settled() : null);
    return whenSettledOn(announcements.subscribe, settledFor, signal);
  }

  function captureImage(): Promise<RgbaImage> {
    if (capture) return capture.image;
    if (!settled()) return Promise.reject(new Error(`expected a settled view, got ${pendingReason()}`));
    let resolve: (pixels: RgbaImage) => void = () => {};
    let reject: (error: Error) => void = () => {};
    const image = new Promise<RgbaImage>((onResolve, onReject) => {
      resolve = onResolve;
      reject = onReject;
    });
    capture = { image, convergence: new Convergence(lastFrame!.framesToConverge), resolve, reject };
    notify();
    queueRead();
    return image;
  }

  const isCaptureDue = () =>
    capture !== null &&
    lastFrame?.isFullSize === true &&
    settled() !== null &&
    !capture.convergence.isConverging;

  // A microtask, so a frame that makes a capture due finishes before the read draws its own.
  function queueRead(): void {
    if (isReadQueued || !reader || !isCaptureDue()) return;
    isReadQueued = true;
    queueMicrotask(() => {
      isReadQueued = false;
      if (reader && isCaptureDue()) read(reader);
    });
  }

  function read(pixels: () => RgbaImage): void {
    const done = capture;
    capture = null;
    try {
      done?.resolve(pixels());
    } catch (error) {
      done?.reject(new Error(`expected the view's pixels, got ${String(error)}`));
    }
    notify();
  }

  function readWith(pixels: () => RgbaImage): () => void {
    reader = pixels;
    queueRead();
    return () => {
      if (reader === pixels) reader = null;
    };
  }

  function attach(scene: LiveScene): (() => void) | null {
    if (live) return null;
    live = scene;
    shownScene = scene;
    attachedAt = performance.now();
    loadMs = null;
    convergence.startOver();
    announce();
    // A change no frame has drawn makes `settled` pending at once, so a host hears it.
    const stopListening = scene.subscribe(() => {
      convergence.startOver();
      announce();
    });
    return () => {
      stopListening();
      if (live !== scene) return;
      live = null;
      lastFrame = null;
      const left = capture;
      capture = null;
      left?.reject(new Error('expected the view to stay mounted until its capture'));
      announce();
    };
  }

  /** @perFrame */
  function followConvergence({ framesToConverge, isFullSize }: DrawnFrame): void {
    if (settled() === null) return convergence.startOver();
    convergence.frameDrawn(framesToConverge);
    if (isFullSize) capture?.convergence.frameDrawn(framesToConverge);
  }

  function frameDrawn(drawn: DrawnFrame): void {
    lastFrame = drawn;
    followConvergence(drawn);
    // A host must never hear a drained queue with the estimate from a previous frame.
    publish(updatePending(drawn.work));
    queueRead();
  }

  return {
    status,
    workChanged(work) {
      if (updatePending(work)) notify();
    },
    reportUndrawn: undrawn.report,
    splashChanged(splash) {
      if (splash === loading.splash) return;
      loading = { ...loading, splash };
      notify();
    },
    softwareRenderingFound() {
      if (isSoftwareRendering) return;
      isSoftwareRendering = true;
      notify();
    },
    frameMeasured(stats) {
      if (stats === frame) return;
      frame = stats;
      notify();
    },
    freelookChanged(next) {
      if (next?.isToggled === freelook?.isToggled && next?.isAvailable === freelook?.isAvailable) return;
      freelook = next;
      notify();
    },
    settled,
    isConverging,
    viewChanged() {
      convergence.startOver();
      publish();
    },
    isPending: () => live !== null && settled() === null,
    subscribe: announcements.subscribe,
    whenSettled,
    captureImage,
    isCapturePending: () => capture !== null,
    attach,
    frameDrawn,
    readWith,
  };
}
