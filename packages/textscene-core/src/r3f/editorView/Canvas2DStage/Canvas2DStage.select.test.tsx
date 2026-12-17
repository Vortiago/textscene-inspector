import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { createExternalStore } from '@textscene/utils/externalStore';
import { sizeEveryElement } from '../../testing/sizeEveryElement';
import { Canvas2DStage } from './Canvas2DStage';
import { EditorCamerasScope } from '../editorCamera/EditorCamerasContext';
import type { StageView } from '../../world2D/stageView';
import type { StageClick2D, World2DReads } from './FocusSelection2D';
import type { SelectionMarker2D } from './selectionMarker2D';

const VIEW: StageView = { pan: { x: 100, y: 50 }, zoom: 2 };

function mountStage() {
  sizeEveryElement(800, 600);
  const clicks: StageClick2D[] = [];
  const reads: World2DReads = {
    rectOf: async () => null,
    cameraViewOf: async () => null,
    selectAt: async (click) => {
      clicks.push(click);
      return null;
    },
  };
  render(
    <EditorCamerasScope>
      <Canvas2DStage
        viewportSize={{ width: 1152, height: 648 }}
        scenePath="res://main.tscn"
        reads={reads}
        world={() => null}
        shownView={createExternalStore(VIEW)}
        selectionMarker={createExternalStore<SelectionMarker2D | null>(null)}
      />
    </EditorCamerasScope>
  );
  return { stage: screen.getByTestId('canvas-2d-stage'), clicks };
}

function press(
  stage: HTMLElement,
  from: { x: number; y: number },
  to: { x: number; y: number },
  shiftKey = false
) {
  fireEvent.pointerDown(stage, { button: 0, clientX: from.x, clientY: from.y, pointerId: 1 });
  fireEvent.pointerUp(stage, { button: 0, clientX: to.x, clientY: to.y, pointerId: 1, shiftKey });
}

describe('Canvas2DStage click to select', () => {
  it('asks the world for the item under a click, in canvas pixels through the shown view', () => {
    const { stage, clicks } = mountStage();

    press(stage, { x: 140, y: 90 }, { x: 140, y: 90 });

    expect(clicks).toEqual([{ point: { x: 20, y: 20 }, zoom: 2, isAdditive: false }]);
  });

  it('takes a press that moves 8 pixels as a click', () => {
    const { stage, clicks } = mountStage();

    press(stage, { x: 140, y: 90 }, { x: 148, y: 90 });

    expect(clicks).toHaveLength(1);
  });

  it('takes a press that moves further as a pan, which selects nothing', () => {
    const { stage, clicks } = mountStage();

    press(stage, { x: 140, y: 90 }, { x: 149, y: 90 });

    expect(clicks).toEqual([]);
  });

  it('marks a Shift click as additive', () => {
    const { stage, clicks } = mountStage();

    press(stage, { x: 140, y: 90 }, { x: 140, y: 90 }, true);

    expect(clicks[0]?.isAdditive).toBe(true);
  });

  it('selects nothing on a cancelled press', () => {
    const { stage, clicks } = mountStage();

    fireEvent.pointerDown(stage, { button: 0, clientX: 140, clientY: 90, pointerId: 1 });
    fireEvent.pointerCancel(stage, { clientX: 140, clientY: 90, pointerId: 1 });

    expect(clicks).toEqual([]);
  });

  it.each(['touch', 'pen'])('selects on a %s tap', (pointerType) => {
    const { stage, clicks } = mountStage();
    const at = { pointerType, pointerId: 5, isPrimary: true, clientX: 140, clientY: 90 };

    fireEvent.pointerDown(stage, at);
    fireEvent.pointerUp(stage, { ...at, clientX: 146 });

    expect(clicks).toEqual([{ point: { x: 23, y: 20 }, zoom: 2, isAdditive: false }]);
  });

  it('selects nothing at the end of a two-finger gesture', () => {
    const { stage, clicks } = mountStage();
    const first = { pointerType: 'touch', pointerId: 5, isPrimary: true, clientX: 140, clientY: 90 };
    const second = { pointerType: 'touch', pointerId: 6, isPrimary: false, clientX: 200, clientY: 90 };

    fireEvent.pointerDown(stage, first);
    fireEvent.pointerDown(stage, second);
    fireEvent.pointerUp(stage, second);
    fireEvent.pointerUp(stage, first);

    expect(clicks).toEqual([]);
  });
});
