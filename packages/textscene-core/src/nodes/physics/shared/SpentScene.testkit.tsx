import type { ReactNode } from 'react';
import { TscnParser } from '../../../parser/TscnParser';
import { createSceneGraphFromTscnScene } from '../../../core/SceneGraph.testkit';
import { HierarchyProvider } from '../../../r3f/contexts/HierarchyContext';
import { warningsOf } from '../../../r3f/testing/logWarnings';
import { convexPieces } from './convexPieces';

/** A polygon of 4000 teeth, which takes more work than one polygon may. */
export function combOf(height = 9): Float32Array {
  const teeth = Array.from({ length: 4000 }, (_, tooth) => [tooth, 1, tooth + 0.5, 0]).flat();
  return Float32Array.from([...teeth, 4000, height, 0, height]);
}

/** Leaves the polygons of `scene` no work. */
export function spendWorkOf(scene: object): void {
  warningsOf(() => {
    for (const height of [9, 10, 11, 12]) convexPieces(combOf(height), scene, 'Refused');
  });
}

const sceneGraph = createSceneGraphFromTscnScene(new TscnParser().parse('[gd_scene format=3]\n'));

/** Mounts `children` in a scene whose collision polygons took all its work. */
export function SpentScene({ children }: { children: ReactNode }) {
  spendWorkOf(sceneGraph);
  return <HierarchyProvider value={{ sceneGraph, panelId: 'spent' }}>{children}</HierarchyProvider>;
}
