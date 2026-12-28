import * as THREE from 'three';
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

interface ActivePass extends ScenePass {
  readonly target: THREE.WebGLRenderTarget | null;
  readonly width: number;
  readonly height: number;
  readonly face: number;
  readonly level: number;
}

export interface InterruptedDraw {
  pause(): void;
  resume(): void;
}

/** Each render claims its slots in draw order, including one per shadow viewport. */
class PassList {
  private readonly interrupted: InterruptedDraw[] = [];
  private readonly slots: object[] = [];
  private readonly viewport = new THREE.Vector4();
  private readonly currentViewport = new THREE.Vector4();
  private readonly size = new THREE.Vector2();
  rendering = false;
  private count = 0;
  /** `take` and `next` set the active pass. A block reads the pass that its renderer is binding. */
  active: ActivePass | null = null;

  constructor(private readonly work: SceneWork) {}

  /** @perFrame */
  take(kind: ScenePass['kind'], camera: THREE.Camera, frame: NodeFrame): ScenePass {
    const { scene } = frame;
    // WebGLNodesHandler.js:189-215,366-367 gives the frame a proxy for this WebGL renderer.
    const renderer = frame.renderer as unknown as THREE.WebGLRenderer | null;
    const target = renderer?.getRenderTarget() ?? null;
    const { width, height } = target ?? renderer?.getDrawingBufferSize(this.size) ?? this.size;
    const face = target ? renderer!.getActiveCubeFace() : 0;
    const level = target ? renderer!.getActiveMipmapLevel() : 0;
    renderer?.getCurrentViewport(this.currentViewport);
    const pass = this.active;
    if (
      pass &&
      pass.kind === kind &&
      pass.camera === camera &&
      pass.scene === scene &&
      pass.target === target &&
      pass.width === width &&
      pass.height === height &&
      pass.face === face &&
      pass.level === level &&
      this.viewport.equals(this.currentViewport)
    )
      return pass;
    this.viewport.copy(this.currentViewport);
    const slot = (this.slots[this.count++] ??= {});
    this.active = { slot, kind, camera, scene, work: this.work, target, width, height, face, level };
    return this.active;
  }

  /** A nested render can draw the same material more than once. @perFrame */
  interrupt(draw: InterruptedDraw): void {
    if (this.interrupted.includes(draw)) return;
    draw.pause();
    this.interrupted.push(draw);
  }

  next(): void {
    this.active = null;
  }

  end(): void {
    this.next();
    this.count = 0;
    while (this.interrupted.length) this.interrupted.pop()!.resume();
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
    list.rendering = false;
    this.lists.leave();
    list.end();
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
