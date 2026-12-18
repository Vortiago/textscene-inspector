import { useMemo } from 'react';
import type { Transform3D } from '../../../../godot/math/transform3d';
import type { ProcessMaterialSource } from '../../../shared/gpuparticles/processMaterial';
import { useSettledParticles } from '../../../shared/gpuparticles/useSettledParticles';
import { ParticleDraws } from './ParticleDraws';
import { useEmitterCollisions } from './useEmitterCollisions';
import { useParticleTrailPoses } from './useTrailBindPoses';
import type { GPUParticles3DProperties } from './types';

interface ParticleEmitterProps {
  properties: GPUParticles3DProperties;
  process: ProcessMaterialSource;
  emissionTransform: Transform3D;
}

export function ParticleEmitter({ properties, process, emissionTransform }: ParticleEmitterProps) {
  const { emitter, trailLifetime, subEmitter } = properties;
  const bindPoses = useParticleTrailPoses(properties);
  const sections = bindPoses?.length;
  const trail = useMemo(
    () => (sections === undefined ? null : { sections, lifetime: trailLifetime }),
    [sections, trailLifetime]
  );
  const collisions = useEmitterCollisions(properties, emissionTransform);
  const { settled, textureSlots } = useSettledParticles({
    type: 'GPUParticles3D',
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
