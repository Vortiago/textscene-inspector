import { pinViewShaderTime, readViewEffectStages, recordFrames } from '@textscene/core';
import { readViewDevices, sampleSceneJobs } from '@textscene/core/viewRecording';
import { variant, type NodeHandle, type Scene } from '@textscene/renderer';
import { resRelativePath, RES_SCHEME } from '@textscene/core/resources/resPath';

/** What the browser console and a capture script reach: the open scene and the Variant reader. */
export interface SceneConsole {
  readonly uploadResource: (path: string, file: File | null) => void;
  readonly scene: Scene;
  readonly variant: typeof variant;
  /** Selects a node, or none for null, as a click does. A capture script selects a node the tree hides. */
  readonly select: (node: NodeHandle | null) => void;
  /** `await textscene.devices()` reports the views' drawing buffers and GPUs even with Performance off. */
  readonly devices: typeof readViewDevices;
  /** A fresh read, even when the worker has drawn no frame since the last sample. */
  readonly sampleJobs: (events?: boolean) => ReturnType<typeof sampleSceneJobs>;
  /** `await textscene.profile({ frames: 240, saturate: true })` draws extra frames for GPU timing. */
  readonly profile: typeof recordFrames;
  /** `const end = await textscene.effectStages()`, frames, `await end()`: the last frame's effect targets. */
  readonly effectStages: typeof readViewEffectStages;
  /** `await textscene.pinShaderTime(0.75)` holds every view's `TIME` at 0.75 s; null frees it. */
  readonly pinShaderTime: typeof pinViewShaderTime;
}

declare global {
  interface Window {
    /** Written only by {@link exposeScene}: the scene the previewer shows now. */
    textscene?: SceneConsole;
  }
}

/** Puts the open scene on `window.textscene`, so a person or a capture script writes its nodes. */
export function exposeScene(
  scene: Scene,
  select: (node: NodeHandle | null) => void,
  replace: SceneConsole['uploadResource']
): () => void {
  const current: SceneConsole = {
    scene,
    variant,
    select,
    devices: readViewDevices,
    sampleJobs: (events) => sampleSceneJobs(scene, events),
    profile: recordFrames,
    effectStages: readViewEffectStages,
    pinShaderTime: pinViewShaderTime,
    uploadResource(path, file) {
      if (window.textscene !== current) throw new Error('The active scene changed');
      const relative = resRelativePath(path);
      if (!relative || path !== RES_SCHEME + relative || path.includes('\0') || path === scene.rootScenePath)
        throw new Error('Expected a project-relative res:// dependency');
      if (file !== null && !(file instanceof File)) throw new Error('Expected a File or null');
      replace(path, file);
    },
  };
  window.textscene = current;
  return () => {
    if (window.textscene === current) delete window.textscene;
  };
}
