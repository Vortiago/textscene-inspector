import { useLayoutEffect, useMemo, type RefObject } from 'react';
import { useThree } from '@react-three/fiber';
import { observeCanvasEmitter, ParticleView } from '../../../shared/gpuparticles/particleView';
import type * as THREE from 'three';
import type { Transform3D } from '../../../../godot/math/transform3d';
import { gpuParticles2DCollisionSize } from '../../../../godot/scene/particles2d';
import { GpuTransformAlign } from '../../../../godot/scene/particles3d';
import type { ImageSize } from '../../../../resources/formats/image/imagePixels';
import type { CanvasItemMaterialProperties } from '../../../../resources/materials/canvasitemmaterial/types';
import type { CanvasSurface } from '../../../../r3f/canvasMesh/canvasSurface';
import { MergedCanvasInstances } from '../../../../r3f/meshes/canvasMeshInstances';
import { particlesFlipbook } from '../../../../r3f/particlesFlipbook';
import { particleCollisionsOf } from '../../../../shaders/particles/particleCollisions';
import { prepareCopy, type PreparedCopy } from '../../../shared/gpuparticles/instanceCopy';
import { PoseCopy, useCopiedPose } from '../../../shared/gpuparticles/poseCopy';
import { useLiveCanvasSurfaces } from '../../../shared/particles2d/liveCanvasParticles';
import { PARTICLE_INSTANCE_FLOATS } from '../../../../godot/scene/cpuParticles.js';
import type { ProcessMaterialSource } from '../../../shared/gpuparticles/processMaterial';
import { useSettledParticles, type LiveGpuPose } from '../../../shared/gpuparticles/useSettledParticles';
import { particleQuad, particleQuadSize } from '../../../shared/particles2d/particleQuad';
import {
  trailBindPoses,
  type DrawnParticles,
  type ParticleCopies,
  type ParticleMesh,
} from './drawnParticles';
import { CanvasTrails, trailRibbon } from './trailRibbon';
import type { GPUParticles2DProperties } from './types';

interface ParticleSettleProps {
  anchor: THREE.Group;
  draw: RefObject<THREE.Group | null>;
  properties: GPUParticles2DProperties;
  process: ProcessMaterialSource;
  emissionTransform: Transform3D;
  textureSize: ImageSize | undefined;
  /** Takes the copied rows once they settle, and null when they go. Keep it stable. */
  onCopies: (copies: ParticleCopies | null) => void;
}

/** Settles the particles and hands their copy to the caller, which draws it through its canvas item. */
export function ParticleSettle({
  anchor,
  draw,
  properties,
  process,
  emissionTransform,
  textureSize,
  onCopies,
}: ParticleSettleProps) {
  const { emitter, drawOrder, trailEnabled, trailSections, trailLifetime, collisionBaseSize, subEmitter } =
    properties;
  const { localCoords } = emitter;
  const scene = useThree((state) => state.scene);
  const view = useMemo(() => new ParticleView(), []);
  const { visibilityRect } = properties;
  useLayoutEffect(
    () => observeCanvasEmitter(scene, view, draw, visibilityRect, anchor),
    [scene, view, draw, visibilityRect, anchor]
  );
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
    view,
    process,
    emitter,
    emissionTransform,
    trail,
    collisions,
    subEmitter,
  });
  const copy = useMemo(
    () =>
      prepareCopy({
        amount: emitter.amount,
        drawOrder,
        // `set_trail_enabled` aligns a trail to its velocity (`gpu_particles_2d.cpp:184`).
        transformAlign: trailEnabled ? GpuTransformAlign.Y_TO_VELOCITY : GpuTransformAlign.DISABLED,
        localCoords,
        emissionTransform,
        view: null,
      }),
    [emitter.amount, drawOrder, trailEnabled, localCoords, emissionTransform]
  );
  useLayoutEffect(() => {
    if (!settled) onCopies(null);
  }, [settled, onCopies]);
  return (
    <>
      {settled && <ParticleCopy live={settled} copy={copy} onCopies={onCopies} />}
      {textureSlots}
    </>
  );
}

/** Copies each new pose into rows of the whole amount, and hands the rows to the caller once. */
function ParticleCopy({
  live,
  copy,
  onCopies,
}: {
  live: LiveGpuPose;
  copy: PreparedCopy;
  onCopies: (copies: ParticleCopies | null) => void;
}) {
  // The rows of the settle that ran, which can lag a trail edit by one settle.
  const trailSize = live.pose.trail?.sections ?? 1;
  const pose = useCopiedPose(live, copy, trailSize);
  const copies = useMemo(() => ({ rows: pose.rows, trailSize }), [pose.rows, trailSize]);
  useLayoutEffect(() => {
    onCopies(copies);
    return () => onCopies(null);
  }, [copies, onCopies]);
  return <PoseCopy pose={pose} />;
}

/** The merged geometry of every particle, a quad or a ribbon each, in the flipbook cell of its custom z. */
export function useParticleSurfaces(
  { rows, mesh }: DrawnParticles,
  material: CanvasItemMaterialProperties | null
): readonly CanvasSurface[] | null {
  const flipbook = useMemo(() => particlesFlipbook(material), [material]);
  const drawn = useMemo(() => {
    const particles = rows.rows.length / (PARTICLE_INSTANCE_FLOATS * mesh.trailSize);
    if (mesh.trailSize === 1) return new MergedCanvasInstances(mesh.geometry, particles, true, flipbook);
    return new CanvasTrails(mesh.geometry, particles, mesh.trailSize, flipbook);
  }, [rows, mesh, flipbook]);
  const surfaces = useLiveCanvasSurfaces(rows, drawn);
  return rows.rows.length === 0 ? null : surfaces;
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
