import type { NodeHandle } from './nodeHandle.js';
import type { Scene } from './openScene.js';

/**
 * @canonical the node at a path another thread found, once this scene's own load seats it there
 * Rejects only with `stopped`'s reason: the other thread proves the files hold the node.
 */
export function whenNodeLoads(scene: Scene, path: string, stopped: AbortSignal): Promise<NodeHandle> {
  return new Promise((resolve, reject) => {
    const unobserve = scene.observe(null, find);
    const abandon = () => {
      unobserve();
      reject(stopped.reason);
    };
    stopped.addEventListener('abort', abandon, { once: true });
    if (stopped.aborted) abandon();
    else find();
    function find(): void {
      const node = scene.getNodeOrNull(path);
      if (!node) return;
      unobserve();
      stopped.removeEventListener('abort', abandon);
      resolve(node);
    }
  });
}
