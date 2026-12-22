import type { WebGLInfo } from 'three';
import type { NodeFrame } from 'three/webgpu';
import type { DrawScope } from './drawScope.js';

/** The parts of three's nodes handler that hold the draw in progress (r187 `WebGLNodesHandler.js`). */
export interface HandlerDraw {
  readonly nodeFrame: NodeFrame;
  readonly renderStack: readonly unknown[];
  renderEnd(): void;
}

type DrawnFrame = Pick<NodeFrame, 'object' | 'material' | 'camera' | 'scene'>;

interface OuterDraw {
  readonly drawn: DrawnFrame;
  readonly renderDepth: number;
}

/** What the frame holds outside a render. `compile` sets it too, and would keep its scene. */
const NOTHING_DRAWN: DrawnFrame = { object: null, material: null, camera: null, scene: null };

/** Gives a draw its node frame back after a render inside one of its hooks. */
export class NodeFrameScope implements DrawScope {
  private readonly outer: OuterDraw[] = [];

  constructor(
    private readonly handler: HandlerDraw,
    private readonly info: { readonly render: Pick<WebGLInfo['render'], 'frame'> }
  ) {}

  leaveDraw(): void {
    const { nodeFrame, renderStack } = this.handler;
    const { object, material, camera, scene } = nodeFrame;
    const drawn = renderStack.length > 0 ? { object, material, camera, scene } : NOTHING_DRAWN;
    this.outer.push({ drawn, renderDepth: renderStack.length });
  }

  returnToDraw(): void {
    const { nodeFrame, renderStack } = this.handler;
    const { drawn, renderDepth } = this.outer.pop()!;
    // three ends no render that throws, and would keep its scene and its lights (`WebGLNodesHandler.js:440`).
    while (renderStack.length > renderDepth) this.handler.renderEnd();
    Object.assign(nodeFrame, drawn);
    if (renderDepth === 0) return;
    // A new count of each: a node that updates once a draw or once a frame wrote the values of a draw inside.
    nodeFrame.renderId++;
    nodeFrame.frameId++;
    // three uploads a uniform group once in each, and a draw inside did (`WebGLUniformsGroups.js:39`).
    this.info.render.frame++;
  }
}
