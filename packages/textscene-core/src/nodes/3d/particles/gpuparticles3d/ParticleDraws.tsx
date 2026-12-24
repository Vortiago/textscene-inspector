import { useMemo, type RefObject } from 'react';
import type { Group } from 'three';
import type { Transform3D } from '../../../../godot/math/transform3d';
import { prepareCopy, readsCamera } from '../../../shared/gpuparticles/instanceCopy';
import { PoseCopy, useCopiedPose } from '../../../shared/gpuparticles/poseCopy';
import type { LiveGpuPose } from '../../../shared/gpuparticles/useSettledParticles';
import { PARTICLE_DRAW_USER_DATA } from '../../../../r3f/particleCollisions/particleDraw';
import { ParticleMesh } from '../../../shared/particles3d/ParticleMesh';
import { particleRows } from '../../../../godot/scene/multiMesh.js';
import { useCameraAxes } from '../../../shared/particles3d/useCameraAxes';
import type { GPUParticles3DProperties } from './types';

interface ParticleDrawsProps {
  draw: RefObject<Group | null>;
  properties: GPUParticles3DProperties;
  live: LiveGpuPose;
  emissionTransform: Transform3D;
  bindPoses?: readonly Transform3D[];
}

/** A GPU emitter's rows with no trail: one step and the particles bit (render_forward_clustered.cpp:4353). */
const PLAIN_ROWS = particleRows(1);

/** The draw passes over the live particles, as the copy stage orders and aligns them. */
export function ParticleDraws({ properties, live, emissionTransform, bindPoses, draw }: ParticleDrawsProps) {
  const { emitter, drawPasses, drawOrder, transformAlign } = properties;
  const { amount, localCoords } = emitter;
  const view = useCameraAxes(readsCamera(drawOrder, transformAlign), draw);
  const copy = useMemo(
    () => prepareCopy({ amount, drawOrder, transformAlign, localCoords, emissionTransform, view, bindPoses }),
    [amount, drawOrder, transformAlign, localCoords, emissionTransform, view, bindPoses]
  );
  const pose = useCopiedPose(live, copy, bindPoses?.length ?? 1);
  return (
    <group ref={draw} userData={PARTICLE_DRAW_USER_DATA}>
      <PoseCopy pose={pose} />
      {drawPasses.map((mesh, pass) => (
        <ParticleMesh
          key={pass}
          pass={pass}
          mesh={mesh}
          buffer={pose.rows}
          sections={bindPoses?.length}
          rows={PLAIN_ROWS}
        />
      ))}
    </group>
  );
}
