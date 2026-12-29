import * as THREE from 'three';
import type { NodeFrame } from 'three/webgpu';
import { perObject } from '@textscene/utils/perObject';
import { truncate } from '@textscene/utils/truncate';
import { returnToDrawIn, type DrawScope } from './drawScope.js';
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
  private interrupted?: DrawScope[];
  private readonly alternatives: ScenePass[] = [];
  private target: THREE.WebGLRenderTarget | null = null;
  private width = 0;
  private height = 0;
  private face = 0;
  private level = 0;
  private readonly slots: object[] = [];
  private readonly viewport = new THREE.Vector4();
  private readonly currentViewport = new THREE.Vector4();
  private readonly size = new THREE.Vector2();
  isRendering = false;
  private count = 0;
  /** A block reads the pass that its renderer is binding. */
  active: ScenePass | null = null;

  constructor(private readonly work: SceneWork) {}

  /** @perFrame */
  take(kind: ScenePass['kind'], camera: THREE.Camera, frame: NodeFrame): ScenePass {
    const { scene } = frame;
    // three r187 WebGLNodesHandler.js:189-215,366-367 gives the frame a proxy for this WebGL renderer.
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
      this.target === target &&
      this.width === width &&
      this.height === height &&
      this.face === face &&
      this.level === level &&
      this.viewport.equals(this.currentViewport)
    )
      return pass;
    this.next();
    this.viewport.copy(this.currentViewport);
    this.target = target;
    this.width = width;
    this.height = height;
    this.face = face;
    this.level = level;
    return this.start(kind, camera, scene);
  }

  /** During an edit the same view can draw surfaces with different project settings. @perFrame */
  alternate<T>(settings: T, matches: (pass: ScenePass, settings: T) => boolean): ScenePass {
    const current = this.active!;
    for (let i = 0; i < this.alternatives.length; i++) {
      const pass = this.alternatives[i]!;
      if (matches(pass, settings)) {
        this.alternatives[i] = current;
        this.active = pass;
        return pass;
      }
    }
    this.alternatives.push(current);
    return this.start(current.kind, current.camera, current.scene);
  }

  /** @perFrame */
  private start(kind: ScenePass['kind'], camera: THREE.Camera, scene: THREE.Scene | null): ScenePass {
    const slot = (this.slots[this.count++] ??= {});
    this.active = { slot, kind, camera, scene, work: this.work };
    return this.active;
  }

  /** A nested render can draw the same material more than once. @perFrame */
  interrupt(draw: DrawScope): void {
    const interrupted = (this.interrupted ??= []);
    if (interrupted.includes(draw)) return;
    draw.leaveDraw();
    interrupted.push(draw);
  }

  next(): void {
    this.active = null;
    this.target = null;
    truncate(this.alternatives, 0);
  }

  end(): void {
    this.next();
    this.count = 0;
    const interrupted = this.interrupted;
    if (!interrupted?.length) return;
    // A texture reader can start a new render while it restores the outer draw.
    this.interrupted = undefined;
    try {
      returnToDrawIn(interrupted);
    } finally {
      truncate(interrupted, 0);
      this.interrupted = interrupted;
    }
  }
}

/** The handler owns one node frame per renderer. A render or compile inside a draw uses other slots. */
class ScenePasses {
  readonly work: SceneWork = { packedBlocks: 0 };
  private readonly lists = new StatePerRender(() => new PassList(this.work));

  enter(): void {
    this.lists.enter();
    this.lists.now().isRendering = true;
  }

  leave(): void {
    const list = this.lists.now();
    list.isRendering = false;
    this.lists.leave();
    list.end();
  }

  current(): PassList | null {
    const list = this.lists.now();
    return list.isRendering ? list : null;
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
