import { useMemo } from 'react';
import type { Transform3D } from '../../../../godot/math/transform3d';
import { copyInstances, readsCamera } from '../../../shared/gpuparticles/instanceCopy';
import type { SettledGpuParticles } from '../../../shared/gpuparticles/settle';
import { PARTICLE_DRAW_USER_DATA } from '../../../../r3f/particleCollisions/particleDraw';
import { ParticleMesh } from '../../../shared/particles3d/ParticleMesh';
import { heldRows } from '../../../shared/particles3d/liveRows';
import { particleRows } from '../../../../godot/scene/multiMesh.js';
import { useCameraAxes } from '../../../shared/particles3d/useCameraAxes';
import type { GPUParticles3DProperties } from './types';

interface ParticleDrawsProps {
  properties: GPUParticles3DProperties;
  settled: SettledGpuParticles;
  emissionTransform: Transform3D;
  bindPoses?: readonly Transform3D[];
}

/** A GPU emitter's rows with no trail: one step and the particles bit (render_forward_clustered.cpp:4353). */
const PLAIN_ROWS = particleRows(1);

/** The draw passes over the settled particles, as the copy stage orders and aligns them. */
export function ParticleDraws({ properties, settled, emissionTransform, bindPoses }: ParticleDrawsProps) {
  const { emitter, drawPasses, drawOrder, transformAlign } = properties;
  const view = useCameraAxes(readsCamera(drawOrder, transformAlign));
  const buffer = useMemo(
    () =>
      copyInstances(settled, {
        amount: emitter.amount,
        drawOrder,
        transformAlign,
        localCoords: emitter.localCoords,
        emissionTransform,
        view,
        bindPoses,
      }),
    [settled, emitter, drawOrder, transformAlign, emissionTransform, view, bindPoses]
  );
  const live = useMemo(() => heldRows(buffer), [buffer]);
  // No live particle draws no pass: Godot draws an instance for none.
  if (buffer.length === 0) return null;
  return (
    <group userData={PARTICLE_DRAW_USER_DATA}>
      {drawPasses.map((mesh, pass) => (
        <ParticleMesh key={pass} mesh={mesh} buffer={live} sections={bindPoses?.length} rows={PLAIN_ROWS} />
      ))}
    </group>
  );
}
