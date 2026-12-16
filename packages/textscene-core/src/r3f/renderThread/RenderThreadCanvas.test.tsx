import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { RenderThreadCanvas } from './RenderThreadCanvas';
import { fakeRenderWorker, type FakeRenderWorker } from './renderThread.testkit';
import { openScene } from '../../scene/openScene';
import type { NodeHandle } from '../../scene/nodeHandle';

const SCENE = `[gd_scene format=3]

[node name="Root" type="Node3D"]

[node name="Child" type="Node3D" parent="."]
`;

const openRoot = () => openScene({ source: SCENE, provider: { loadResource: async () => null } });

const canvasPrototype = HTMLCanvasElement.prototype as { transferControlToOffscreen?: () => unknown };
const transfer = Object.getOwnPropertyDescriptor(canvasPrototype, 'transferControlToOffscreen');

class StubResizeObserver {
  observe = () => {};
  disconnect = () => {};
}

afterEach(() => {
  if (transfer) Object.defineProperty(canvasPrototype, 'transferControlToOffscreen', transfer);
  vi.unstubAllGlobals();
});

function mount(overrides: Partial<Parameters<typeof RenderThreadCanvas>[0]> = {}) {
  canvasPrototype.transferControlToOffscreen = () => ({});
  vi.stubGlobal('ResizeObserver', StubResizeObserver);
  const worker = fakeRenderWorker();
  const onFailure = vi.fn();
  const renderWorker = vi.fn(() => worker);
  const props = { scene: openRoot(), renderWorker, onFailure, ...overrides };
  const view = render(<RenderThreadCanvas {...props} />);
  return { worker, onFailure, renderWorker, props, ...view };
}

/** The `mount` message the page posted, whose `mode` is the stage the worker draws. */
function mountedModes(worker: FakeRenderWorker): unknown[] {
  return worker.posted
    .map((message) => message as { name?: string; payload?: { mode?: string } })
    .filter(({ name }) => name === 'mount')
    .map(({ payload }) => payload?.mode);
}

describe('RenderThreadCanvas', () => {
  it('transfers a canvas to the worker in the 3D mode by default', () => {
    const { worker, container } = mount();

    expect(container.querySelector('canvas[data-render-thread]')).not.toBeNull();
    expect(mountedModes(worker)).toEqual(['3D']);
  });

  it('transfers the canvas of the 2D stage in the 2D mode', () => {
    const { worker } = mount({ mode: '2D' });

    expect(mountedModes(worker)).toEqual(['2D']);
  });

  it('starts one worker for the life of the view, through a new render function', () => {
    const { renderWorker, rerender, props } = mount();

    rerender(<RenderThreadCanvas {...props} renderWorker={vi.fn(() => fakeRenderWorker())} />);

    expect(renderWorker).toHaveBeenCalledOnce();
  });

  it('reports the failure of a worker that does not start, naming why', () => {
    const { onFailure, container } = mount({
      renderWorker: () => {
        throw new Error('refused by the content security policy');
      },
    });

    expect(onFailure).toHaveBeenCalledWith(expect.stringContaining('refused by the content security policy'));
    expect(container.querySelector('canvas')).toBeNull();
  });

  it('reports the failure the worker sends', () => {
    const { worker, onFailure } = mount();

    act(() => worker.emit({ kind: 'event', name: 'failure', payload: 'Error creating WebGL context.' }));

    expect(onFailure).toHaveBeenCalledWith(expect.stringContaining('Error creating WebGL context.'));
  });

  it('selects the node of the path the worker picked, and none for a click on nothing', () => {
    const scene = openRoot();
    vi.spyOn(scene, 'getNodeOrNull').mockImplementation((path) => ({ path }) as unknown as NodeHandle);
    const onSelect = vi.fn();
    const { worker } = mount({ scene, onSelect });

    act(() => worker.emit({ kind: 'event', name: 'select', payload: 'Child' }));
    act(() => worker.emit({ kind: 'event', name: 'select', payload: null }));

    expect(onSelect.mock.calls.map(([node]) => node?.path ?? null)).toEqual(['Child', null]);
  });

  it('ends the worker once unmounted', () => {
    const { worker, unmount } = mount();

    unmount();

    expect(worker.isTerminated).toBe(true);
  });
});
