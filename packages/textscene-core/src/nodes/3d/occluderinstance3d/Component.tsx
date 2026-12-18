/**
 * <OccluderInstance3D> draws nothing (ADR-0008). Its selection box is the `get_aabb` of its
 * occluder (`occluder_instance_3d.cpp:427-432`).
 */

import { useLayoutEffect, useMemo, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import { EMPTY_AABB } from '../../../godot/math/aabb';
import { occluderAabb, occluderMesh } from '../../../godot/scene/occluder';
import { NodeAabb } from '../../../r3f/components/NodeAabb';
import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import { registerOccluder } from '../../../r3f/occlusion/sceneOccluders';
import { useProjectSettings } from '../../../r3f/contexts/ProjectSettingsContext';
import { projectOcclusionCulling } from '../../../parser/projectSettingsParser';
import { useNodeResource } from '../../../resources/reading';
import { useResourceLoader, useViewWork } from '../../../resources/ResourceLoaderContext';
import { inThreadJobRunner } from '../../../workers/resourceJobs';
import { Node3D } from '../../base/node3d/Component';
import { OCCLUDER_3D } from './kind';
import type { OccluderInstance3DProperties } from './types';

export function OccluderInstance3D({ node, children }: NodeComponentProps) {
  const { occluder } = node.properties as OccluderInstance3DProperties;
  const shape = useNodeResource(occluder, OCCLUDER_3D).value;
  const aabb = useMemo(() => (shape ? occluderAabb(shape) : EMPTY_AABB), [shape]);
  const mesh = useMemo(() => (shape ? occluderMesh(shape) : null), [shape]);
  const scene = useThree((state) => state.scene);
  const invalidate = useThree((state) => state.invalidate);
  const jobs = useResourceLoader()?.jobRunner ?? inThreadJobRunner;
  const work = useViewWork()?.resources ?? null;
  const isCulledByRoot = projectOcclusionCulling(useProjectSettings().settings).isEnabled;
  const group = useRef<THREE.Group>(null);
  useLayoutEffect(() => {
    if (!mesh || !group.current) return;
    const object = group.current;
    return registerOccluder(scene, { mesh, object, jobs, onBuilt: () => invalidate(), work, isCulledByRoot });
  }, [scene, mesh, jobs, invalidate, work, isCulledByRoot]);
  return (
    <Node3D node={node} ref={group}>
      <NodeAabb aabb={aabb} />
      {children}
    </Node3D>
  );
}
