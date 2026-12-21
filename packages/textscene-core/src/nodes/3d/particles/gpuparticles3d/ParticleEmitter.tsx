import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import type { CulledInstance } from '../../../../r3f/visibilityRange/culledInstance';
import { useOptionalHierarchy } from '../../../../r3f/contexts/HierarchyContext';
import { observeSpatialEmitter, ParticleView } from '../../../shared/gpuparticles/particleView';
import type { Transform3D } from '../../../../godot/math/transform3d';
import type { ProcessMaterialSource } from '../../../shared/gpuparticles/processMaterial';
import { useSettledParticles } from '../../../shared/gpuparticles/useSettledParticles';
import { ParticleDraws } from './ParticleDraws';
import { useEmitterCollisions } from './useEmitterCollisions';
import { useParticleTrailPoses } from './useTrailBindPoses';
import type { GPUParticles3DProperties } from './types';

interface ParticleEmitterProps {
  instance: CulledInstance;
  properties: GPUParticles3DProperties;
  process: ProcessMaterialSource;
  emissionTransform: Transform3D;
}

export function ParticleEmitter({ properties, process, emissionTransform, instance }: ParticleEmitterProps) {
  const { emitter, trailLifetime, subEmitter, layers, castShadow } = properties;
  const scene = useThree((state) => state.scene);
  const view = useMemo(() => new ParticleView(), []);
  const draw = useRef<THREE.Group>(null);
  const source = useOptionalHierarchy()?.sceneGraph;
  const { emitting } = emitter;
  useLayoutEffect(() => view.resetRequests(), [view, source]);
  // Observe after the instance's visibility range and occlusion culls have registered.
  useEffect(
    () => observeSpatialEmitter(scene, { view, draw, instance, layers, castShadow, emitting }),
    [scene, view, instance, layers, castShadow, emitting]
  );
  const bindPoses = useParticleTrailPoses(properties);
  const sections = bindPoses?.length;
  const trail = useMemo(
    () => (sections === undefined ? null : { sections, lifetime: trailLifetime }),
    [sections, trailLifetime]
  );
  const collisions = useEmitterCollisions(properties, emissionTransform);
  const { settled, textureSlots } = useSettledParticles({
    type: 'GPUParticles3D',
    view,
    process,
    emitter,
    emissionTransform,
    trail,
    collisions,
    subEmitter,
  });

  // A pose held while a section edit settles has the old sections, which these bind poses do not fit.
  const isDrawable = settled !== null && settled.pose.trail?.sections === sections;
  return (
    <>
      {isDrawable && (
        <ParticleDraws
          draw={draw}
          properties={properties}
          live={settled}
          emissionTransform={emissionTransform}
          bindPoses={bindPoses}
        />
      )}
      {textureSlots}
    </>
  );
}
