import type * as THREE from 'three';
import type { Node, NodeFrame } from 'three/webgpu';
import { perObject } from '@textscene/utils/perObject';
import type { DrawScope } from './drawScope.js';
import { StatePerRender } from './statePerRender.js';

/** The parts of three's nodes handler that hold the draw in progress (r187 `WebGLNodesHandler.js`). */
interface HandlerDraw {
  readonly nodeFrame: NodeFrame;
  readonly renderStack: readonly unknown[];
  renderEnd(): void;
}

type DrawnFrame = Pick<NodeFrame, 'object' | 'material' | 'camera' | 'scene'>;

/** The update of one draw's nodes. */
interface DrawUpdate {
  nodes: readonly Node[];
  index: number;
  /** The nodes that rendered in their update. They do not update again: each would render once more. */
  readonly renders: Set<Node>;
}

/** three gives a node material the groups of its last program. */
type GroupedMaterial = THREE.Material & { uniformsGroups?: THREE.UniformsGroup[] };

/** The program of a material's last draw, with the uniforms that three uploads next. */
interface MaterialProgram {
  readonly material: GroupedMaterial;
  readonly properties: object;
  readonly uniformsGroups: THREE.UniformsGroup[] | undefined;
}

interface OuterDraw {
  readonly drawn: DrawnFrame;
  readonly renderDepth: number;
  readonly program: MaterialProgram | null;
}

const NO_NODES: readonly Node[] = [];

/** What the frame holds outside a render. `compile` sets it too, and would keep its scene. */
const NOTHING_DRAWN: DrawnFrame = { object: null, material: null, camera: null, scene: null };

/** The update nodes of a program, which a build fixes. */
const nodesInOrder = perObject((nodes: ReadonlySet<Node>) => [...nodes]);

/** @notPerFrame a depth of renders builds its update once */
const noUpdate = (): DrawUpdate => ({ nodes: NO_NODES, index: 0, renders: new Set() });

/** Updates the nodes of each draw, and gives a draw its values back after a render inside it. */
export class NodeUpdates implements DrawScope {
  private readonly outer: OuterDraw[] = [];
  private readonly updates = new StatePerRender(noUpdate);
  /** The last id given. No two draws share one, so a block knows the draw it was last bound for. */
  private draws = 0;

  constructor(
    private readonly handler: HandlerDraw,
    private readonly renderer: Pick<THREE.WebGLRenderer, 'info' | 'properties'>
  ) {}

  /** @perFrame */
  updateNodes(nodes: ReadonlySet<Node>): void {
    const { nodeFrame } = this.handler;
    // A node can draw with a new program, and three updates the nodes of that one at once.
    const isInsideUpdate = this.updates.now().nodes.length > 0;
    if (isInsideUpdate) this.updates.enter();
    const update = this.updates.now();
    nodeFrame.renderId = ++this.draws;
    update.nodes = nodesInOrder(nodes);
    try {
      for (update.index = 0; update.index < update.nodes.length; update.index++)
        nodeFrame.updateNode(update.nodes[update.index]!);
    } finally {
      update.nodes = NO_NODES;
      update.renders.clear();
      if (isInsideUpdate) this.updates.leave();
    }
  }

  leaveDraw(): void {
    const { nodeFrame, renderStack } = this.handler;
    const { object, material, camera, scene } = nodeFrame;
    const drawn = renderStack.length > 0 ? { object, material, camera, scene } : NOTHING_DRAWN;
    const program = drawn.material && this.programOf(drawn.material);
    this.outer.push({ drawn, renderDepth: renderStack.length, program });
    this.updates.enter();
  }

  private programOf(material: GroupedMaterial): MaterialProgram | null {
    const { properties } = this.renderer;
    if (!properties.has(material)) return null;
    const held = properties.get(material) as object;
    return { material, properties: { ...held }, uniformsGroups: material.uniformsGroups };
  }

  /** A draw inside can take another program, and three uploads by the last one (`WebGLRenderer.js:2583`). */
  private restoreProgram({ material, properties, uniformsGroups }: MaterialProgram): void {
    if (!this.renderer.properties.has(material)) return;
    Object.assign(this.renderer.properties.get(material) as object, properties);
    material.uniformsGroups = uniformsGroups;
  }

  returnToDraw(): void {
    const { nodeFrame, renderStack } = this.handler;
    const { drawn, renderDepth, program } = this.outer.pop()!;
    // three ends no render that throws, and would keep its scene and its lights (`WebGLNodesHandler.js:440`).
    while (renderStack.length > renderDepth) this.handler.renderEnd();
    Object.assign(nodeFrame, drawn);
    if (program) this.restoreProgram(program);
    // The draws inside wrote the values of each frame, so the next draw writes its own again.
    nodeFrame.frameId++;
    // Not its old id: the rows of the next draw upload only when its id is one more than this one's.
    nodeFrame.renderId = ++this.draws;
    this.updates.leave();
  }

  /** The draws inside write to the same nodes, and three uploads their groups once a count of `frame`. */
  resumeDraw(): void {
    const update = this.updates.now();
    const { nodes, index: rendered, renders } = update;
    if (nodes.length === 0) return;
    this.renderer.info.render.frame++;
    renders.add(nodes[rendered]!);
    // `update.index` moves too: one of these nodes can render for the first time now.
    for (update.index = 0; update.index < rendered; update.index++) {
      const node = nodes[update.index]!;
      if (!renders.has(node)) this.handler.nodeFrame.updateNode(node);
    }
  }
}
