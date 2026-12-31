import type { PendingSceneWork } from '../sceneWork';
import type { DrawnFrame, LiveScene, ViewSettled } from './viewStatus';

export const NO_PENDING_WORK: PendingSceneWork = { resources: 0, textures: 0, fonts: 0, modules: 0 };

export const FACTS: ViewSettled = { scriptedNodeCount: 2, hasCurrentCamera: true };

export function frameOf(revision: number, work: PendingSceneWork = NO_PENDING_WORK): DrawnFrame {
  return {
    revision,
    isFullSize: true,
    awaitedCamera: null,
    isAwaitingYield: false,
    isAwaitingProbes: false,
    isAwaitingSky: false,
    isAwaitingRestore: false,
    framesToConverge: 0,
    work,
    facts: FACTS,
  };
}

/** A scene at `revision()` that never tells of a change. */
export function sceneAt(revision: () => number): LiveScene {
  return { revision, subscribe: () => () => {} };
}
