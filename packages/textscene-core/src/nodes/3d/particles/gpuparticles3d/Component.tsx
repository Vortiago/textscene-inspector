import { useViewQuality } from '../../../../r3f/viewShow/ViewShowContext';
import { useMemo, useRef } from 'react';
import type * as THREE from 'three';
import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { FramePoint } from '../../../../r3f/components/NodeAabb';
import { useGizmoDrawn } from '../../../../r3f/hooks/useGizmoState';
import { PluginGizmo } from '../../../../r3f/gizmo/PluginGizmo';
import { boxPlacement } from '../../../../r3f/visibilityRange/placements';
import { useGeometryInstance } from '../../../../r3f/visibilityRange/geometryInstance';
import { PARTICLE_PROCESS_MATERIAL } from '../../../../resources/materials/particleprocessmaterial';
import { PARTICLES_SHADER_MATERIAL } from '../../../../resources/materials/shadermaterial/particlesKind';
import { useNodeResource } from '../../../../resources/reading';
import { moduleOf, useLazyModuleState } from '../../../../resources/useLazyModule';
import { Node3D } from '../../../base/node3d/Component';
import { useEmissionTransform } from '../../../shared/particles3d/useEmissionTransform';
import { EmissionShapeGizmo, ParticlesBoxGizmo } from '../gizmo/ParticleGizmos';
import { loadParticleEmitter } from './emitterModule';
import { processMaterialOf } from '../../../shared/gpuparticles/processMaterial';
import type { GPUParticles3DProperties } from './types';

export function GPUParticles3D({ node, children }: NodeComponentProps) {
  const properties = node.properties as GPUParticles3DProperties;
  const nodeRef = useRef<THREE.Group | null>(null);
  const emissionTransform = useEmissionTransform(nodeRef, node);
  const { particles } = useViewQuality();
  const drawsShape = useGizmoDrawn('selected-only');
  const builtIn = useNodeResource(
    particles || drawsShape ? properties.processMaterial : undefined,
    PARTICLE_PROCESS_MATERIAL
  );
  const shader = useNodeResource(
    particles ? properties.processMaterial : undefined,
    PARTICLES_SHADER_MATERIAL
  );
  const process = useMemo(() => processMaterialOf(builtIn, shader), [builtIn, shader]);
  const material = process && 'builtIn' in process ? process.builtIn : null;
  const emitter = moduleOf(useLazyModuleState(loadParticleEmitter, particles && process !== null));
  // The instance culls by `visibility_aabb` (`particles_storage.cpp:691-696`).
  const placement = useMemo(
    () => boxPlacement(nodeRef, properties.visibilityAabb),
    [properties.visibilityAabb]
  );
  const instance = useGeometryInstance(placement);

  return (
    <Node3D node={node} ref={nodeRef}>
      {/* `get_aabb()` is `AABB()` (`gpu_particles_3d.cpp:40-42`), not the `visibility_aabb` it culls by. */}
      <FramePoint />
      {emitter && emissionTransform && process && (
        <emitter.ParticleEmitter
          instance={instance}
          properties={properties}
          process={process}
          emissionTransform={emissionTransform}
        />
      )}
      <PluginGizmo drawnFor="selected-only">
        <ParticlesBoxGizmo box={properties.visibilityAabb} />
        {material && <EmissionShapeGizmo emission={material.emission} />}
      </PluginGizmo>
      {children}
    </Node3D>
  );
}
