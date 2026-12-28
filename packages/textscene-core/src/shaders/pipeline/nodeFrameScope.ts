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
  }

  /** @perFrame */
  returnToDraw(): void {
    const { nodeFrame, renderStack } = this.handler;
    scenePassesOf(nodeFrame).leave();
    this.outerDraws.leave();
    const outer = this.outerDraws.now();
    const { renderDepth } = outer;
    // three ends no render that throws, and would keep its scene and its lights (`WebGLNodesHandler.js:440`).
    while (renderStack.length > renderDepth) this.handler.renderEnd();
    copyDrawn(outer, nodeFrame);
    // The entry outlives the render, and would keep its scene.
    copyDrawn(NOTHING_DRAWN, outer);
    if (renderDepth === 0) return;
    // A new count of each: a node that updates once a draw or once a frame wrote the values of a draw inside.
    nodeFrame.renderId++;
    nodeFrame.frameId++;
    // three uploads a uniform group once in each, and a draw inside did (`WebGLUniformsGroups.js:39`).
    this.info.render.frame++;
  }
}
