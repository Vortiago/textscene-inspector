import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import * as THREE from 'three';
import type { ThreeEvent } from '@react-three/fiber';
import { useCanvasPickListeners } from './useCanvasPickListeners';
import { useViewportSelection, type ViewportPointerHandlers } from './useViewportSelection';
import { HierarchyProvider } from '../contexts/HierarchyContext';
import { SelectionProvider, useSelectedNodePath, useSelection } from '../contexts/SelectionContext';
import { EditorControlsHandle } from '../editorView/EditorControlsHandle';

const canvas = document.createElement('canvas');

const editorCamera = new THREE.PerspectiveCamera();
const previewedCamera = new THREE.PerspectiveCamera();

/** The canvas's R3F state. Only a test writes `camera`, and `afterEach` puts the editor camera back. */
const canvasState = {
  gl: { domElement: canvas },
  camera: editorCamera,
  controls: new EditorControlsHandle(editorCamera, () => {}),
  get: () => canvasState,
};

vi.mock('@react-three/fiber', () => ({
  useThree: (select: (state: typeof canvasState) => unknown) => select(canvasState),
}));

function spyHandlers(): ViewportPointerHandlers {
  return {
    onCanvasPointerDown: vi.fn(),
    onPointerDown: vi.fn(),
    onWindowPointerEnd: vi.fn(),
    onWindowPointerMove: vi.fn(),
  };
}

const pointer = (type: string) => new Event(type);

afterEach(() => {
  canvasState.camera = editorCamera;
  vi.clearAllMocks();
});

describe('useCanvasPickListeners', () => {
  it('hears the press on the canvas', () => {
    const handlers = spyHandlers();
    const { unmount } = renderHook(() => useCanvasPickListeners(handlers));

    canvas.dispatchEvent(pointer('pointerdown'));
    unmount();

    expect(handlers.onCanvasPointerDown).toHaveBeenCalledOnce();
  });

  it('hears the release, the cancel and the move on the window, off the canvas too', () => {
    const handlers = spyHandlers();
    const { unmount } = renderHook(() => useCanvasPickListeners(handlers));

    window.dispatchEvent(pointer('pointerup'));
    window.dispatchEvent(pointer('pointercancel'));
    window.dispatchEvent(pointer('pointermove'));
    unmount();

    expect(handlers.onWindowPointerEnd).toHaveBeenCalledTimes(2);
    expect(handlers.onWindowPointerMove).toHaveBeenCalledOnce();
  });

  it('hears nothing once unmounted', () => {
    const handlers = spyHandlers();
    renderHook(() => useCanvasPickListeners(handlers)).unmount();

    canvas.dispatchEvent(pointer('pointerdown'));
    window.dispatchEvent(pointer('pointerup'));
    window.dispatchEvent(pointer('pointermove'));

    expect(handlers.onCanvasPointerDown).not.toHaveBeenCalled();
    expect(handlers.onWindowPointerEnd).not.toHaveBeenCalled();
    expect(handlers.onWindowPointerMove).not.toHaveBeenCalled();
  });

  it('binds nothing for no handlers', () => {
    const spy = vi.spyOn(canvas, 'addEventListener');
    const { unmount } = renderHook(() => useCanvasPickListeners(null));
    unmount();

    expect(spy).not.toHaveBeenCalled();
  });
});

describe('useCanvasPickListeners during a camera preview (node_3d_editor_plugin.cpp:1826-1829)', () => {
  const at = (type: string) => new PointerEvent(type, { pointerId: 1, isPrimary: true, bubbles: true });

  /** The selection of a view whose canvas picks, starting with `Root/Selected` selected. */
  function setup() {
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(HierarchyProvider, {
        value: { sceneGraph: null, panelId: 'p' },
        children: createElement(SelectionProvider, null, children),
      });
    const { result, unmount } = renderHook(
      () => {
        const { handlers } = useViewportSelection();
        useCanvasPickListeners(handlers);
        return { handlers, selection: useSelection(), selected: useSelectedNodePath() };
      },
      { wrapper }
    );
    onTestFinished(unmount);
    const box = new THREE.Object3D();
    act(() => {
      result.current.selection.registerNodeObject('Root/Box', box);
      result.current.selection.setSelectedNodePath('Root/Selected');
    });
    const press = (on: THREE.Object3D | null) => {
      const nativeEvent = at('pointerdown');
      canvas.dispatchEvent(nativeEvent);
      if (on)
        result.current.handlers.onPointerDown({
          nativeEvent,
          object: on,
          stopPropagation: () => {},
        } as unknown as ThreeEvent<PointerEvent>);
    };
    const release = () => act(() => void window.dispatchEvent(at('pointerup')));
    return { box, press, release, selected: () => result.current.selected };
  }

  it.each([
    ['a node', (box: THREE.Object3D) => box],
    ['nothing', () => null],
  ])('keeps the selection on a click on %s', (_, hitOf) => {
    const view = setup();
    canvasState.camera = previewedCamera;

    view.press(hitOf(view.box));
    view.release();

    expect(view.selected()).toBe('Root/Selected');
  });

  it('keeps the selection when the preview starts between the press and the release', () => {
    const view = setup();

    view.press(view.box);
    canvasState.camera = previewedCamera;
    view.release();

    expect(view.selected()).toBe('Root/Selected');
  });

  it('clears the selection on a click on nothing after a press on a node in the preview (edge case)', () => {
    const view = setup();
    canvasState.camera = previewedCamera;
    view.press(view.box);
    view.release();
    canvasState.camera = editorCamera;

    view.press(null);
    view.release();

    expect(view.selected()).toBeNull();
  });

  it('picks the node of the first click after the preview', () => {
    const view = setup();
    canvasState.camera = previewedCamera;
    view.press(null);
    view.release();
    canvasState.camera = editorCamera;

    view.press(view.box);
    view.release();

    expect(view.selected()).toBe('Root/Box');
  });
});
