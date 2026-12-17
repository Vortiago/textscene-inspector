import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { sizeEveryElement } from '../../testing/sizeEveryElement';

const frames = vi.hoisted(() => ({ callbacks: new Set<() => void>(), markersBuilt: 0 }));

// The frame loop needs a real R3F root, so the test runs each frame callback itself.
vi.mock('@react-three/fiber', async (importOriginal) => {
  const { useEffect } = await import('react');
  return {
    ...(await importOriginal<typeof import('@react-three/fiber')>()),
    useFrame: (callback: () => void) =>
      useEffect(() => {
        frames.callbacks.add(callback);
        return () => void frames.callbacks.delete(callback);
      }, [callback]),
  };
});

vi.mock('./selectionMarker2D', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./selectionMarker2D')>();
  return {
    ...actual,
    selectionMarkerOf: (...args: Parameters<typeof actual.selectionMarkerOf>) => {
      frames.markersBuilt++;
      return actual.selectionMarkerOf(...args);
    },
  };
});

// The world canvas needs WebGL. The stub mounts the pick and one item that publishes its edit rect.
vi.mock('../../world2D/World2DCanvas', async () => {
  const { Selection2D } = await import('./Selection2D');
  const { useSyncExternalStore } = await import('react');
  type Source = import('@textscene/utils/externalStore').ExternalStore<
    import('../../world2D/stageView').StageView
  >;
  const { NodePathProvider } = await import('../../contexts/NodePathContext');
  const { usePublishEditRect } = await import('../../editRect/editRects');
  function Item() {
    usePublishEditRect({ x: 0, y: 0, w: 32, h: 16 });
    return null;
  }
  return {
    World2DCanvas: function World({ view }: { view: Source }) {
      const { pan, zoom } = useSyncExternalStore(view.subscribe, view.get);
      return (
        <div data-testid="world" data-pan={`${pan.x},${pan.y}`} data-zoom={zoom}>
          <NodePathProvider path="Main/Sprite">
            <Item />
          </NodePathProvider>
          <Selection2D />
        </div>
      );
    },
  };
});

import { PageCanvas2DStage } from './PageCanvas2DStage';
import { TscnSceneProvider } from '../../TscnSceneProvider';
import { SelectSeeder } from '../../testing/SelectSeeder';
import { useSelectedNodePath } from '../../contexts/SelectionContext';
import { openScene } from '../../../scene/openScene';
import { EditorCamerasScope } from '../editorCamera/EditorCamerasContext';

// The sprite's rect (0, 0, 32, 16) at (300, 200), scaled by 2, spans (300, 200) to (364, 232).
const SCENE = `[gd_scene format=3]

[node name="Main" type="Node2D"]

[node name="Sprite" type="Node2D" parent="."]
position = Vector2(300, 200)
scale = Vector2(2, 2)
`;

function SelectedProbe() {
  return <span data-testid="selected">{useSelectedNodePath() ?? ''}</span>;
}

async function mountStage(selected: string | null) {
  sizeEveryElement(800, 600);
  const scene = openScene({ source: SCENE, provider: { loadResource: async () => null } });
  render(
    <EditorCamerasScope>
      <TscnSceneProvider scene={scene}>
        <SelectSeeder path={selected} />
        <SelectedProbe />
        <PageCanvas2DStage
          nodes={[]}
          internalResources={[]}
          externalResources={[]}
          scenePath="res://main.tscn"
        />
      </TscnSceneProvider>
    </EditorCamerasScope>
  );
  return screen.findByTestId('canvas-2d-stage');
}

/** A press and release at canvas pixel `point`, through the view the world shows. */
function clickAt(stage: HTMLElement, point: { x: number; y: number }) {
  const world = screen.getByTestId('world');
  const [panX, panY] = world.dataset.pan!.split(',').map(Number);
  const zoom = Number(world.dataset.zoom);
  const at = { button: 0, pointerId: 1, clientX: panX! + point.x * zoom, clientY: panY! + point.y * zoom };
  act(() => {
    fireEvent.pointerDown(stage, at);
    fireEvent.pointerUp(stage, at);
  });
}

const selected = () => screen.getByTestId('selected').textContent;
const frame = () => screen.queryByTestId('canvas-2d-selection')?.querySelector('[data-kind="box"]') ?? null;

describe('Selection2D', () => {
  it('selects the item a stage click hits, and draws its frame', async () => {
    const stage = await mountStage(null);

    clickAt(stage, { x: 340, y: 220 });

    await waitFor(() => expect(selected()).toBe('Main/Sprite'));
    await waitFor(() => expect(frame()).not.toBeNull());
  });

  it('clears the selection and its frame on a click on nothing', async () => {
    const stage = await mountStage('Main/Sprite');
    await waitFor(() => expect(frame()).not.toBeNull());

    clickAt(stage, { x: 10, y: 10 });

    await waitFor(() => expect(selected()).toBe(''));
    await waitFor(() => expect(frame()).toBeNull());
  });

  it('draws the frame of an item the tree selects', async () => {
    await mountStage('Main/Sprite');

    await waitFor(() => expect(frame()).not.toBeNull());
  });

  it('builds no marker on a frame where nothing moved', async () => {
    await mountStage('Main/Sprite');
    await waitFor(() => expect(frame()).not.toBeNull());
    const built = frames.markersBuilt;

    act(() => frames.callbacks.forEach((callback) => callback()));

    expect(frames.markersBuilt).toBe(built);
  });
});
