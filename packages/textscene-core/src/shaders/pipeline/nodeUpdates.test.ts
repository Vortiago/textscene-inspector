import * as THREE from 'three';
import { NodeFrame, type Node } from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import { collectGarbage } from '../../utils/collectGarbage.testkit';
import { scopeToDraw } from './drawScope';
import { NodeUpdates } from './nodeUpdates';
import { RowStore } from '../template/rowStore.js';

/** Node updates of a renderer whose render runs `draw`, with what three keeps of the draw in progress. */
function updatesAround(draw: () => void) {
  const renderStack: unknown[] = [];
  const handler = { nodeFrame: new NodeFrame(), renderStack, renderEnd: vi.fn(() => void renderStack.pop()) };
  const renderer = {
    // three leaves the entry of a render that throws.
    render: () => {
      handler.renderStack.push('a render');
      draw();
      handler.renderStack.pop();
    },
    info: { render: { frame: 0 } },
    properties: propertiesPerMaterial(),
  };
  const updates = new NodeUpdates(handler, renderer as unknown as THREE.WebGLRenderer);
  scopeToDraw(renderer as unknown as THREE.WebGLRenderer, updates);
  const render = () =>
    (renderer.render as (...args: unknown[]) => void)(new THREE.Scene(), new THREE.Camera());
  return { ...handler, info: renderer.info, properties: renderer.properties, updates, render };
}

/** What three keeps of each material, by the material (r187 `WebGLProperties.js`). */
function propertiesPerMaterial() {
  const held = new Map<object, Record<string, unknown>>();
  return {
    has: (material: object) => held.has(material),
    get: (material: object) => held.get(material)!,
    set: (material: object, properties: Record<string, unknown>) => void held.set(material, properties),
  };
}

const nodeThat = (update: () => void, updateType = 'object'): Node => {
  const node = { getUpdateType: () => updateType, updateReference: () => node, update };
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

  it('gives a draw of a compile its object, material, camera and scene back', () => {
    const outer = drawOf();
    const { nodeFrame, renderStack, render } = updatesAround(() => {});
    renderStack.push('the compile');
    Object.assign(nodeFrame, outer);
    render();
    expect(nodeFrame).toMatchObject(outer);
  });

  it('gives its material the program and the uniforms back that a draw inside replaced', () => {
    const material = new THREE.ShaderMaterial();
    const lit = { currentProgram: 'lit', uniforms: 'of lit', uniformsList: 'list of lit' };
    const litGroups = [new THREE.UniformsGroup()];
    const { nodeFrame, renderStack, properties, render } = updatesAround(() => {
      Object.assign(properties.get(material), { currentProgram: 'unlit', uniforms: '', uniformsList: '' });
      material.uniformsGroups = [];
    });
    renderStack.push('the render around it');
    properties.set(material, { ...lit });
    material.uniformsGroups = litGroups;
    Object.assign(nodeFrame, { material });
    render();
    expect(properties.get(material)).toEqual(lit);
    expect(material.uniformsGroups).toBe(litGroups);
  });

  it('gives them back after a render that throws (error path)', () => {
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

  it('updates a node of each frame again for the draws after it, as the draws inside updated it too', () => {
    let shared = '';
    const perFrame = nodeThat(() => (shared = nodeFrame.scene!.name), 'frame');
    const { updates, renderStack, nodeFrame, render } = updatesAround(() => {
      // three counts two frames at the start of a render (r187 `WebGLNodesHandler.js:407-410`).
      nodeFrame.frameId += 2;
      nodeFrame.scene = Object.assign(new THREE.Scene(), { name: 'inner' });
      updates.updateNodes(new Set([perFrame]));
    });
    renderStack.push('the render around it');
    nodeFrame.scene = Object.assign(new THREE.Scene(), { name: 'outer' });
    updates.updateNodes(new Set([perFrame]));
    render();
    updates.updateNodes(new Set([perFrame]));
    expect(shared).toBe('outer');
  });

  it('ends a render that throws, and not the one around it', () => {
    const { renderStack, renderEnd, render } = updatesAround(() => {
      throw new Error('a render that fails');
    });
    renderStack.push('the render around it');
    expect(render).toThrow('a render that fails');
    expect(renderEnd).toHaveBeenCalledOnce();
    expect(renderStack).toEqual(['the render around it']);
  });

  it('ends no render that three ended itself (edge case)', () => {
    const { renderEnd, render } = updatesAround(() => {});
    render();
    expect(renderEnd).not.toHaveBeenCalled();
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

  it('keeps what a node writes of a render before it, as the target of a later node draws with it too', () => {
    let matrix = '';
    let mirrorMatrix = '';
    const { updates, render } = updatesAround(() => (matrix = 'inner'));
    const mirror = nodeThat(() => {
      render();
      mirrorMatrix = 'first mirror';
    });
    const matrixNode = nodeThat(() => (matrix = mirrorMatrix));
    updates.updateNodes(new Set([mirror, matrixNode, nodeThat(render)]));
    expect(matrix).toBe('first mirror');
  });

  it('counts a frame, so that three uploads a group that a draw inside uploaded last', () => {
    const { updates, render, info } = updatesAround(() => {});
    updates.updateNodes(new Set([nodeThat(render)]));
    expect(info.render.frame).toBe(1);
  });

  it('updates a node that renders only at its second update twice, and keeps the values before it', () => {
    let shared = '';
    let updatesOfLate = 0;
    const { updates, render } = updatesAround(() => (shared = 'inner'));
    const writer = nodeThat(() => (shared = 'outer'));
    const late = nodeThat(() => {
      updatesOfLate += 1;
      if (updatesOfLate > 1) render();
    });
    updates.updateNodes(new Set([writer, late, nodeThat(render)]));
    expect({ shared, updatesOfLate }).toEqual({ shared: 'outer', updatesOfLate: 2 });
  });

  it('gives the draw an id after those of the draws inside it, which the next draw follows', () => {
    const ids: number[] = [];
    const { updates, render, nodeFrame } = updatesAround(() => {
      updates.updateNodes(new Set([note]));
      updates.updateNodes(new Set([note]));
    });
    const note = nodeThat(() => ids.push(nodeFrame.renderId));
    updates.updateNodes(new Set([nodeThat(render), note]));
    updates.updateNodes(new Set([note]));
    expect(ids).toEqual([2, 3, 4, 5]);
  });

  it('uploads the rows of a draw after one with a render inside it, as three uploads none between them', () => {
    const { updates, render, nodeFrame } = updatesAround(() => updates.updateNodes(new Set()));
    const texSubImage2D = vi.fn();
    nodeFrame.renderer = {
      getContext: () => ({ getParameter: () => null, bindTexture: () => {}, texSubImage2D }),
      properties: { get: () => ({ __webglTexture: {}, __version: 0 }) },
      state: { pixelStorei: () => {} },
    } as never;
    const store = new RowStore();
    const region = store.region();
    const rows = [1, 2];
    store.writeEachDraw(region, () => Uint32Array.of(rows[0]!));
    const fetch = store.fetch(region, 0 as never, 0 as never);

    updates.updateNodes(new Set([fetch, nodeThat(render)]));
    rows.shift();
    updates.updateNodes(new Set([fetch]));

    expect(texSubImage2D).toHaveBeenCalledOnce();
  });

  it('goes on with the nodes of a draw after one that updates the nodes of another program', () => {
    const { updates } = updatesAround(() => {});
    const updated: string[] = [];
    const inner = nodeThat(() => updated.push('inner'));
    const builder = nodeThat(() => updates.updateNodes(new Set([inner])));
    const [before, after] = ['before', 'after'].map((name) => nodeThat(() => updated.push(name)));
    updates.updateNodes(new Set([before!, builder, after!]));
    expect(updated).toEqual(['before', 'inner', 'after']);
  });

  it('updates each node once in a draw with no render inside (edge case)', () => {
    const { updates } = updatesAround(() => {});
    const update = vi.fn();
    updates.updateNodes(new Set([nodeThat(update), nodeThat(() => {})]));
    expect(update).toHaveBeenCalledOnce();
  });

  it('holds no node that rendered once its draw has updated', async () => {
    const { updates, render } = updatesAround(() => {});
    const updated = () => {
      const node = nodeThat(render);
      updates.updateNodes(new Set([node]));
      return new WeakRef(node);
    };
    const node = updated();
    await collectGarbage([node]);
    expect(node.deref()).toBeUndefined();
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
