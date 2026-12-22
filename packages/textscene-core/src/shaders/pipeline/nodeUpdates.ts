import type * as THREE from 'three';
import type { Node, NodeFrame } from 'three/webgpu';
import { perObject } from '@textscene/utils/perObject';
import type { DrawScope } from './drawScope.js';

/** The parts of three's nodes handler that hold the draw in progress (r187 `WebGLNodesHandler.js`). */
interface HandlerDraw {
  readonly nodeFrame: NodeFrame;
  readonly renderStack: unknown[];
}

type DrawnFrame = Pick<NodeFrame, 'object' | 'material' | 'camera' | 'scene'>;

/** The update of one draw's nodes. */
interface DrawUpdate {
  nodes: readonly Node[];
  index: number;
  /** The nodes that rendered in their update. They do not update again: each would render once more. */
  readonly renders: Set<Node>;
}

interface OuterDraw {
  readonly drawn: DrawnFrame;
  readonly renderId: number;
  readonly renderDepth: number;
  readonly update: DrawUpdate;
}

const NO_NODES: readonly Node[] = [];

/** What the frame holds outside a render. `compile` sets it too, and would keep its scene. */
const NOTHING_DRAWN: DrawnFrame = { object: null, material: null, camera: null, scene: null };

/** The update nodes of a program, which a build fixes. */
const nodesInOrder = perObject((nodes: ReadonlySet<Node>) => [...nodes]);

const noUpdate = (): DrawUpdate => ({ nodes: NO_NODES, index: 0, renders: new Set() });

/** Updates the nodes of each draw, and gives a draw its values back after a render inside it. */
export class NodeUpdates implements DrawScope {
  private readonly outer: OuterDraw[] = [];
  private update = noUpdate();
  /** An id of its own for each draw, so a block tells the draw it was last bound for from every other. */
  private draws = 0;

  constructor(
    private readonly handler: HandlerDraw,
    private readonly info: THREE.WebGLInfo
  ) {}

  /** @perFrame */
  updateNodes(nodes: ReadonlySet<Node>): void {
    const { nodeFrame } = this.handler;
    const { update } = this;
    nodeFrame.renderId = ++this.draws;
    update.nodes = nodesInOrder(nodes);
    update.renders.clear();
    try {
      for (update.index = 0; update.index < update.nodes.length; update.index++)
        nodeFrame.updateNode(update.nodes[update.index]!);
    } finally {
      update.nodes = NO_NODES;
    }
  }

  leaveDraw(): void {
    const { nodeFrame, renderStack } = this.handler;
    const { object, material, camera, scene, renderId } = nodeFrame;
    const drawn = this.outer.length > 0 ? { object, material, camera, scene } : NOTHING_DRAWN;
    this.outer.push({ drawn, renderId, renderDepth: renderStack.length, update: this.update });
    this.update = noUpdate();
  }

  returnToDraw(): void {
    const { nodeFrame, renderStack } = this.handler;
    const { drawn, renderId, renderDepth, update } = this.outer.pop()!;
    Object.assign(nodeFrame, drawn);
    nodeFrame.renderId = renderId;
    // three leaves the entry of a render that throws, and with it the scene (`WebGLNodesHandler.js:440`).
    renderStack.length = renderDepth;
    this.update = update;
  }

  /** The draws inside write to the same nodes, and three uploads their groups once a count of `frame`. */
  resumeDraw(): void {
    const { nodes, index, renders } = this.update;
    if (nodes.length === 0) return;
    this.info.render.frame++;
    for (let before = 0; before < index; before++)
      if (!renders.has(nodes[before]!)) this.handler.nodeFrame.updateNode(nodes[before]!);
    renders.add(nodes[index]!);
  }
}
