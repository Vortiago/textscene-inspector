/**
 * <ReflectionProbe>: puts a reflection probe into the scene at the node's transform, which the
 * scene's probes capture and draw (`r3f/reflectionProbe/sceneProbes.ts`). It draws nothing of its own,
 * but Godot's editor gizmo while it is selected (`reflection_probe_gizmo_plugin.cpp:152`).
 */

import { useMemo } from 'react';
import { extend } from '@react-three/fiber';
import { centredAabb } from '../../../godot/math/aabb';
import { NodeAabb } from '../../../r3f/components/NodeAabb';
import { useTreeOrder } from '../../../r3f/contexts/TreeOrderContext';
import { PluginGizmo } from '../../../r3f/gizmo/PluginGizmo';
import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import { ReflectionProbeObject } from '../../../r3f/reflectionProbe/reflectionProbeObject';
import { useSceneProbes } from '../../../r3f/reflectionProbe/useSceneProbes';
import { visualLayersUserData } from '../../../r3f/visualLayers';
import { Node3D } from '../../base/node3d/Component';
import { ReflectionProbeGizmo } from './Gizmo';
import type { ReflectionProbeProperties } from './types';

/** An element, not a `<primitive>`: it carries no material, and R3F sets its fields as props. */
const ReflectionProbeElement = extend(ReflectionProbeObject);

export function ReflectionProbe({ node, children }: NodeComponentProps) {
  useSceneProbes();
  const treeOrder = useTreeOrder();
  const probe = node.properties as ReflectionProbeProperties;
  const aabb = useMemo(() => centredAabb(probe.size), [probe.size]);
  return (
    <Node3D node={node}>
      <ReflectionProbeElement
        probe={probe}
        treeOrder={treeOrder}
        userData={visualLayersUserData(probe.layers)}
      />
      <NodeAabb aabb={aabb} />
      <PluginGizmo drawnFor="selected-only">
        <ReflectionProbeGizmo probe={probe} />
      </PluginGizmo>
      {children}
    </Node3D>
  );
}
