import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { testRenderer } from '../../testing/recordingWebGL.js';
import { returnToDrawIn, scopeToDraw, wrapSceneRender, type DrawScope } from './drawScope';

/** A renderer whose `render` runs `during`, with two scopes that note each call. */
function scopedRenderer(during: () => void = () => {}) {
  const calls: string[] = [];
  const renderer = { render: () => during() } as unknown as THREE.WebGLRenderer;
  for (const name of ['range', 'mode'])
    scopeToDraw(renderer, {
      leaveDraw: () => void calls.push(`leave ${name}`),
      returnToDraw: () => void calls.push(`return ${name}`),
    });
  return { calls, renderer, render: () => renderer.render(new THREE.Scene(), new THREE.Camera()) };
}

const ONE_RENDER = ['leave range', 'leave mode', 'return mode', 'return range'];

describe('wrapSceneRender', () => {
  function record(calls: string[], name: string): Parameters<typeof wrapSceneRender>[1] {
    return (draw) => (scene, camera) => {
      calls.push(name);
      draw(scene, camera);
    };
  }

  it('keeps the first permanent scope installed after the wrapper', async () => {
    const { renderer } = await testRenderer();
    const calls: string[] = [];
    const stop = wrapSceneRender(renderer, record(calls, 'wrapper'));
    scopeToDraw(renderer, {
      leaveDraw: () => void calls.push('leave'),
      returnToDraw: () => void calls.push('return'),
    });
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    scene.onBeforeRender = () => void calls.push('draw');
    renderer.render(scene, camera);
    stop();
    renderer.render(scene, camera);
    expect(calls).toEqual(['wrapper', 'leave', 'draw', 'return', 'leave', 'draw', 'return']);
  });

  it('restores draw state after a wrapped render throws and runs the next draw unwrapped', () => {
    let failed = false;
    const { calls, renderer, render } = scopedRenderer(() => {
      if (failed) return;
      failed = true;
      throw new Error('draw failed');
    });
    const stop = wrapSceneRender(renderer, record(calls, 'wrapper'));
    expect(render).toThrow('draw failed');
    stop();
    render();
    expect(calls).toEqual(['wrapper', ...ONE_RENDER, ...ONE_RENDER]);
  });

  it('removes only one registration of the same wrapper, even when stopped twice', () => {
    const { calls, renderer, render } = scopedRenderer();
    const wrap = record(calls, 'shared');
    const first = wrapSceneRender(renderer, wrap);
    const middle = wrapSceneRender(renderer, record(calls, 'middle'));
    const last = wrapSceneRender(renderer, wrap);
    first();
    first();
    render();
    expect(calls).toEqual(['shared', 'middle', ...ONE_RENDER]);
    last();
    middle();
    calls.length = 0;
    render();
    expect(calls).toEqual(ONE_RENDER);
  });
});

describe('returnToDrawIn', () => {
  function layer(camera: THREE.Camera, index: number, error?: Error): DrawScope {
    let mask: number;
    return {
      leaveDraw() {
        mask = camera.layers.mask;
        camera.layers.set(index);
      },
      returnToDraw() {
        camera.layers.mask = mask;
        if (error) throw error;
      },
    };
  }

  it('restores the original camera layers after two overrides', () => {
    const camera = new THREE.Camera();
    camera.layers.enable(3);
    const original = camera.layers.mask;
    const scopes = [layer(camera, 1), layer(camera, 2)];
    for (const scope of scopes) scope.leaveDraw();
    expect(camera.layers.isEnabled(2)).toBe(true);
    returnToDrawIn(scopes);
    expect(camera.layers.mask).toBe(original);
  });

  it('skips a scope that the host adds during the render', () => {
    const camera = new THREE.Camera();
    const existing = layer(camera, 1);
    existing.leaveDraw();
    const added = layer(camera, 2, new Error('The new scope has no saved layers'));
    returnToDrawIn([existing, added], 1);
    expect(camera.layers.isEnabled(0)).toBe(true);
  });

  it('restores the camera even when a later scope fails', () => {
    const camera = new THREE.Camera();
    const failure = new Error('Failed to restore the inner layer');
    const scopes = [layer(camera, 1), layer(camera, 2, failure)];
    for (const scope of scopes) scope.leaveDraw();
    expect(() => returnToDrawIn(scopes)).toThrow(failure);
    expect(camera.layers.isEnabled(0)).toBe(true);
  });
});

describe('scopeToDraw', () => {
  it('puts each state away before a render, and gives it back in the reverse order', () => {
    const { calls, render } = scopedRenderer();
    render();
    expect(calls).toEqual(ONE_RENDER);
  });

  it('gives each state back after a render that throws (error path)', () => {
    const { calls, render } = scopedRenderer(() => {
      throw new Error('a render that fails');
    });
    expect(render).toThrow('a render that fails');
    expect(calls).toEqual(ONE_RENDER);
  });

  it('puts each state away around a compile too, which keeps its arguments and its answer', () => {
    const calls: unknown[] = [];
    const materials = new Set<THREE.Material>();
    const compile = (...given: unknown[]) => {
      calls.push(given);
      return materials;
    };
    const renderer = { render: () => {}, compile } as unknown as THREE.WebGLRenderer;
    scopeToDraw(renderer, {
      leaveDraw: () => void calls.push('leave'),
      returnToDraw: () => void calls.push('return'),
    });
    const given = [new THREE.Scene(), new THREE.Camera(), new THREE.Scene()] as const;
    expect(renderer.compile(...given)).toBe(materials);
    expect(calls).toEqual(['leave', given, 'return']);
  });

  it.each(['render', 'compile'] as const)(
    'reports the original %s error when a return fails too',
    async (operation) => {
      const { renderer } = await testRenderer();
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera();
      const material = new THREE.MeshBasicMaterial();
      const geometry = new THREE.BoxGeometry();
      scene.add(new THREE.Mesh(geometry, material));
      const first = new Error('Cannot draw this material');
      const fail = () => {
        throw first;
      };
      scene.onBeforeRender = fail;
      material.onBeforeCompile = fail;
      const returned: string[] = [];
      for (const name of ['scene', 'material']) {
        scopeToDraw(renderer, {
          leaveDraw() {},
          returnToDraw() {
            returned.push(name);
            if (name === 'material') throw new Error('The sampler failed');
          },
        });
      }
      try {
        expect(() => renderer[operation](scene, camera)).toThrow(first);
        expect(returned).toEqual(['material', 'scene']);
      } finally {
        geometry.dispose();
        material.dispose();
      }
    }
  );

  it('restores the saved scopes if another scope fails to save its state', async () => {
    const { renderer } = await testRenderer();
    const failure = new Error('Cannot save the material');
    const changes: string[] = [];
    for (const name of ['scene', 'camera', 'material']) {
      scopeToDraw(renderer, {
        leaveDraw() {
          if (name === 'material') throw failure;
          changes.push('save ' + name);
        },
        returnToDraw() {
          changes.push('restore ' + name);
        },
      });
    }
    expect(() => renderer.render(new THREE.Scene(), new THREE.Camera())).toThrow(failure);
    expect(changes).toEqual(['save scene', 'save camera', 'restore camera', 'restore scene']);
  });

  it('restores the lower scopes when two returns fail and reports the first failure', async () => {
    const { renderer } = await testRenderer();
    const active = new Set<string>();
    const first = new Error('Cannot restore material');
    for (const name of ['viewport', 'scene', 'material']) {
      scopeToDraw(renderer, {
        leaveDraw() {
          active.add(name);
        },
        returnToDraw() {
          active.delete(name);
          if (name === 'material') throw first;
          if (name === 'scene') throw new Error('Cannot restore scene');
        },
      });
    }
    expect(() => renderer.render(new THREE.Scene(), new THREE.Camera())).toThrow(first);
    expect(active.size).toBe(0);
  });

  it('puts a state away once when its scope is given twice', () => {
    const renderer = { render: () => {} } as unknown as THREE.WebGLRenderer;
    let puts = 0;
    const scope = { leaveDraw: () => void puts++, returnToDraw: () => {} };
    scopeToDraw(renderer, scope);
    scopeToDraw(renderer, scope);
    renderer.render(new THREE.Scene(), new THREE.Camera());
    expect(puts).toBe(1);
  });

  it('gives back no scope that a render adds, as that render never put it away (edge case)', () => {
    const added = { leaveDraw: vi.fn(), returnToDraw: vi.fn() };
    const { calls, renderer, render } = scopedRenderer(() => scopeToDraw(renderer, added));
    render();
    expect([calls, added.returnToDraw.mock.calls.length]).toEqual([ONE_RENDER, 0]);
  });

  it('puts the state of a render away for a render inside it (edge case)', () => {
    let isInside = false;
    const { calls, render } = scopedRenderer(() => {
      if (isInside) return;
      isInside = true;
      render();
    });
    render();
    expect(calls).toEqual([...ONE_RENDER.slice(0, 2), ...ONE_RENDER, ...ONE_RENDER.slice(2)]);
  });
});
