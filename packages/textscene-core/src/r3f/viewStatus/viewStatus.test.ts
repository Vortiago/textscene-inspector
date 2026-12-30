import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createViewStatusStore,
  whenSettledOn,
  type DrawnFrame,
  type ViewSettled,
  type LiveScene,
} from './viewStatus';
import { createExternalStore } from '@textscene/utils/externalStore';
import type { PendingSceneWork } from '../sceneWork';
import type { FrameStats } from '../frameProfile/frameStats';
import { projectBootSplash } from '../../parser/projectBootSplash';
import { FACTS, NO_PENDING_WORK, frameOf, sceneAt } from './drawnFrame.testkit';

/** One step, then one frame for each of Godot's 16 jitters. */
const STILL_FOG_FRAMES = 17;
/** Ten frames that settle a load, then one capture a frame of the 64 probes an atlas holds. */
const PROBE_CAPTURE_FRAMES = 73;
const SPLASH = { ...projectBootSplash(null), image: 'res://splash.png' };

/** A frame that leaves a still view `framesToConverge` frames to draw. A playing view repeats one count. */
function convergingFrame(framesToConverge = 16, revision = 1): DrawnFrame {
  return { ...frameOf(revision), framesToConverge };
}

/** A status with a view attached whose scene is now at `live()`. */
function attachedStatus(live: () => number = () => 1) {
  const status = createViewStatusStore();
  status.attach(sceneAt(live));
  return status;
}

function drawFrame(status: ReturnType<typeof createViewStatusStore>, revision = 1) {
  status.frameDrawn(frameOf(revision));
}

/** Draws `count` frames that each start the convergence over. */
function drawPlayingFrames(status: ReturnType<typeof createViewStatusStore>, count: number) {
  for (let frame = 0; frame < count; frame++) status.frameDrawn(convergingFrame());
}

/** A status whose view has played until it counts as final. */
function playedStatus(scene: LiveScene = sceneAt(() => 1)) {
  const status = createViewStatusStore();
  status.attach(scene);
  drawPlayingFrames(status, STILL_FOG_FRAMES);
  expect(status.isConverging()).toBe(false);
  return status;
}

/** A scene at revision 1 that `edit` moves on. */
function editableScene() {
  const revision = createExternalStore(1);
  return {
    revision: revision.get,
    subscribe: revision.subscribe,
    edit: () => revision.set(revision.get() + 1),
  };
}

describe('the load time of a view', () => {
  afterEach(() => vi.restoreAllMocks());

  it('times the load from the attach to the first settled frame', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const status = attachedStatus();
    now.mockReturnValue(1250);
    status.frameDrawn(frameOf(1, { resources: 1, textures: 0, fonts: 0, modules: 0 }));
    expect(status.status().loadMs).toBeNull();
    now.mockReturnValue(4000);
    drawFrame(status);
    expect(status.status().loadMs).toBe(3000);
  });

  it('keeps the first load time when an edit leaves the view pending again (edge case)', () => {
    let live = 1;
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    const status = attachedStatus(() => live);
    now.mockReturnValue(500);
    drawFrame(status);
    live = 2;
    now.mockReturnValue(900);
    drawFrame(status, 2);
    expect(status.status().loadMs).toBe(500);
  });
});

describe('the loading state of a view', () => {
  it("is loading, with the project's boot splash, until its first settled frame", () => {
    const status = attachedStatus();
    status.splashChanged(SPLASH);
    expect(status.status().loading).toEqual({ splash: SPLASH });
    drawFrame(status);
    expect(status.status().loading).toBeNull();
  });

  it('has no splash until the project file loads', () => {
    expect(attachedStatus().status().loading).toEqual({ splash: null });
  });

  it('reports only changes in the frames left while the first reflections draw', () => {
    const store = attachedStatus();
    const reports: number[] = [];
    store.subscribe(() => reports.push(store.status().loading?.framesToConverge ?? 0));
    const frame = { ...convergingFrame(7), isAwaitingProbes: true };
    store.frameDrawn(frame);
    const first = store.status().loading;
    store.frameDrawn(frame);
    frame.framesToConverge = 6;
    store.frameDrawn(frame);
    expect(reports).toEqual([7, 6]);
    expect(first?.framesToConverge).toBe(7);
    expect(store.settled()).toBeNull();
    store.splashChanged(SPLASH);
    expect(store.status().loading).toEqual({ splash: SPLASH, framesToConverge: 6 });
    frame.framesToConverge = 0;
    store.frameDrawn(frame);
    expect(store.status().loading).toEqual({ splash: SPLASH });
    drawFrame(store);
    expect(store.status().loading).toBeNull();
  });

  it('reports the queue and the estimate from the same frame, together', () => {
    const store = attachedStatus();
    const reports: [number, number | undefined][] = [];
    store.subscribe(() => {
      const { pending, loading } = store.status();
      reports.push([pending.resources, loading?.framesToConverge]);
    });
    const waiting = { ...convergingFrame(7), isAwaitingProbes: true };
    const work = { ...NO_PENDING_WORK, resources: 1 };
    store.frameDrawn({ ...waiting, work });
    store.workChanged(NO_PENDING_WORK);
    store.frameDrawn({ ...waiting, framesToConverge: 6 });
    store.frameDrawn({ ...waiting, work, framesToConverge: 5 });
    store.frameDrawn({ ...waiting, framesToConverge: 4 });
    expect(reports).toEqual([
      [1, undefined],
      [0, undefined],
      [0, 6],
      [1, undefined],
      [0, 4],
    ]);
  });

  it('drops an old estimate as soon as the revision changes, before a notice', () => {
    let revision = 1;
    const store = attachedStatus(() => revision);
    const frame = { ...convergingFrame(4), isAwaitingProbes: true };
    store.frameDrawn(frame);
    expect(store.status().loading?.framesToConverge).toBe(4);
    revision++;
    expect(store.status().loading).toEqual({ splash: null });
    store.frameDrawn({ ...frame, framesToConverge: 3 });
    expect(store.status().loading).toEqual({ splash: null });
  });

  it('drops the frame estimate on an edit or remount and keeps a loaded view quiet', () => {
    const scene = editableScene();
    const store = createViewStatusStore();
    const detach = store.attach(scene)!;
    store.frameDrawn({ ...convergingFrame(4), isAwaitingProbes: true });
    scene.edit();
    expect(store.status().loading).toEqual({ splash: null });
    const waiting = { ...convergingFrame(3, 2), isAwaitingProbes: true };
    store.frameDrawn(waiting);
    expect(store.status().loading?.framesToConverge).toBe(3);
    detach();
    store.attach(sceneAt(() => 2));
    expect(store.status().loading).toEqual({ splash: null });
    drawFrame(store, 2);
    store.frameDrawn(waiting);
    let notices = 0;
    store.subscribe(() => notices++);
    store.frameDrawn({ ...waiting, framesToConverge: 2 });
    expect(notices).toBe(0);
    expect(store.status().loading).toBeNull();
  });

  it('stays loaded through an edit that leaves the view pending again', () => {
    let live = 1;
    const status = attachedStatus(() => live);
    drawFrame(status);
    live = 2;
    expect(status.status().loading).toBeNull();
  });

  it('stays loaded when another view of the same scene attaches, as a mode switch does', () => {
    const status = createViewStatusStore();
    const scene = sceneAt(() => 1);
    const detach = status.attach(scene)!;
    drawFrame(status);
    detach();
    status.attach(scene);
    expect(status.status().loading).toBeNull();
  });

  it('stays loaded while no view is attached after its scene loaded', () => {
    const status = createViewStatusStore();
    const detach = status.attach(sceneAt(() => 1))!;
    drawFrame(status);
    detach();
    expect(status.status().loading).toBeNull();
  });

  it('loads again when a view of another scene attaches', () => {
    const status = createViewStatusStore();
    const detach = status.attach(sceneAt(() => 1))!;
    drawFrame(status);
    detach();
    status.attach(sceneAt(() => 1));
    expect(status.status().loading).not.toBeNull();
  });
});

describe('the settled signal of a view', () => {
  it('resolves a wait from before a view was replaced once the next view settles', async () => {
    const status = createViewStatusStore();
    const scene = sceneAt(() => 1);
    const detachFirst = status.attach(scene)!;
    const settled = status.whenSettled();
    detachFirst();
    status.attach(scene);
    expect(status.settled()).toBeNull();
    drawFrame(status);
    await expect(settled).resolves.toEqual(FACTS);
  });

  it('waits for the scene a switch names, though the scene before it has settled', async () => {
    const status = attachedStatus();
    drawFrame(status);
    const next = sceneAt(() => 1);
    let isSettled = false;
    void status.whenSettled(undefined, () => next).then(() => (isSettled = true));
    await Promise.resolve();
    expect(isSettled).toBe(false);
  });

  it('resolves a wait for a switched scene once that scene draws settled', async () => {
    const status = createViewStatusStore();
    const detachFirst = status.attach(sceneAt(() => 1))!;
    drawFrame(status);
    const next = sceneAt(() => 1);
    const settled = status.whenSettled(undefined, () => next);
    detachFirst();
    status.attach(next);
    drawFrame(status);
    await expect(settled).resolves.toEqual(FACTS);
  });

  it('follows a later switch: a wait from during the first scene resolves on the scene drawn now', async () => {
    const status = createViewStatusStore();
    const first = sceneAt(() => 1);
    const next = sceneAt(() => 1);
    let shown = first;
    const detachFirst = status.attach(first)!;
    const settled = status.whenSettled(undefined, () => shown);
    shown = next;
    detachFirst();
    status.attach(next);
    drawFrame(status);
    await expect(settled).resolves.toEqual(FACTS);
  });

  it('is pending with no view attached, though no view waits on it', () => {
    const status = createViewStatusStore();
    expect(status.settled()).toBeNull();
    expect(status.isPending()).toBe(false);
  });

  it('holds an attached view pending until it settles', () => {
    const status = attachedStatus();
    expect(status.isPending()).toBe(true);
    drawFrame(status);
    expect(status.isPending()).toBe(false);
  });

  it('settles on the first frame that draws the current revision with no pending work', () => {
    const status = attachedStatus();
    expect(status.settled()).toBeNull();
    drawFrame(status);
    expect(status.settled()).toEqual(FACTS);
  });

  it.each<[string, PendingSceneWork]>([
    ['a resource', { resources: 1, textures: 0, fonts: 0, modules: 0 }],
    ['a texture', { resources: 0, textures: 1, fonts: 0, modules: 0 }],
    ['a font', { resources: 0, textures: 0, fonts: 1, modules: 0 }],
  ])('is pending on a frame drawn while %s is on its way', (_, work) => {
    const status = attachedStatus();
    drawFrame(status);
    status.frameDrawn(frameOf(1, work));
    expect(status.settled()).toBeNull();
    drawFrame(status);
    expect(status.settled()).toEqual(FACTS);
  });

  it('is pending again once the scene shows a change that no frame has drawn', () => {
    let live = 1;
    const status = attachedStatus(() => live);
    drawFrame(status);
    live = 2;
    expect(status.settled()).toBeNull();
  });

  it('tells its subscribers when the scene changes, so a host hears the pending state', () => {
    let tell = () => {};
    const status = createViewStatusStore();
    status.attach({
      revision: () => 1,
      subscribe: (listener) => ((tell = listener), () => {}),
    });
    let notices = 0;
    status.subscribe(() => notices++);
    tell();
    expect(notices).toBe(1);
  });

  it('tells its subscribers when it settles again on the same facts after a change', () => {
    let tell = () => {};
    let live = 1;
    const status = createViewStatusStore();
    status.attach({
      revision: () => live,
      subscribe: (listener) => ((tell = listener), () => {}),
    });
    drawFrame(status);
    const heard: (ViewSettled | null)[] = [];
    status.subscribe(() => heard.push(status.settled()));
    const changed = 2;
    live = changed;
    tell();
    drawFrame(status, changed);
    expect(heard).toEqual([null, FACTS]);
  });

  it('stays pending on frames that draw an older revision, and settles on one that draws the change', () => {
    let live = 1;
    const status = attachedStatus(() => live);
    drawFrame(status);
    live = 2;
    drawFrame(status, 1);
    expect(status.settled()).toBeNull();
    drawFrame(status, 2);
    expect(status.settled()).toEqual(FACTS);
  });

  it('keeps one settled object while the facts hold, so a hook renders once', () => {
    const status = attachedStatus();
    drawFrame(status);
    const first = status.settled();
    drawFrame(status);
    drawFrame(status);
    expect(status.settled()).toBe(first);
  });

  it('refuses a second view while one is attached, and takes one after it leaves', () => {
    const status = createViewStatusStore();
    const detach = status.attach(sceneAt(() => 1));
    expect(status.attach(sceneAt(() => 1))).toBeNull();
    detach!();
    expect(status.attach(sceneAt(() => 1))).not.toBeNull();
  });

  it('tells its subscribers when it settles and when a view leaves', () => {
    const status = createViewStatusStore();
    const detach = status.attach(sceneAt(() => 1));
    let notices = 0;
    status.subscribe(() => notices++);
    drawFrame(status);
    expect(notices).toBe(1);
    detach!();
    expect(status.settled()).toBeNull();
    expect(notices).toBe(2);
  });

  it('resolves a wait on the frame that settles the view', async () => {
    const status = attachedStatus();
    const settled = status.whenSettled();
    drawFrame(status);
    await expect(settled).resolves.toEqual(FACTS);
  });

  it('rejects a wait whose signal aborts before the view settles', async () => {
    const status = attachedStatus();
    const disposal = new AbortController();
    const settled = status.whenSettled(disposal.signal);
    disposal.abort(new Error('disposed'));
    await expect(settled).rejects.toThrow('disposed');
  });
});

describe('the capture of a view', () => {
  const PIXELS = { width: 2, height: 1, data: new Uint8Array(8) };

  it('rejects with no view attached', async () => {
    await expect(createViewStatusStore().captureImage()).rejects.toThrow(
      'expected a settled view, got no view mounted'
    );
  });

  it('rejects before the view settles, and names the pending work', async () => {
    const status = attachedStatus();
    status.frameDrawn(frameOf(1, { resources: 2, textures: 1, fonts: 0, modules: 0 }));
    await expect(status.captureImage()).rejects.toThrow(
      'expected a settled view, got 2 resources and 1 texture still loading'
    );
  });

  it('rejects on a frame drawn before the scene answers whether it holds a sun and a sky', async () => {
    const status = attachedStatus();
    status.frameDrawn({ ...frameOf(1), isAwaitingYield: true });
    await expect(status.captureImage()).rejects.toThrow(
      'expected a settled view, got the scene has not answered whether it holds a sun and a sky'
    );
  });

  it('rejects on a frame drawn before a reflection probe has captured', async () => {
    const status = attachedStatus();
    status.frameDrawn({ ...frameOf(1), isAwaitingProbes: true });
    await expect(status.captureImage()).rejects.toThrow(
      'expected a settled view, got a reflection probe that has not captured yet'
    );
  });

  it('rejects on a frame drawn while a sky bakes a change in steps', async () => {
    const status = attachedStatus();
    status.frameDrawn({ ...frameOf(1), isAwaitingSky: true });
    await expect(status.captureImage()).rejects.toThrow(
      'expected a settled view, got a sky whose radiance has not baked its last change'
    );
  });

  it('rejects on a frame drawn before a lost context is restored and its work redone', async () => {
    const status = attachedStatus();
    status.frameDrawn({ ...frameOf(1), isAwaitingRestore: true });
    await expect(status.captureImage()).rejects.toThrow(
      'expected a settled view, got a lost WebGL context, or work its restore has not redone'
    );
  });

  it('rejects while a change to the scene waits for its frame', async () => {
    let live = 1;
    const status = attachedStatus(() => live);
    drawFrame(status);
    live = 2;
    await expect(status.captureImage()).rejects.toThrow(
      'expected a settled view, got a change to the scene that no frame has drawn'
    );
  });

  it("reads through the view's reader, a microtask after the capture is asked", async () => {
    const status = attachedStatus();
    status.readWith(() => PIXELS);
    drawFrame(status);
    const image = status.captureImage();
    expect(status.isCapturePending()).toBe(true);
    await expect(image).resolves.toBe(PIXELS);
    expect(status.isCapturePending()).toBe(false);
  });

  it('holds the window at full size, and reads it on the first full-size frame', async () => {
    const status = attachedStatus();
    let reads = 0;
    status.readWith(() => {
      reads += 1;
      return PIXELS;
    });
    status.frameDrawn({ ...frameOf(1), isFullSize: false });
    const image = status.captureImage();
    await Promise.resolve();
    expect(reads).toBe(0);
    drawFrame(status);
    await expect(image).resolves.toBe(PIXELS);
    expect(reads).toBe(1);
  });

  it('waits for the picture a still view converges on, however many frames it takes', async () => {
    const status = attachedStatus();
    const read = vi.fn(() => PIXELS);
    status.readWith(read);
    status.frameDrawn(convergingFrame(PROBE_CAPTURE_FRAMES));
    const image = status.captureImage();
    for (let left = PROBE_CAPTURE_FRAMES - 1; left > 0; left--) status.frameDrawn(convergingFrame(left));
    await Promise.resolve();
    expect(read).not.toHaveBeenCalled();

    drawFrame(status);
    await expect(image).resolves.toBe(PIXELS);
  });

  it('reads a view that never converges, as a playing one, after the frames a still view takes', async () => {
    const status = attachedStatus();
    const read = vi.fn(() => PIXELS);
    status.readWith(read);
    status.frameDrawn(convergingFrame());
    const image = status.captureImage();
    for (let frame = 1; frame < STILL_FOG_FRAMES; frame++) status.frameDrawn(convergingFrame());
    await Promise.resolve();
    expect(read).not.toHaveBeenCalled();

    status.frameDrawn(convergingFrame());
    await expect(image).resolves.toBe(PIXELS);
  });

  it('reads a view that a host moves before each frame, which never ends its convergence', async () => {
    const status = attachedStatus();
    status.readWith(() => PIXELS);
    status.frameDrawn(convergingFrame());
    const image = status.captureImage();
    for (let frame = 0; frame < STILL_FOG_FRAMES; frame++) {
      status.viewChanged();
      status.frameDrawn(convergingFrame());
    }

    expect(status.isConverging()).toBe(true);
    await expect(image).resolves.toBe(PIXELS);
  });

  it('waits for a view that converges again after it has played for long (edge case)', async () => {
    const status = attachedStatus();
    const read = vi.fn(() => PIXELS);
    status.readWith(read);
    for (let frame = 0; frame < 100; frame++) status.frameDrawn(convergingFrame());
    void status.captureImage();
    status.frameDrawn(convergingFrame(15));
    await Promise.resolve();

    expect(status.isConverging()).toBe(false);
    expect(read).not.toHaveBeenCalled();
  });

  it('counts no frame below full size, as a full-size frame converges anew (edge case)', async () => {
    const status = attachedStatus();
    const read = vi.fn(() => PIXELS);
    status.readWith(read);
    status.frameDrawn({ ...convergingFrame(), isFullSize: false });
    void status.captureImage();
    for (let frame = 0; frame < STILL_FOG_FRAMES; frame++)
      status.frameDrawn({ ...convergingFrame(), isFullSize: false });

    status.frameDrawn(convergingFrame());
    await Promise.resolve();
    expect(read).not.toHaveBeenCalled();
  });

  it('waits for a reader, and reads once a view gives one', async () => {
    const status = attachedStatus();
    drawFrame(status);
    const image = status.captureImage();
    await Promise.resolve();
    expect(status.isCapturePending()).toBe(true);
    status.readWith(() => PIXELS);
    await expect(image).resolves.toBe(PIXELS);
  });

  it('gives a second capture asked before the read the same image', () => {
    const status = attachedStatus();
    drawFrame(status);
    expect(status.captureImage()).toBe(status.captureImage());
  });

  it('rejects a capture whose read throws, and lets the view draw at its own size again', async () => {
    const status = attachedStatus();
    drawFrame(status);
    status.readWith(() => {
      throw new Error('context lost');
    });
    const image = status.captureImage();
    await expect(image).rejects.toThrow("expected the view's pixels, got Error: context lost");
    expect(status.isCapturePending()).toBe(false);
  });

  it('rejects a capture the view leaves before it reads', async () => {
    const status = createViewStatusStore();
    const detach = status.attach(sceneAt(() => 1));
    drawFrame(status);
    const image = status.captureImage();
    detach!();
    await expect(image).rejects.toThrow('expected the view to stay mounted until its capture');
  });
});

describe('a view that converges', () => {
  it('is settled, as its scene is whole, and converging until a frame changes no more', () => {
    const status = attachedStatus();
    status.frameDrawn(convergingFrame());
    expect([status.settled(), status.isConverging()]).toEqual([FACTS, true]);

    drawFrame(status);
    expect([status.settled(), status.isConverging()]).toEqual([FACTS, false]);
  });

  it('tells its subscribers when it starts and when it ends, and of no frame between', () => {
    const status = attachedStatus();
    drawFrame(status);
    const heard = vi.fn();
    status.subscribe(heard);
    // One record filled in place, as a view reports its frames.
    const frame = convergingFrame();
    status.frameDrawn(frame);
    status.frameDrawn(frame);
    expect(heard).toHaveBeenCalledTimes(1);

    frame.framesToConverge = 0;
    status.frameDrawn(frame);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('counts as final after the frames a still view takes, when each frame starts over, as a playing one does', () => {
    const status = attachedStatus();
    for (let frame = 1; frame < STILL_FOG_FRAMES; frame++) status.frameDrawn(convergingFrame());
    expect(status.isConverging()).toBe(true);

    status.frameDrawn(convergingFrame());
    expect(status.isConverging()).toBe(false);
  });

  it('converges again once the page changes it, and tells its subscribers', () => {
    const status = playedStatus();
    const heard = vi.fn();
    status.subscribe(heard);

    status.viewChanged();

    expect(status.isConverging()).toBe(true);
    expect(heard).toHaveBeenCalledOnce();
  });

  it('converges again after an edit of its scene', () => {
    const scene = editableScene();
    const status = playedStatus(scene);

    scene.edit();
    status.frameDrawn(convergingFrame(16, 2));

    expect(status.isConverging()).toBe(true);
  });

  it('converges again after a load, whose content its probes capture', () => {
    const status = playedStatus();
    status.frameDrawn({ ...convergingFrame(), work: { ...NO_PENDING_WORK, resources: 1 } });
    status.frameDrawn(convergingFrame());

    expect(status.isConverging()).toBe(true);
  });

  it('converges in a new view after the one before it played', () => {
    const status = createViewStatusStore();
    const detach = status.attach(sceneAt(() => 1));
    drawPlayingFrames(status, STILL_FOG_FRAMES);
    detach!();
    status.attach(sceneAt(() => 1));
    status.frameDrawn(convergingFrame());

    expect(status.isConverging()).toBe(true);
  });

  it('tells nobody of a change to a view that has converged (edge case)', () => {
    const status = attachedStatus();
    drawFrame(status);
    const heard = vi.fn();
    status.subscribe(heard);

    status.viewChanged();

    expect(status.isConverging()).toBe(false);
    expect(heard).not.toHaveBeenCalled();
  });

  it('is not converging while it is pending, which says more (edge case)', () => {
    const status = attachedStatus();
    status.frameDrawn({ ...convergingFrame(), isAwaitingSky: true });
    expect(status.isConverging()).toBe(false);
  });
});

describe('the status a view reports', () => {
  it('gives the settled facts once the view settles, and null while it is pending', () => {
    const status = attachedStatus();
    expect(status.status().settled).toBeNull();
    drawFrame(status);
    expect(status.status().settled).toEqual(FACTS);
  });

  it('is pending at once when the scene changes after a read, before any notice (edge case)', () => {
    let live = 1;
    const status = attachedStatus(() => live);
    drawFrame(status);
    status.status();
    live = 2;
    expect(status.status().settled).toBeNull();
  });

  it('counts the resources, textures and fonts still loading, also while no frame draws', () => {
    const status = attachedStatus();
    drawFrame(status);
    status.workChanged({ resources: 4, textures: 2, fonts: 1, modules: 3 });
    expect(status.status().pending).toEqual({ resources: 4, textures: 2, fonts: 1, modules: 3 });
  });

  it('tells its subscribers when only the resources still loading change', () => {
    const status = attachedStatus();
    drawFrame(status);
    let notices = 0;
    status.subscribe(() => notices++);
    status.workChanged({ resources: 1, textures: 0, fonts: 0, modules: 0 });
    expect(notices).toBe(1);
  });

  it('keeps one status object while nothing changes, so a reader renders once', () => {
    const status = attachedStatus();
    drawFrame(status);
    const first = status.status();
    drawFrame(status);
    expect(status.status()).toBe(first);
  });

  it('names each node the view holds and does not draw, with its mesh types in name order', () => {
    const status = attachedStatus();
    status.reportUndrawn('Main/Cube', { meshType: 'TextMesh' });
    status.reportUndrawn('Main/Cube', { meshType: 'TorusMesh' });
    status.reportUndrawn('Main/Box', 'empty-shape');
    expect(status.status().undrawn).toEqual([
      { path: '/root/Main/Box', meshTypes: [], isEmptyShape: true, shaderErrors: [], hasNoComponent: false },
      {
        path: '/root/Main/Cube',
        meshTypes: ['TextMesh', 'TorusMesh'],
        isEmptyShape: false,
        shaderErrors: [],
        hasNoComponent: false,
      },
    ]);
  });

  it('names a node whose type has no component apart from its meshes and its shape', () => {
    const status = attachedStatus();
    status.reportUndrawn('Main/Future', 'no-component');
    status.reportUndrawn('Main/Future', { meshType: 'TextMesh' });
    expect(status.status().undrawn).toEqual([
      {
        path: '/root/Main/Future',
        meshTypes: ['TextMesh'],
        isEmptyShape: false,
        shaderErrors: [],
        hasNoComponent: true,
      },
    ]);
  });

  it('drops a node once every report of it ends', () => {
    const status = attachedStatus();
    const endFirst = status.reportUndrawn('Main/Cube', { meshType: 'TextMesh' });
    const endSecond = status.reportUndrawn('Main/Cube', { meshType: 'TextMesh' });
    endFirst();
    expect(status.status().undrawn).toHaveLength(1);
    endSecond();
    expect(status.status().undrawn).toEqual([]);
  });

  it('reports software rendering once the view finds it', () => {
    const status = attachedStatus();
    expect(status.status().isSoftwareRendering).toBe(false);
    status.softwareRenderingFound();
    expect(status.status().isSoftwareRendering).toBe(true);
  });

  it('gives the last window of frame numbers, and null once the profile stops', () => {
    const status = attachedStatus();
    const stats = { fps: 60, frameMs: 16.7 } as FrameStats;
    status.frameMeasured(stats);
    expect(status.status().frame).toBe(stats);
    status.frameMeasured(null);
    expect(status.status().frame).toBeNull();
  });
});

describe('whenSettledOn', () => {
  it('resolves at once with a settle it already reads', async () => {
    const notices = createExternalStore(0);
    await expect(whenSettledOn(notices.subscribe, () => FACTS)).resolves.toBe(FACTS);
  });

  it('resolves at the first notice that reads a settle', async () => {
    const notices = createExternalStore(0);
    let settled: ViewSettled | null = null;
    const wait = whenSettledOn(notices.subscribe, () => settled);
    notices.set(1);
    settled = FACTS;
    notices.set(2);
    await expect(wait).resolves.toBe(FACTS);
  });

  it('rejects with the reason of an abort before a settle', async () => {
    const notices = createExternalStore(0);
    const disposal = new AbortController();
    const wait = whenSettledOn(notices.subscribe, () => null, disposal.signal);
    disposal.abort(new Error('disposed'));
    await expect(wait).rejects.toThrow('disposed');
  });

  it('rejects at once for a signal aborted before the wait, and subscribes to nothing', async () => {
    const subscribe = vi.fn(() => () => {});
    const wait = whenSettledOn(subscribe, () => null, AbortSignal.abort(new Error('gone')));
    await expect(wait).rejects.toThrow('gone');
    expect(subscribe).not.toHaveBeenCalled();
  });

  it('stops listening once the wait settles', async () => {
    const notices = createExternalStore(0);
    let settled: ViewSettled | null = null;
    const listening = vi.fn();
    const subscribe = (listener: () => void) => notices.subscribe(() => (listening(), listener()));
    const wait = whenSettledOn(subscribe, () => settled);
    settled = FACTS;
    notices.set(1);
    await wait;
    notices.set(2);
    expect(listening).toHaveBeenCalledTimes(1);
  });
});
