import type * as THREE from 'three';
import type { NodeFrame } from 'three/webgpu';
import { perObject } from '@textscene/utils/perObject';
import { nodesHandlerOf } from './nodeObject.js';
import { StatePerRender } from './statePerRender.js';

export interface SceneWork {
  packedBlocks: number;
}

/** render_forward_clustered.cpp:689-712 */
export interface ScenePass {
  /** The same position in the next render keeps its buffers, even when that pass draws a different view. */
  readonly slot: object;
  readonly work: SceneWork;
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

  constructor(private readonly work: SceneWork) {}

  /** @perFrame */
  take(kind: ScenePass['kind'], camera: THREE.Camera, scene: THREE.Scene | null): ScenePass {
    const pass = this.active;
    if (pass && pass.kind === kind && pass.camera === camera && pass.scene === scene) return pass;
    const slot = (this.slots[this.count++] ??= {});
    return (this.active = { slot, kind, camera, scene, work: this.work });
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
  readonly work: SceneWork = { packedBlocks: 0 };
  private readonly lists = new StatePerRender(() => new PassList(this.work));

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

/** @canonical Track the scene passes of one renderer through nested renders */
export const scenePassesOf = perObject((_frame: NodeFrame) => new ScenePasses());

/**
 * Starts a new pass even where the camera, scene and pass kind stay the same.
 * @canonical Start a separate scene pass on the next draw
 * @perFrame
 */
export function nextScenePass(renderer: THREE.WebGLRenderer): void {
  rendererPasses(renderer)?.current()?.next();
}

/** Total blocks packed for shared draws across all views on this renderer. @perFrame */
export function spatialBlockPacks(renderer: THREE.WebGLRenderer): number {
  return rendererPasses(renderer)?.work.packedBlocks ?? 0;
}

/** @perFrame */
function rendererPasses(renderer: THREE.WebGLRenderer): ScenePasses | undefined {
  const handler = nodesHandlerOf(renderer) as { nodeFrame?: NodeFrame } | undefined;
  if (handler?.nodeFrame) return scenePassesOf(handler.nodeFrame);
}
