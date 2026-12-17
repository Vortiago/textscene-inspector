import type { Scene } from '../../scene/openScene.js';
import { encodePng } from '../../utils/encodePng.js';
import type { ViewSettled, ViewStatus, ViewStatusSource } from './viewStatus.js';

/** What a view answers of its frames, in every mode: `mountScene` and a `TscnCanvas` ref give it. */
export interface ViewAnswers {
  /** Waits again after a scene change. Rejects once the view ends, or for a path to no Camera3D. */
  readonly settled: Promise<ViewSettled>;
  /** In-game at the window's size, 3D and 2D at the canvas's size. Rejects before `settled`. */
  captureImage(): Promise<Blob>;
  /** What the view reports of itself now. `onStatusChange` tells of each change but the frame numbers. */
  status(): ViewStatus;
}

/** The view's state that `settled` checks once the loads end. */
export interface AnsweringView {
  /** The scene the view draws now. */
  scene(): Scene;
  store: ViewStatusSource;
  /** Aborts with the reason the view will never settle. */
  ending: AbortSignal;
  /** The Camera3D the 3D mode looks through now, or null. */
  lookedThrough(): string | null;
  /** Rejects unless the scene the view drew has a Camera3D at `path`, once its loads end. */
  assertCamera(path: string): void | Promise<void>;
}

export function viewAnswers({
  scene,
  store,
  ending,
  lookedThrough,
  assertCamera,
}: AnsweringView): ViewAnswers {
  const ended = () => Promise.reject(ending.reason as Error);
  return {
    get settled() {
      if (ending.aborted) return ended();
      return store.whenSettled(ending, scene).then(async (settled) => {
        const camera = lookedThrough();
        if (camera !== null) await assertCamera(camera);
        return settled;
      });
    },
    captureImage() {
      if (ending.aborted) return ended();
      return store.captureImage().then(encodePng);
    },
    status: store.status,
  };
}
