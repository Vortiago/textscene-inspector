import { createRef, StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { TscnCanvas } from './TscnCanvas';
import { openScene } from '../scene/openScene';
import type { ResourceProvider } from '../resources/ResourceProvider';
import type { CanvasView } from './TscnCanvas';
import './nodes/index';

// No WebGL here, so the view stays pending: what the ref answers before its first frame is what this checks.
vi.mock('@react-three/fiber', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@react-three/fiber')>()),
  Canvas: () => <div data-testid="canvas" />,
}));

const NO_FILES: ResourceProvider = { loadResource: async () => null };
const SCENE = '[gd_scene format=3]\n\n[node name="Main" type="Node3D"]\n';

describe('<TscnCanvas> ref', () => {
  afterEach(() => vi.restoreAllMocks());

  it('rejects a capture before the view settles, naming the pending view', async () => {
    const view = createRef<CanvasView>();
    render(<TscnCanvas ref={view} scene={openScene({ source: SCENE, provider: NO_FILES })} />);
    await expect(view.current!.captureImage()).rejects.toThrow(/^expected a settled view, got /);
  });

  it('gives the status of the view, pending before its first frame', () => {
    const view = createRef<CanvasView>();
    render(<TscnCanvas ref={view} scene={openScene({ source: SCENE, provider: NO_FILES })} />);
    expect(view.current!.status()).toMatchObject({ settled: null, undrawn: [], frame: null });
  });

  it('gives the editor camera of the mode the props name now', () => {
    const view = createRef<CanvasView>();
    const scene = openScene({ source: SCENE, provider: NO_FILES });
    const { rerender } = render(<TscnCanvas ref={view} scene={scene} mode="3D" />);
    expect(view.current!.editorCamera?.type).toBe('Camera3D');

    rerender(<TscnCanvas ref={view} scene={scene} mode="in-game" />);
    expect(view.current!.editorCamera).toBeNull();
  });

  it('gives the bindings of each editor mode, which the 3D mode summarises by its middle-drag orbit', () => {
    const view = createRef<CanvasView>();
    render(<TscnCanvas ref={view} scene={openScene({ source: SCENE, provider: NO_FILES })} />);
    expect(view.current!.controlsHelp['3D'].summary).toBe(
      'middle-drag = orbit · shift+wheel = pan · wheel = zoom'
    );
    expect(view.current!.controlsHelp['2D'].summary).toBe('drag = pan · wheel = zoom · pinch = zoom');
  });

  it('hands a holder a new view on a mode switch, whose camera is the new mode’s', () => {
    const held: (CanvasView | null)[] = [];
    const hold = (view: CanvasView | null) => void held.push(view);
    const scene = openScene({ source: SCENE, provider: NO_FILES });
    const { rerender } = render(<TscnCanvas ref={hold} scene={scene} mode="2D" />);

    const before = held.at(-1);
    rerender(<TscnCanvas ref={hold} scene={scene} mode="3D" />);

    // Identity alone: a matcher that walks the view would read `settled` and leave it pending.
    expect(held.at(-1) === before).toBe(false);
    expect(held.at(-1)?.editorCamera?.type).toBe('Camera3D');
  });

  it('ends the editor camera once the view unmounts', async () => {
    const view = createRef<CanvasView>();
    const { unmount } = render(
      <TscnCanvas ref={view} scene={openScene({ source: SCENE, provider: NO_FILES })} />
    );
    const camera = view.current!.editorCamera!;
    unmount();
    await expect(camera.get('fov')).rejects.toThrow('expected a mounted view, got an unmounted one');
  });

  it('keeps the editor camera through the extra mount StrictMode makes', async () => {
    const view = createRef<CanvasView>();
    render(
      <StrictMode>
        <TscnCanvas ref={view} scene={openScene({ source: SCENE, provider: NO_FILES })} mode="3D" />
      </StrictMode>
    );
    const read = view.current!.editorCamera!.get('fov').then(
      () => 'read',
      (error: Error) => error.message
    );
    expect(await Promise.race([read, new Promise((resolve) => setTimeout(resolve, 20, 'waiting'))])).toBe(
      'waiting'
    );
  });

  it('rejects a pending settled once the view unmounts', async () => {
    const view = createRef<CanvasView>();
    const { unmount } = render(
      <TscnCanvas ref={view} scene={openScene({ source: SCENE, provider: NO_FILES })} />
    );
    const settled = view.current!.settled;
    unmount();
    await expect(settled).rejects.toThrow('expected the view to settle before its unmount');
  });
});
