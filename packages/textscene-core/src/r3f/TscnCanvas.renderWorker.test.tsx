import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import * as logger from '@textscene/utils/logger';
import { TscnCanvas } from './TscnCanvas';
import { openScene } from '../scene/openScene';
import { fakeRenderWorker } from './renderThread/renderThread.testkit';
import { resourcePipelineOf } from './sceneResourcePipeline';
import { EditableProvider } from '@textscene/dev-kit';

vi.mock('@react-three/fiber', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@react-three/fiber')>()),
  Canvas: () => <div data-testid="page-canvas" />,
}));

const SCENE = `[gd_scene format=3]

[node name="Root" type="Node3D"]
`;

const openRoot = () => openScene({ source: SCENE, provider: { loadResource: async () => null } });

const canvasPrototype = HTMLCanvasElement.prototype as { transferControlToOffscreen?: () => unknown };
const transfer = Object.getOwnPropertyDescriptor(canvasPrototype, 'transferControlToOffscreen');

/** happy-dom's canvas transfers no context a worker draws: this one hands the worker a stand-in. */
function transferableCanvases(): void {
  canvasPrototype.transferControlToOffscreen = () => ({});
}

afterEach(() => {
  if (transfer) Object.defineProperty(canvasPrototype, 'transferControlToOffscreen', transfer);
  vi.restoreAllMocks();
});

describe('<TscnCanvas renderWorker>', () => {
  it('draws on the page when the worker does not start', () => {
    vi.spyOn(logger, 'error').mockImplementation(() => {});

    render(
      <TscnCanvas
        scene={openRoot()}
        renderWorker={() => {
          throw new Error('refused by the content security policy');
        }}
      />
    );

    expect(screen.queryByTestId('page-canvas')).not.toBeNull();
  });

  it('marks the transferred canvas busy until the worker draws, the mark a capture waits on', () => {
    transferableCanvases();
    render(<TscnCanvas scene={openRoot()} renderWorker={() => fakeRenderWorker()} />);
    expect(document.querySelector('canvas[data-render-thread][aria-busy="true"]')).not.toBeNull();
  });

  it('draws on the page when the worker cannot draw, such as with no WebGL2 context', () => {
    transferableCanvases();
    vi.spyOn(logger, 'error').mockImplementation(() => {});
    const worker = fakeRenderWorker();
    render(<TscnCanvas scene={openRoot()} renderWorker={() => worker} />);
    expect(document.querySelector('canvas[data-render-thread]')).not.toBeNull();

    act(() => worker.emit({ kind: 'event', name: 'failure', payload: 'Error creating WebGL context.' }));

    expect(screen.queryByTestId('page-canvas')).not.toBeNull();
    expect(worker.isTerminated).toBe(true);
  });

  it('logs a worker that fails as an error, which fails a capture of the view the page then draws', () => {
    transferableCanvases();
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {});
    const worker = fakeRenderWorker();
    render(<TscnCanvas scene={openRoot()} renderWorker={() => worker} />);

    act(() => worker.emit({ kind: 'event', name: 'failure', payload: 'Uncaught TypeError' }));

    expect(error).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Uncaught TypeError'));
  });

  it('ends the worker when the view unmounts', () => {
    transferableCanvases();
    const worker = fakeRenderWorker();
    const { unmount } = render(<TscnCanvas scene={openRoot()} renderWorker={() => worker} />);

    unmount();

    expect(worker.isTerminated).toBe(true);
  });

  it("keeps the page's file rows in step with the files while the worker draws", () => {
    transferableCanvases();
    const provider = new EditableProvider();
    const scene = openScene({ source: SCENE, provider });
    const provideFile = vi.spyOn(resourcePipelineOf(scene).loader, 'provideFile');
    render(<TscnCanvas scene={scene} renderWorker={() => fakeRenderWorker()} />);

    act(() => provider.changed('res://icon.png'));

    expect(provideFile).toHaveBeenCalledWith('res://icon.png');
  });
});
