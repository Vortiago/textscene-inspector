import { describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { createExternalStore } from '@textscene/utils/externalStore';
import { sizeEveryElement } from '../../testing/sizeEveryElement';
import { Canvas2DStage } from './Canvas2DStage';
import { EditorCamerasScope } from '../editorCamera/EditorCamerasContext';
import { UNFITTED_VIEW, type StageView } from '../../world2D/stageView';
import type { SelectionMarker2D } from './selectionMarker2D';

const NO_READS = { rectOf: async () => null, cameraViewOf: async () => null, selectAt: async () => null };

function mountStage(shownView: ReturnType<typeof createExternalStore<StageView>>) {
  sizeEveryElement(800, 600);
  render(
    <EditorCamerasScope>
      <Canvas2DStage
        viewportSize={{ width: 1152, height: 648 }}
        scenePath="res://main.tscn"
        reads={NO_READS}
        world={() => null}
        shownView={shownView}
        selectionMarker={createExternalStore<SelectionMarker2D | null>(null)}
      />
    </EditorCamerasScope>
  );
}

const frameTransform = () => screen.getByTestId('canvas-2d-frame').style.transform;

describe('Canvas2DStage over a world drawn elsewhere', () => {
  it('draws its frame at the view the world last drew, not the view it asked for', () => {
    const shownView = createExternalStore<StageView>({ pan: { x: 10, y: 20 }, zoom: 2 });
    mountStage(shownView);

    act(() => screen.getByRole('button', { name: 'Zoom in' }).click());

    expect(frameTransform()).toBe('translate(10px, 20px) scale(2)');
  });

  it('moves its frame when the world reports the view drawn', () => {
    const shownView = createExternalStore<StageView>(UNFITTED_VIEW);
    mountStage(shownView);

    act(() => shownView.set({ pan: { x: 5, y: 6 }, zoom: 3 }));

    expect(frameTransform()).toBe('translate(5px, 6px) scale(3)');
  });

  it('reads out the zoom it asked for at once, as the readout is not drawn with the world', () => {
    const shownView = createExternalStore<StageView>({ pan: { x: 0, y: 0 }, zoom: 1 });
    mountStage(shownView);
    const readout = () => screen.getByTestId('canvas-2d-zoom').querySelector('span')!.textContent;
    const before = readout();

    act(() => screen.getByRole('button', { name: 'Zoom in' }).click());

    expect(readout()).not.toBe(before);
  });
});
