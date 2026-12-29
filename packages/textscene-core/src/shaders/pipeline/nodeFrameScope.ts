import type { WebGLInfo } from 'three';
import type { NodeFrame } from 'three/webgpu';
import type { DrawScope } from './drawScope.js';
import { scenePassesOf } from './scenePass.js';
import { StatePerRender } from './statePerRender.js';

/** The parts of three's nodes handler that hold the draw in progress (r187 `WebGLNodesHandler.js`). */
export interface HandlerDraw {
  readonly nodeFrame: NodeFrame;
  readonly renderStack: readonly unknown[];
  renderEnd(): void;
}

type DrawnFrame = Pick<NodeFrame, 'object' | 'material' | 'camera' | 'scene'>;

interface OuterDraw extends DrawnFrame {
  renderDepth: number;
}

/** What the frame holds outside a render. `compile` sets it too, and would keep its scene. */
const NOTHING_DRAWN: Readonly<DrawnFrame> = { object: null, material: null, camera: null, scene: null };

/** @perFrame */
function copyDrawn(from: Readonly<DrawnFrame>, to: DrawnFrame): void {
  to.object = from.object;
  to.material = from.material;
  to.camera = from.camera;
  to.scene = from.scene;
}

// Two renderers have separate node frames but can bind the same material and frame rows.
let renders = 0;

interface RenderSource {
  releaseSources(): void;
}

const sources = new StatePerRender(() => new Set<RenderSource>());

/**
 * @canonical Release a source when its nested render ends
 * @perFrame
 */
export function releaseAfterNestedRender(source: RenderSource): void {
  if (renders > 1) sources.now().add(source);
}

/** @perFrame */
function release(held: RenderSource): void {
  held.releaseSources();
}

/**
 * A render and its preparation, such as fog, share the first set of rows.
 * @canonical Count the outer renders across all node frames
 * @perFrame
 */
export function nestedRenderDepth(): number {
  return Math.max(0, renders - 1);
}

/** Gives a draw its node frame back after a render inside one of its hooks. */
export class NodeFrameScope implements DrawScope {
  private readonly outerDraws = new StatePerRender((): OuterDraw => ({ ...NOTHING_DRAWN, renderDepth: 0 }));

  constructor(
    private readonly handler: HandlerDraw,
    private readonly info: { readonly render: Pick<WebGLInfo['render'], 'frame'> }
  ) {}

  /** @perFrame */
  leaveDraw(): void {
    const { nodeFrame, renderStack } = this.handler;
    const outer = this.outerDraws.now();
    copyDrawn(renderStack.length > 0 ? nodeFrame : NOTHING_DRAWN, outer);
    outer.renderDepth = renderStack.length;
    this.outerDraws.enter();
    scenePassesOf(nodeFrame).enter();
    if (++renders > 1) sources.enter();
  }

  /** @perFrame */
  returnToDraw(): void {
    const { nodeFrame, renderStack } = this.handler;
    this.outerDraws.leave();
    const held = --renders > 0 ? sources.leave() : undefined;
    const outer = this.outerDraws.now();
    try {
      // three r187 WebGLNodesHandler.js:434-449 leaves a failed render on the stack.
      while (renderStack.length > outer.renderDepth) this.handler.renderEnd();
    } finally {
      try {
        this.restoreFrame(outer, nodeFrame);
        held?.forEach(release);
      } finally {
        held?.clear();
        scenePassesOf(nodeFrame).leave();
      }
    }
  }

  /** @perFrame */
  private restoreFrame(outer: OuterDraw, nodeFrame: NodeFrame): void {
    copyDrawn(outer, nodeFrame);
    // The entry outlives the render, and would keep its scene.
    copyDrawn(NOTHING_DRAWN, outer);
    if (outer.renderDepth > 0) {
      // A node that updates once per draw or frame needs a new count after the inner draw.
      nodeFrame.renderId++;
      nodeFrame.frameId++;
      // WebGLUniformsGroups.js:39
      this.info.render.frame++;
    }
  }
}
