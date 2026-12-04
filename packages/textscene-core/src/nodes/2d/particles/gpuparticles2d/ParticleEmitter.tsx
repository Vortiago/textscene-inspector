import { useLayoutEffect, useMemo } from 'react';
import type * as THREE from 'three';
import type { Transform3D } from '../../../../godot/math/transform3d';
import { gpuParticles2DCollisionSize } from '../../../../godot/scene/particles2d';
import { GpuTransformAlign } from '../../../../godot/scene/particles3d';
import type { ImageSize } from '../../../../resources/formats/image/imagePixels';
import type { CanvasItemMaterialProperties } from '../../../../resources/materials/canvasitemmaterial/types';
import type { CanvasSurface } from '../../../../r3f/canvasMesh/canvasSurface';
import { canvasInstancesGeometry } from '../../../../r3f/meshes/canvasMeshInstances';
import { particlesFlipbook } from '../../../../r3f/particlesFlipbook';
import { useDisposeOnRelease } from '../../../../r3f/useDisposeOnRelease';
import { particleCollisionsOf } from '../../../../shaders/particles/particleCollisions';
import { copyInstances } from '../../../shared/gpuparticles/instanceCopy';
import type { ProcessMaterialSource } from '../../../shared/gpuparticles/processMaterial';
import { useSettledParticles } from '../../../shared/gpuparticles/useSettledParticles';
import { particleQuad, particleQuadSize } from '../../../shared/particles2d/particleQuad';
import {
  trailBindPoses,
  type DrawnParticles,
  type ParticleCopies,
  type ParticleMesh,
} from './drawnParticles';
import { canvasParticles } from './canvasParticles';
import { canvasTrailsGeometry, trailRibbon } from './trailRibbon';
import type { GPUParticles2DProperties } from './types';

interface ParticleSettleProps {
  properties: GPUParticles2DProperties;
  process: ProcessMaterialSource;
  emissionTransform: Transform3D;
  textureSize: ImageSize | undefined;
  /** Takes the copied rows once they settle, and null when they go. Keep it stable. */
  onCopies: (copies: ParticleCopies | null) => void;
}

/** Settles the particles and hands their copy to the caller, which draws it through its canvas item. */
export function ParticleSettle({
  properties,
  process,
  emissionTransform,
  textureSize,
  onCopies,
}: ParticleSettleProps) {
  const { emitter, drawOrder, trailEnabled, trailSections, trailLifetime, collisionBaseSize, subEmitter } =
    properties;
  const { localCoords } = emitter;
  const trail = useMemo(
    () => (trailEnabled ? { sections: trailBindPoses(trailSections), lifetime: trailLifetime } : null),
    [trailEnabled, trailSections, trailLifetime]
  );
  // A 2D emitter pairs with no attractor or 3D collider: only the canvas SDF collides in 2D.
  const collisionSize = gpuParticles2DCollisionSize(collisionBaseSize, textureSize);
  const collisions = useMemo(
    () =>
      particleCollisionsOf<THREE.Texture | null>(
        { localCoords, emissionTransform, collisionBaseSize: collisionSize },
        []
      ),
    [localCoords, emissionTransform, collisionSize]
  );
  const { settled, textureSlots } = useSettledParticles({
    type: 'GPUParticles2D',
    process,
    emitter,
    emissionTransform,
    trail,
    collisions,
    subEmitter,
  });
  const copies = useMemo(() => {
    if (!settled) return null;
    const rows = copyInstances(settled, {
      amount: emitter.amount,
      drawOrder,
      // `set_trail_enabled` aligns a trail to its velocity (`gpu_particles_2d.cpp:184`).
      transformAlign: trailEnabled ? GpuTransformAlign.Y_TO_VELOCITY : GpuTransformAlign.DISABLED,
      localCoords,
      emissionTransform,
      view: null,
    });
    // The rows of the settle that ran, which can lag a trail edit by one settle.
    return { copies: rows, instances: canvasParticles(rows), trailSize: settled.trail?.sections ?? 1 };
  }, [settled, emitter.amount, drawOrder, trailEnabled, localCoords, emissionTransform]);
  useLayoutEffect(() => {
    onCopies(copies);
    return () => onCopies(null);
  }, [copies, onCopies]);
  return textureSlots;
}

/** The merged geometry of every particle, a quad or a ribbon each, in the flipbook cell of its custom z. */
export function useParticleSurfaces(
  { copies, instances, mesh }: DrawnParticles,
  material: CanvasItemMaterialProperties | null
): readonly CanvasSurface[] | null {
  const flipbook = useMemo(() => particlesFlipbook(material), [material]);
  const geometry = useMemo(() => {
    if (copies.length === 0) return null;
    if (mesh.trailSize === 1) return canvasInstancesGeometry(mesh.geometry, instances, flipbook);
    return canvasTrailsGeometry(mesh.geometry, copies, mesh.trailSize, flipbook);
  }, [copies, instances, mesh, flipbook]);
  useDisposeOnRelease(geometry);
  return useMemo(() => geometry && [{ geometry, vertexColors: 'instance' as const }], [geometry]);
}

/** The quad, or the ribbon of a trail (`gpu_particles_2d.cpp:605-722`). The caller disposes it. */
export function particleMesh(
  size: ImageSize | undefined,
  trail: { readonly sections: number; readonly subdivisions: number } | null
): ParticleMesh {
  const [width, height] = particleQuadSize(size);
  if (!trail) return { geometry: particleQuad(width, height), trailSize: 1 };
  return {
    geometry: trailRibbon(width, trail.sections, trail.subdivisions),
    trailSize: trailBindPoses(trail.sections),
  };
}
