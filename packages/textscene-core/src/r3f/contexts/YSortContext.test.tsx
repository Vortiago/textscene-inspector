import { describe, it, expect } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { transform2DFromParts } from '../../godot/math/transform2d';
import { createSceneGraphFromTscnScene } from '../../core/SceneGraph.testkit';
import { TscnParser } from '../../parser/TscnParser';
import { ResourceLoaderProvider } from '../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../resources/testing/createFakeResourceLoader';
import type { ExtraSortItem } from '../canvasItemPass/ySort';
import '../sceneLiveTree';
import { HierarchyProvider } from './HierarchyContext';
import {
  YSortProvider,
  useControlTransformsUnder,
  usePublishControlTransforms,
  useOwnSortRuns,
  useSortedRunsAndPaints,
} from './YSortContext';

const at = (y: number) => transform2DFromParts(0, { x: 1, y: 1 }, 0, { x: 0, y });

function mountReaders() {
  const wrapper = ({ children }: { children: ReactNode }) => <YSortProvider>{children}</YSortProvider>;
  return renderHook(
    () => ({
      publish: usePublishControlTransforms()!,
      floorA: useControlTransformsUnder('Root/FloorA'),
      floorB: useControlTransformsUnder('Root/FloorB'),
    }),
    { wrapper }
  );
}

const SORTED_SCENE = `[gd_scene format=3]

[node name="Root" type="Node2D"]
y_sort_enabled = true

[node name="Layer" type="Node2D" parent="."]
position = Vector2(0, 100)
y_sort_enabled = true

[node name="Middle" type="Node2D" parent="."]
position = Vector2(0, 150)
`;

const piece = (id: string, y: number): ExtraSortItem => ({
  id,
  origin: { x: 0, y },
  size: 1,
  followsChildren: true,
});
const SHAPES = [piece('shape 90', 90), piece('shape 10', 10)];
const ROWS = [piece('row 20', 20)];

interface Lists {
  path: string | null;
  rows?: readonly ExtraSortItem[];
}

/** The ids of the sorted scene in draw order, where two owners give `Layer` its shapes and its rows. */
function mountSorted(initialProps: Lists) {
  const sceneGraph = createSceneGraphFromTscnScene(new TscnParser().parse(SORTED_SCENE));
  const { loader } = createFakeResourceLoader();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <HierarchyProvider value={{ sceneGraph, panelId: 'p' }}>
      <ResourceLoaderProvider loader={loader}>
        <YSortProvider>{children}</YSortProvider>
      </ResourceLoaderProvider>
    </HierarchyProvider>
  );
  return renderHook(
    ({ path, rows = [] }: Lists) => {
      const shapeRuns = useOwnSortRuns(path, SHAPES);
      useOwnSortRuns(path, rows);
      const { runs } = useSortedRunsAndPaints();
      const drawOrder = [...runs].sort(([, a], [, b]) => a.base - b.base).map(([id]) => id);
      return {
        drawOrder,
        shapeRuns,
        isEachRunOwn: SHAPES.every(({ id }, i) => runs.get(id) === shapeRuns[i]),
      };
    },
    { wrapper, initialProps }
  );
}

describe('useOwnSortRuns', () => {
  it('sorts the pieces of a node by y among the items of the whole sort', () => {
    const { result } = mountSorted({ path: 'Root/Layer' });
    expect(result.current.drawOrder).toEqual(['Root', 'Root/Layer', 'shape 10', 'Root/Middle', 'shape 90']);
    expect(result.current.isEachRunOwn).toBe(true);
  });

  it('keeps the pieces that another owner gives the same node', () => {
    const { result } = mountSorted({ path: 'Root/Layer', rows: ROWS });
    expect(result.current.drawOrder).toEqual([
      'Root',
      'Root/Layer',
      'shape 10',
      'row 20',
      'Root/Middle',
      'shape 90',
    ]);
  });

  it('adds nothing for a null path, and takes its pieces back when the path goes', () => {
    const { result, rerender } = mountSorted({ path: 'Root/Layer' });
    rerender({ path: null });
    expect(result.current.drawOrder).toEqual(['Root', 'Root/Layer', 'Root/Middle']);
    expect(result.current.shapeRuns).toEqual([undefined, undefined]);
  });
});

describe('useControlTransformsUnder', () => {
  it('keeps the map of a sort when a Control moves under another sort', () => {
    const view = mountReaders();
    act(() =>
      view.result.current.publish(
        'walk',
        new Map([
          ['Root/FloorA/x', at(1)],
          ['Root/FloorB/y', at(2)],
        ])
      )
    );
    const floorA = view.result.current.floorA;
    act(() =>
      view.result.current.publish(
        'walk',
        new Map([
          ['Root/FloorA/x', at(1)],
          ['Root/FloorB/y', at(9)],
        ])
      )
    );
    expect(view.result.current.floorA).toBe(floorA);
    expect(view.result.current.floorB.get('Root/FloorB/y')?.ty).toBe(9);
  });

  it('gives a new map when a Control below the sort moves', () => {
    const view = mountReaders();
    act(() => view.result.current.publish('walk', new Map([['Root/FloorA/x', at(1)]])));
    const floorA = view.result.current.floorA;
    act(() => view.result.current.publish('walk', new Map([['Root/FloorA/x', at(5)]])));
    expect(view.result.current.floorA).not.toBe(floorA);
    expect(view.result.current.floorA.get('Root/FloorA/x')?.ty).toBe(5);
  });

  it('leaves out a sibling path that shares the name prefix', () => {
    const view = mountReaders();
    act(() => view.result.current.publish('walk', new Map([['Root/FloorAB/x', at(1)]])));
    expect(view.result.current.floorA.size).toBe(0);
  });
});
