import { describe, expect, it } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { useSyncExternalStore } from 'react';
import type { ExternalStore } from '@textscene/utils/externalStore';
import { sizeEveryElement } from '../../testing/sizeEveryElement';
import { Canvas2DStage } from './Canvas2DStage';
import type { World2DReads } from './FocusSelection2D';
import { EditorCamerasScope } from '../editorCamera/EditorCamerasContext';
import { SelectedPathScope } from '../../contexts/SelectionContext';
import type { StageView } from '../../world2D/stageView';
import { createExternalStore } from '@textscene/utils/externalStore';
import type { SelectionMarker2D } from './selectionMarker2D';

const STAGE = { width: 800, height: 600 };

function World({ view }: { view: ExternalStore<StageView> }) {
  const { zoom } = useSyncExternalStore(view.subscribe, view.get);
  return <div data-testid="world" data-zoom={zoom} />;
}

/** The chrome over a world another thread draws, which answers each read later. */
async function mountStage(reads: World2DReads) {
  sizeEveryElement(STAGE.width, STAGE.height);
  render(
    <EditorCamerasScope>
      <SelectedPathScope path="Main/Sprite">
        <Canvas2DStage
          viewportSize={{ width: 1152, height: 648 }}
          scenePath="res://main.tscn"
          reads={reads}
          world={(view) => <World view={view} />}
          selectionMarker={createExternalStore<SelectionMarker2D | null>(null)}
        />
      </SelectedPathScope>
    </EditorCamerasScope>
  );
  return screen.findByTestId('canvas-2d-stage');
}

describe('Canvas2DStage over a world whose reads answer later', () => {
  it('frames the rect the world sends for the selected node on Shift+F', async () => {
    const asked: string[] = [];
    const stage = await mountStage({
      rectOf: async (livePath) => {
        asked.push(livePath);
        return { x: 0, y: 0, w: 200, h: 100 };
      },
      cameraViewOf: async () => null,
      selectAt: async () => null,
    });

    act(() => {
      stage.dispatchEvent(
        new KeyboardEvent('keydown', {
          bubbles: true,
          cancelable: true,
          code: 'KeyF',
          key: 'F',
          shiftKey: true,
        })
      );
    });

    // min(800 / 200, 600 / 100) * 0.9 = 3.6.
    await waitFor(() => expect(Number(screen.getByTestId('world').dataset.zoom)).toBeCloseTo(3.6, 6));
    expect(asked).toEqual(['Main/Sprite']);
  });
});
