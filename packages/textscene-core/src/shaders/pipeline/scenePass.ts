import type * as THREE from 'three';
import type { NodeFrame } from 'three/webgpu';
import { perObject } from '@textscene/utils/perObject';
import { nodesHandlerOf } from './nodeObject.js';
import { StatePerRender } from './statePerRender.js';

/** render_forward_clustered.cpp:689-712 */
export interface ScenePass {
  /** The same position in the next render keeps its buffers, even when that pass draws a different view. */
  readonly slot: object;
  readonly kind: 'shadow' | 'depth' | 'opaque' | 'alpha' | 'specular';
  readonly camera: THREE.Camera;
  readonly scene: THREE.Scene | null;
}

/** Each render claims its slots in draw order, including one per shadow viewport. */
class PassList {
  private readonly slots: object[] = [];
  rendering = false;
  private count = 0;
  /** `take` and `next` set the active pass. A block reads the pass that its renderer is binding. */
  active: ScenePass | null = null;

  /** @perFrame */
  take(kind: ScenePass['kind'], camera: THREE.Camera, scene: THREE.Scene | null): ScenePass {
    const pass = this.active;
    if (pass && pass.kind === kind && pass.camera === camera && pass.scene === scene) return pass;
    const slot = (this.slots[this.count++] ??= {});
    return (this.active = { slot, kind, camera, scene });
  }

  next(): void {
    this.active = null;
  }

  end(): void {
    this.next();
    this.count = 0;
  }
}

/** The handler owns one node frame per renderer. A render or compile inside a draw uses other slots. */
class ScenePasses {
  private readonly lists = new StatePerRender(() => new PassList());
  enter(): void {
    this.lists.enter();
    this.lists.now().rendering = true;
  }

  leave(): void {
    const list = this.lists.now();
    list.end();
    list.rendering = false;
    this.lists.leave();
  }

  current(): PassList | null {
    const list = this.lists.now();
    return list.rendering ? list : null;
  }
}

export const scenePassesOf = perObject((_frame: NodeFrame) => new ScenePasses());

/**
 * Starts a new pass even where the camera, scene and pass kind stay the same.
 * @perFrame
 */
export function nextScenePass(renderer: THREE.WebGLRenderer): void {
  const handler = nodesHandlerOf(renderer) as { nodeFrame?: NodeFrame } | undefined;
  if (handler?.nodeFrame) scenePassesOf(handler.nodeFrame).current()?.next();
}
