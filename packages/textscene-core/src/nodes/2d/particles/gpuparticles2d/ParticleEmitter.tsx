import { useLayoutEffect, useMemo } from 'react';
import type * as THREE from 'three';
import type { Transform3D } from '../../../../godot/math/transform3d';
import { GpuTransformAlign } from '../../../../godot/scene/particles3d';
import type { CanvasItemMaterialProperties } from '../../../../resources/materials/canvasitemmaterial/types';
import type { CanvasSurface } from '../../../../r3f/canvasMesh/canvasSurface';
import { particleCommands, type CanvasShaderCommand } from '../../../../r3f/canvasShader/canvasCommands';
import { canvasInstancesGeometry } from '../../../../r3f/meshes/canvasMeshInstances';
import { particlesFlipbook } from '../../../../r3f/particlesFlipbook';
import { useDisposeOnRelease } from '../../../../r3f/useDisposeOnRelease';
import { particleCollisionsOf } from '../../../../shaders/particles/particleCollisions';
import { copyInstances } from '../../../shared/gpuparticles/instanceCopy';
import type { ProcessMaterialSource } from '../../../shared/gpuparticles/processMaterial';
import { useSettledParticles } from '../../../shared/gpuparticles/useSettledParticles';
import { particleQuad, particleQuadSize } from '../../../shared/particles2d/particleQuad';
import { canvasParticles } from './canvasParticles';
import type { DrawnParticles } from './drawnParticles';
import { canvasTrailsGeometry, trailRibbon } from './trailRibbon';
import type { GPUParticles2DProperties } from './types';

interface ParticleSettleProps {
  properties: GPUParticles2DProperties;
  process: ProcessMaterialSource;
  emissionTransform: Transform3D;
  /** Takes the copied rows once they settle, and null when they go. Keep it stable. */
  onCopies: (copies: Float32Array | null) => void;
}

/** Settles the particles and hands their copy to the caller, which draws it through its canvas item. */
export function ParticleSettle({ properties, process, emissionTransform, onCopies }: ParticleSettleProps) {
  const { emitter, drawOrder, trailEnabled, trailSections, trailLifetime, collisionBaseSize, subEmitter } =
    properties;
  const { localCoords } = emitter;
  const trail = useMemo(
    () => (trailEnabled ? { sections: trailSections + 1, lifetime: trailLifetime } : null),
    [trailEnabled, trailSections, trailLifetime]
  );
  // A 2D emitter pairs with no attractor or 3D collider: only the canvas SDF collides in 2D.
  const collisions = useMemo(
    () =>
      particleCollisionsOf<THREE.Texture | null>({ localCoords, emissionTransform, collisionBaseSize }, []),
    [localCoords, emissionTransform, collisionBaseSize]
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
  const copies = useMemo(
    () =>
      settled &&
      copyInstances(settled, {
        amount: emitter.amount,
        drawOrder,
        // `set_trail_enabled` aligns a trail to its velocity (`gpu_particles_2d.cpp:184`).
        transformAlign: trailEnabled ? GpuTransformAlign.Y_TO_VELOCITY : GpuTransformAlign.DISABLED,
        localCoords,
        emissionTransform,
        view: null,
      }),
    [settled, emitter.amount, drawOrder, trailEnabled, localCoords, emissionTransform]
  );
  useLayoutEffect(() => onCopies(copies), [copies, onCopies]);
  useLayoutEffect(() => () => onCopies(null), [onCopies]);
  return textureSlots;
}

/** The merged geometry of every particle, a quad or a ribbon each, in the flipbook cell of its custom z. */
export function useParticleSurfaces(
  { copies, size, trail }: DrawnParticles,
  material: CanvasItemMaterialProperties | null
): readonly CanvasSurface[] | null {
  const flipbook = useMemo(() => particlesFlipbook(material), [material]);
  const [width, height] = particleQuadSize(size);
  const geometry = useMemo(() => {
    if (copies.length === 0) return null;
    if (!trail)
      return canvasInstancesGeometry(particleQuad(width, height), canvasParticles(copies), flipbook);
    const ribbon = trailRibbon(width, trail.sections, trail.subdivisions);
    return canvasTrailsGeometry(ribbon, copies, trail.sections + 1, flipbook);
  }, [copies, width, height, trail, flipbook]);
  useDisposeOnRelease(geometry);
  return useMemo(() => geometry && [{ geometry, vertexColors: 'instance' as const }], [geometry]);
}

/** `canvas_item_add_particles` with the quad or the trail ribbon (`gpu_particles_2d.cpp:605-728`). */
export function particleShadedCommands({ copies, size, trail }: DrawnParticles): CanvasShaderCommand[] {
  const [width, height] = particleQuadSize(size);
  const rows = canvasParticles(copies);
  if (!trail) return particleCommands(particleQuad(width, height), rows, 1);
  return particleCommands(trailRibbon(width, trail.sections, trail.subdivisions), rows, trail.sections + 1);
}
