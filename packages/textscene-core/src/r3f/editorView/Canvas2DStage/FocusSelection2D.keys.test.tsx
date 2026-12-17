import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { SelectedPathScope } from '../../contexts/SelectionContext';
import { createEditorCameras, type EditorCameraBacking } from '../editorCamera/editorCameras';
import { EditorCamerasProvider } from '../editorCamera/EditorCamerasContext';
import { absolutePathOf } from '../../../scene/nodePathWalk';
import { createStage2D, useFocusSelectionKeys, world2DReadsOf } from './FocusSelection2D';

/** A Camera2D stage that records each call it gets. */
function recordingBacking(calls: unknown[][]): EditorCameraBacking {
  return {
    get: () => null,
    set: () => false,
    call: (method, args) => {
      calls.push([method, ...args]);
      return null;
    },
    pose: () => null,
    setPose: () => {},
    scene: () => 'res://main.tscn',
    observe: () => () => {},
  };
}

function mountKeys(selected: string | null, calls: unknown[][]) {
  const cameras = createEditorCameras();
  cameras.slot('Camera2D').bind(recordingBacking(calls));
  const stage = document.createElement('div');
  document.body.append(stage);
  renderHook(() => useFocusSelectionKeys(stage), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <EditorCamerasProvider cameras={cameras}>
        <SelectedPathScope path={selected}>{children}</SelectedPathScope>
      </EditorCamerasProvider>
    ),
  });
  return stage;
}

function press(target: Element, init: KeyboardEventInit) {
  target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
}

const settled = () => new Promise((resolve) => setTimeout(resolve));

describe('createStage2D and world2DReadsOf', () => {
  it('answers a read made before the world fills its reads', async () => {
    const stage = createStage2D();
    const reads = world2DReadsOf(stage);
    const rect = reads.rectOf('Main/Sprite');
    const view = reads.cameraViewOf('Main/Camera');

    stage.rectOf.fill(() => ({ x: 1, y: 2, w: 3, h: 4 }));
    stage.cameraViewOf.fill(() => null);

    await expect(rect).resolves.toEqual({ x: 1, y: 2, w: 3, h: 4 });
    await expect(view).resolves.toBeNull();
  });

  it('reads through the latest fill of each reader alone', async () => {
    const stage = createStage2D();
    stage.rectOf.fill(() => null);
    stage.cameraViewOf.fill(() => ({ centre: { x: 5, y: 6 }, zoom: 2 }));

    await expect(world2DReadsOf(stage).rectOf('Main')).resolves.toBeNull();
    await expect(world2DReadsOf(stage).cameraViewOf('Main')).resolves.toEqual({
      centre: { x: 5, y: 6 },
      zoom: 2,
    });
  });
});

describe('useFocusSelectionKeys', () => {
  it('centres the Camera2D on the selected node at F', async () => {
    const calls: unknown[][] = [];
    const stage = mountKeys('Main/Sprite', calls);

    press(stage, { code: 'KeyF', key: 'f' });
    await settled();

    expect(calls).toEqual([['center', absolutePathOf('Main/Sprite')]]);
  });

  it('frames the Camera2D on the selected node at Shift+F', async () => {
    const calls: unknown[][] = [];
    const stage = mountKeys('Main/Sprite', calls);

    press(stage, { code: 'KeyF', key: 'F', shiftKey: true });
    await settled();

    expect(calls).toEqual([['focus', absolutePathOf('Main/Sprite')]]);
  });

  it('centres with no path where nothing is selected', async () => {
    const calls: unknown[][] = [];
    const stage = mountKeys(null, calls);

    press(stage, { code: 'KeyF', key: 'f' });
    await settled();

    expect(calls).toEqual([['center']]);
  });

  it('hears no other key and no key typed in a field', async () => {
    const calls: unknown[][] = [];
    const stage = mountKeys('Main/Sprite', calls);
    const field = document.createElement('input');
    stage.append(field);

    press(stage, { code: 'KeyG', key: 'g' });
    press(field, { code: 'KeyF', key: 'f' });
    await settled();

    expect(calls).toEqual([]);
  });

  it('listens to no stage while it has none', async () => {
    const calls: unknown[][] = [];
    const cameras = createEditorCameras();
    cameras.slot('Camera2D').bind(recordingBacking(calls));
    renderHook(() => useFocusSelectionKeys(null), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <EditorCamerasProvider cameras={cameras}>{children}</EditorCamerasProvider>
      ),
    });

    press(document.body, { code: 'KeyF', key: 'f' });
    await settled();

    expect(calls).toEqual([]);
  });
});
