import type { NodeHandle } from './nodeHandle.js';
import type { Scene } from './openScene.js';

/**
 * @canonical the node at a path another thread found, once this scene's own load seats it there
 * Rejects once no file still loads and the node is missing, as when its scene drops it, or on `stopped`.
 */
export function whenNodeLoads(scene: Scene, path: string, stopped: AbortSignal): Promise<NodeHandle> {
  return new Promise((resolve, reject) => {
    const stopObserving = scene.observe(null, check);
    const stopSubscribing = scene.subscribe(check);
    const abandon = () => settle(() => reject(stopped.reason));
    stopped.addEventListener('abort', abandon, { once: true });
    if (stopped.aborted) abandon();
    else check();
    function check(): void {
      const node = scene.getNodeOrNull(path);
      if (node) settle(() => resolve(node));
      else if (!scene.files().some(({ state }) => state === 'loading'))
        settle(() => reject(new Error(`expected a node at "${path}" once the loads ended, got none`)));
    }
    function settle(outcome: () => void): void {
      stopObserving();
      stopSubscribing();
      stopped.removeEventListener('abort', abandon);
      outcome();
    }
  });
}
