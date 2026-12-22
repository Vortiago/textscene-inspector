import * as THREE from 'three';
import { NodeFrame, type Node } from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import { scopeToDraw } from './drawScope';
import { NodeUpdates } from './nodeUpdates';

/** Node updates of a renderer whose render runs `draw`, with what three keeps of the draw in progress. */
function updatesAround(draw: () => void) {
  const handler = { nodeFrame: new NodeFrame(), renderStack: [] as unknown[] };
  const renderer = { render: () => draw(), info: { render: { frame: 0 } } };
  const updates = new NodeUpdates(handler, renderer.info as THREE.WebGLInfo);
  scopeToDraw(renderer as unknown as THREE.WebGLRenderer, updates);
  const render = () =>
    (renderer.render as (...args: unknown[]) => void)(new THREE.Scene(), new THREE.Camera());
  return { ...handler, info: renderer.info, updates, render };
}

const nodeThat = (update: () => void): Node => {
  const node = { getUpdateType: () => 'object', updateReference: () => node, update };
  return node as unknown as Node;
};

const drawOf = () => ({
  object: new THREE.Mesh(),
  material: new THREE.Material(),
  camera: new THREE.Camera(),
  scene: new THREE.Scene(),
});

/** Runs `render` inside a render around `outer`'s draw, and gives what the frame holds after it. */
function drawnAfter(outer: ReturnType<typeof drawOf>, inside: () => void) {
  let depth = 0;
  let after: Partial<NodeFrame> = {};
  const { nodeFrame, render } = updatesAround(() => {
    depth += 1;
    if (depth > 1) return inside();
    Object.assign(nodeFrame, outer);
    try {
      render();
    } catch {
      // An app may catch what its own render throws, and three draws on.
    }
    after = { ...nodeFrame };
  });
  render();
  return { after, nodeFrame };
}

describe('NodeUpdates around a render inside a draw', () => {
  it('gives the draw its object, material, camera and scene back', () => {
    const outer = drawOf();
    expect(drawnAfter(outer, () => {}).after).toMatchObject(outer);
  });

  it('gives them back after a render that throws, and drops its entry (error path)', () => {
    const outer = drawOf();
    const { after } = drawnAfter(outer, () => {
      throw new Error('a render that fails');
    });
    expect(after.scene).toBe(outer.scene);
  });

  it('holds nothing of a scene outside a render, also one that was compiled alone (edge case)', () => {
    const { nodeFrame, render } = updatesAround(() => {});
    Object.assign(nodeFrame, drawOf());
    render();
    expect([nodeFrame.object, nodeFrame.material, nodeFrame.camera, nodeFrame.scene]).toEqual(
      Array(4).fill(null)
    );
  });

  it('cuts the stack of renders that three leaves behind a throw', () => {
    const { renderStack, render } = updatesAround(() => {
      renderStack.push('the render that fails');
      throw new Error('a render that fails');
    });
    expect(render).toThrow('a render that fails');
    expect(renderStack).toEqual([]);
  });
});

describe('NodeUpdates around a render inside a node', () => {
  /** What the draw reads, and how often each target rendered, after the nodes `order` names have updated. */
  function valueAfter(order: readonly ('writer' | 'target')[]) {
    let shared = '';
    const { updates, render } = updatesAround(() => (shared = 'inner'));
    const renders = order.map(() => 0);
    const nodes = order.map((kind, index) =>
      nodeThat(() => {
        if (kind === 'writer') shared = 'outer';
        else {
          renders[index]! += 1;
          render();
        }
      })
    );
    updates.updateNodes(new Set(nodes));
    return { shared, renders };
  }

  it('gives the draw the values that the nodes before it wrote', () => {
    expect(valueAfter(['writer', 'target']).shared).toBe('outer');
  });

  it('renders each target once, and keeps the values around every one of them', () => {
    expect(valueAfter(['writer', 'target', 'target', 'target'])).toEqual({
      shared: 'outer',
      renders: [0, 1, 1, 1],
    });
  });

  it('keeps what the node itself writes after its render', () => {
    let shared = '';
    const { updates, render } = updatesAround(() => (shared = 'inner'));
    const writer = nodeThat(() => (shared = 'outer'));
    const target = nodeThat(() => {
      render();
      shared = 'mirrored';
    });
    updates.updateNodes(new Set([writer, target]));
    expect(shared).toBe('mirrored');
  });

  it('counts a frame, so that three uploads a group that a draw inside uploaded last', () => {
    const { updates, render, info } = updatesAround(() => {});
    updates.updateNodes(new Set([nodeThat(render)]));
    expect(info.render.frame).toBe(1);
  });

  it('gives the draw its own id back, and each other draw a new one', () => {
    const ids: number[] = [];
    const { updates, render, nodeFrame } = updatesAround(() => {
      updates.updateNodes(new Set([note]));
      updates.updateNodes(new Set([note]));
    });
    const note = nodeThat(() => ids.push(nodeFrame.renderId));
    updates.updateNodes(new Set([nodeThat(render), note]));
    updates.updateNodes(new Set([note]));
    expect(ids).toEqual([2, 3, 1, 4]);
  });

  it('updates each node once in a draw with no render inside (edge case)', () => {
    const { updates } = updatesAround(() => {});
    const update = vi.fn();
    updates.updateNodes(new Set([nodeThat(update), nodeThat(() => {})]));
    expect(update).toHaveBeenCalledOnce();
  });

  it('leaves no node of a draw that failed to the next render (error path)', () => {
    const { updates, render } = updatesAround(() => {});
    const update = vi.fn();
    const failing = nodeThat(() => {
      throw new Error('a node that fails');
    });
    expect(() => updates.updateNodes(new Set([nodeThat(update), failing]))).toThrow('a node that fails');
    render();
    expect(update).toHaveBeenCalledOnce();
  });
});
