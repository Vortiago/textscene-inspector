import type { ReactNode } from 'react';
import { TscnParser } from '../../../parser/TscnParser';
import { createSceneGraphFromTscnScene } from '../../../core/SceneGraph.testkit';
import { HierarchyProvider } from '../../../r3f/contexts/HierarchyContext';
import { convexPieces } from './convexPieces';

/** A polygon of 4000 teeth, which takes all the work of a scene. */
export function combOf(): Float32Array {
  const teeth = Array.from({ length: 4000 }, (_, tooth) => [tooth, 1, tooth + 0.5, 0]).flat();
  return Float32Array.from([...teeth, 4000, 9, 0, 9]);
}

const SPENDER = combOf();
const sceneGraph = createSceneGraphFromTscnScene(new TscnParser().parse('[gd_scene format=3]\n'));

/** Mounts `children` in a scene whose collision polygons took all its work. */
export function SpentScene({ children }: { children: ReactNode }) {
  convexPieces(SPENDER, sceneGraph, 'Refused');
  return <HierarchyProvider value={{ sceneGraph, panelId: 'spent' }}>{children}</HierarchyProvider>;
}
