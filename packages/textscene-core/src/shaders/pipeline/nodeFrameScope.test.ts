import * as THREE from 'three';
import { NodeFrame, type Node } from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import { scopeToDraw } from './drawScope';
import { scenePassesOf } from './scenePass.js';
import { PassView } from '../../testing/spatialPass.testkit.js';
import { nestedRenderDepth, NodeFrameScope, releaseAfterNestedRender } from './nodeFrameScope';

/** The node frame of a renderer whose render runs `draw`, with what three keeps of the renders under way. */
function frameAround(draw: () => void) {
  const renderStack: unknown[] = [];
  const handler = { nodeFrame: new NodeFrame(), renderStack, renderEnd: vi.fn(() => void renderStack.pop()) };
  // three leaves the entry of a render that throws.
  const threeRender = () => {
    renderStack.push('a render');
    draw();
    renderStack.pop();
  };
  const info = { render: { frame: 0 } };
  const renderer = { render: threeRender, info } as unknown as THREE.WebGLRenderer;
  scopeToDraw(renderer, new NodeFrameScope(handler, info));
  return { ...handler, info, render: () => renderer.render(new THREE.Scene(), new THREE.Camera()) };
}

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
  const { nodeFrame, render } = frameAround(() => {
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

describe('NodeFrameScope', () => {
  it('uses the same level for preparation and the outer render', () => {
    const view = new PassView();
    expect(nestedRenderDepth()).toBe(0);
    view.render(() => expect(nestedRenderDepth()).toBe(0));
    expect(nestedRenderDepth()).toBe(0);
  });

  it('counts calls on the same renderer and on another renderer', () => {
    const outer = new PassView();
    const inner = new PassView();
    outer.render(() => {
      outer.render(() => {
        expect(nestedRenderDepth()).toBe(1);
        inner.render(() => expect(nestedRenderDepth()).toBe(2));
        expect(nestedRenderDepth()).toBe(1);
      });
      expect(nestedRenderDepth()).toBe(0);
    });
  });

  it('restores the level of the outer render after an exception', () => {
    const view = new PassView();
    const failure = new Error('The host stopped the render');
    view.render(() => {
      expect(() =>
        view.render(() => {
          throw failure;
        })
      ).toThrow(failure);
      expect(nestedRenderDepth()).toBe(0);
    });
  });

  it('keeps the sources of an outer view for later draws', () => {
    const view = new PassView();
    const retained = new Set(['lights']);
    view.render(() => releaseAfterNestedRender({ releaseSources: () => retained.clear() }));
    expect(retained.has('lights')).toBe(true);
  });

  it('releases each source once when the inner view ends', () => {
    const view = new PassView();
    const inner = new PassView();
    const released: number[] = [];
    const rows = { releaseSources: () => released.push(nestedRenderDepth()) };
    view.render(() => {
      inner.render(() => {
        releaseAfterNestedRender(rows);
        releaseAfterNestedRender(rows);
        inner.render(() => {});
        expect(released).toEqual([]);
      });
      expect(released).toEqual([0]);
      inner.render(() => {});
      expect(released).toHaveLength(1);
    });
  });

  it('also releases the sources when a nested render fails', () => {
    const view = new PassView();
    const held = new Set(['decals']);
    const failure = new Error('The inner view stopped');
    view.render(() => {
      expect(() =>
        view.render(() => {
          releaseAfterNestedRender({ releaseSources: () => held.clear() });
          throw failure;
        })
      ).toThrow(failure);
      expect(held.size).toBe(0);
    });
  });

  it('restores the outer view and releases inner rows even if three fails to end the inner render', () => {
    const view = new PassView();
    const scene = new THREE.Scene();
    const inner = new NodeFrameScope(view.handler, { render: { frame: 0 } });
    const held = new Set(['lights']);
    view.render(() => {
      const camera = view.frame.camera;
      const pass = scenePassesOf(view.frame).current();
      inner.leaveDraw();
      view.handler.renderStart(scene, new THREE.Camera());
      releaseAfterNestedRender({ releaseSources: () => held.clear() });
      // three r187 Lighting.js:139-143 restores the lights after the handler pops its stack.
      Object.freeze(view.handler.renderer.lighting.getNode(scene));
      expect(() => inner.returnToDraw()).toThrow(TypeError);
      expect(scenePassesOf(view.frame).current()).toBe(pass);
      expect(view.frame.camera).toBe(camera);
      expect(view.frame.scene).toBe(view.world);
      expect(held.size).toBe(0);
    });
    expect(scenePassesOf(view.frame).current()).toBeNull();
  });

  it('gives the draw its object, material, camera and scene back', () => {
    const outer = drawOf();
    expect(drawnAfter(outer, () => {}).after).toMatchObject(outer);
  });

  it('gives a draw of a compile its object, material, camera and scene back', () => {
    const outer = drawOf();
    const { nodeFrame, renderStack, render } = frameAround(() => {});
    renderStack.push('the compile');
    Object.assign(nodeFrame, outer);
    render();
    expect(nodeFrame).toMatchObject(outer);
  });

  it('gives them back after a render that throws (error path)', () => {
    const outer = drawOf();
    const { after } = drawnAfter(outer, () => {
      throw new Error('a render that fails');
    });
    expect(after.scene).toBe(outer.scene);
  });

  it('holds nothing of a scene outside a render, also one that was compiled alone (edge case)', () => {
    const { nodeFrame, render } = frameAround(() => {});
    Object.assign(nodeFrame, drawOf());
    render();
    expect([nodeFrame.object, nodeFrame.material, nodeFrame.camera, nodeFrame.scene]).toEqual(
      Array(4).fill(null)
    );
  });

  it('counts a draw of its own after those inside it, which a block or a hook of each draw reads', () => {
    let innerId = 0;
    const { nodeFrame, renderStack, render } = frameAround(() => {
      innerId = nodeFrame.renderId += 1;
    });
    renderStack.push('the render around it');
    const outerId = nodeFrame.renderId;
    render();
    expect([outerId, innerId]).not.toContain(nodeFrame.renderId);
  });

  it('counts a frame of uploads after those inside it, as three uploads a group once in each', () => {
    let innerFrame = 0;
    const { info, renderStack, render } = frameAround(() => {
      innerFrame = info.render.frame += 1;
    });
    renderStack.push('the render around it');
    render();
    expect(info.render.frame).toBeGreaterThan(innerFrame);
  });

  it('holds nothing after a later render outside every other one, as before it (edge case)', () => {
    const { nodeFrame, renderStack, render } = frameAround(() => {});
    renderStack.push('the compile');
    Object.assign(nodeFrame, drawOf());
    render();
    renderStack.pop();
    render();
    expect(nodeFrame).toMatchObject({ object: null, material: null, camera: null, scene: null });
  });

  it('counts no frame of nodes or of uploads after a render outside every other one (edge case)', () => {
    const { info, nodeFrame, render } = frameAround(() => {});
    const { renderId, frameId } = nodeFrame;
    render();
    expect([info.render.frame, nodeFrame.renderId, nodeFrame.frameId]).toEqual([0, renderId, frameId]);
  });

  it('updates a node of each frame again for the draws after it, as the draws inside updated it too', () => {
    let shared = '';
    const update = () => (shared = nodeFrame.scene!.name);
    const perFrame = { getUpdateType: () => 'frame', updateReference: () => perFrame, update };
    const drawIn = (name: string) => {
      nodeFrame.scene = Object.assign(new THREE.Scene(), { name });
      nodeFrame.updateNode(perFrame as unknown as Node);
    };
    const { renderStack, nodeFrame, render } = frameAround(() => {
      // three counts two frames at the start of a render (r187 `WebGLNodesHandler.js:407-410`).
      nodeFrame.frameId += 2;
      drawIn('inner');
    });
    renderStack.push('the render around it');
    drawIn('outer');
    render();
    drawIn('outer');
    expect(shared).toBe('outer');
  });

  it('ends a render that throws, and not the one around it', () => {
    const { renderStack, renderEnd, render } = frameAround(() => {
      throw new Error('a render that fails');
    });
    renderStack.push('the render around it');
    expect(render).toThrow('a render that fails');
    expect(renderEnd).toHaveBeenCalledOnce();
    expect(renderStack).toEqual(['the render around it']);
  });

  it('ends no render that three ended itself (edge case)', () => {
    const { renderEnd, render } = frameAround(() => {});
    render();
    expect(renderEnd).not.toHaveBeenCalled();
  });
});
