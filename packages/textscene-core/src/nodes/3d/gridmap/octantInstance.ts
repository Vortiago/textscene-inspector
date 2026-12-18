import { useLayoutEffect, useMemo, type RefObject } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { CulledInstance } from '../../../r3f/visibilityRange/culledInstance';
import { registerVisibilityInstance } from '../../../r3f/visibilityRange/visibilityScene';
import { measuredPlacement, UNPLACED } from '../../../r3f/visibilityRange/placements';
import { useTreeOrder } from '../../../r3f/contexts/TreeOrderContext';
import { GEOMETRY_INSTANCE_DEFAULTS } from '../geometryinstance3d/types';
import { instancesBounds } from '../../../r3f/meshes/sharedInstances';
import { gridMapOctantCoord } from '../../../godot/scene/gridMap.js';
import type { GridMapCell } from './cellData';

/** Godot draws the cells of one item in one octant as one MultiMesh instance (grid_map.cpp:771-792). */
export interface GridMapOctant {
  key: string;
  itemId: number;
  cells: GridMapCell[];
}

/** Each item's cells, split by the octant each cell falls in (grid_map.cpp:544-546). */
export function gridMapOctants(cells: readonly GridMapCell[], octantSize: number): GridMapOctant[] {
  const octants = new Map<string, GridMapOctant>();
  for (const cell of cells) {
    const x = gridMapOctantCoord(cell.x, octantSize);
    const y = gridMapOctantCoord(cell.y, octantSize);
    const z = gridMapOctantCoord(cell.z, octantSize);
    const key = `${cell.item}:${x}:${y}:${z}`;
    const octant = octants.get(key);
    if (octant) octant.cells.push(cell);
    else octants.set(key, { key, itemId: cell.item, cells: [cell] });
  }
  return [...octants.values()];
}

/** At the GridMap's pose (grid_map.cpp:796), with Godot's defaults, so it picks mesh LODs at a bias of 1. */
export function useOctantInstance(
  gridMapRef: RefObject<THREE.Object3D | null>,
  geometries: readonly THREE.BufferGeometry[],
  matrices: readonly THREE.Matrix4[]
): CulledInstance {
  const scene = useThree((state) => state.scene);
  const order = useTreeOrder();
  const instance = useMemo(() => Object.assign(new CulledInstance(), { hasBase: true }), []);
  const box = useMemo(() => octantBox(geometries, matrices), [geometries, matrices]);
  useLayoutEffect(() => {
    instance.placement = measuredPlacement(gridMapRef, box);
    return () => {
      instance.placement = UNPLACED;
    };
  }, [instance, gridMapRef, box]);
  useLayoutEffect(() => registerVisibilityInstance(scene, instance), [scene, instance]);
  useLayoutEffect(
    () => instance.update({ path: null, parentPath: null, order }, GEOMETRY_INSTANCE_DEFAULTS),
    [instance, order]
  );
  return instance;
}

function octantBox(
  geometries: readonly THREE.BufferGeometry[],
  matrices: readonly THREE.Matrix4[]
): THREE.Box3 {
  const box = new THREE.Box3();
  for (const geometry of geometries) box.union(instancesBounds(geometry, matrices).boundingBox);
  return box;
}
