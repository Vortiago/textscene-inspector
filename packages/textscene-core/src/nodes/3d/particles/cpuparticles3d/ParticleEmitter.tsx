import { useMemo, useState, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import type * as THREE from 'three';
import type { Aabb } from '../../../../godot/math/aabb';
import type { Vector3 } from '../../../../godot/math/vector';
import type { Transform3D } from '../../../../godot/math/transform3d';
import { CPUParticles3DDrawOrder } from '../../../../godot/scene/particles3d';
import { useSceneResources } from '../../../../r3f/SceneResourcesContext';
import { boxPlacement } from '../../../../r3f/visibilityRange/placements';
import { useGeometryInstance } from '../../../../r3f/visibilityRange/geometryInstance';
import { withFrameStep } from '../../../../r3f/frameProfile/frameProfile';
import { canvasShaderTime } from '../../../../r3f/shaderTime/canvasShaderTime';
import { useMeshAabb } from '../../meshinstance3d/meshAabb';
import { useParticleResources } from '../../../shared/cpuparticles/useParticleResources';
import { writeParticlesAabb } from './ownAabb';
import { ParticleMesh } from '../../../shared/particles3d/ParticleMesh';
import { POSE_WRITE_PRIORITY, type LiveRows } from '../../../shared/particles3d/liveRows';
import { CPU_PARTICLE_ROWS } from '../../../../godot/scene/multiMesh.js';
import { useCameraAxes } from '../../../shared/particles3d/useCameraAxes';
import {
  advanceParticles,
  particleRows,
  particlesInDrawOrder,
  settleParticles,
  writeParticleRows,
  type SettledParticles,
} from './simulate';
import type { CPUParticles3DProperties } from './types';

interface ParticleEmitterProps {
  properties: CPUParticles3DProperties;
  nodeRef: RefObject<THREE.Object3D | null>;
  emissionTransform: Transform3D;
}

/** The emitter's pose as it draws: a frame that steps it rewrites `drawn` and `box` in place. */
interface LivePose {
  readonly settled: SettledParticles;
  readonly properties: CPUParticles3DProperties;
  readonly viewAxis: Vector3 | null;
  readonly meshAabb: Aabb | null;
  /** The particles in index order, which `drawn` sorts when the draw order asks. */
  readonly rows: Float32Array;
  readonly drawn: LiveRows;
  /** Null while the mesh's box is unknown. */
  readonly box: Aabb | null;
  delta: number;
}

export function ParticleEmitter({ properties, nodeRef, emissionTransform }: ParticleEmitterProps) {
  const pools = useSceneResources();

  const resources = useParticleResources(properties.simulation);
  const settled = useMemo(
    () =>
      settleParticles({
        sim: properties.simulation,
        emission: properties.emission,
        ...resources,
        emissionTransform,
      }),
    [properties, resources, emissionTransform]
  );
  const viewAxis =
    useCameraAxes(properties.simulation.drawOrder === CPUParticles3DDrawOrder.VIEW_DEPTH)?.axis ?? null;
  const meshAabb = useMeshAabb(properties.mesh, pools);
  const pose = useMemo(
    () => livePose(settled, properties, viewAxis, meshAabb),
    [settled, properties, viewAxis, meshAabb]
  );
  const placement = useMemo(() => boxPlacement(nodeRef, pose.box), [nodeRef, pose]);
  useGeometryInstance(placement);

  // Godot draws no instance while the emitter is off (`cpu_particles_3d.cpp:1338`).
  if (!settled.state) return null;
  return (
    <>
      <PoseStepper pose={pose} />
      <ParticleMesh mesh={properties.mesh} buffer={pose.drawn} rows={CPU_PARTICLE_ROWS} />
    </>
  );
}

function livePose(
  settled: SettledParticles,
  properties: CPUParticles3DProperties,
  viewAxis: Vector3 | null,
  meshAabb: Aabb | null
): LivePose {
  const rows = particleRows(settled);
  const drawn = { rows: particlesInDrawOrder(settled, rows, viewAxis), version: 0 };
  const box = { position: { x: 0, y: 0, z: 0 }, size: { x: 0, y: 0, z: 0 } };
  const hasBox = writeParticlesAabb(box, properties, rows, meshAabb);
  return { settled, properties, viewAxis, meshAabb, rows, drawn, box: hasBox ? box : null, delta: 0 };
}

/** Steps the pose in each frame that moves `TIME` (cpu_particles_3d.cpp:691-713), before the mesh draws. */
function PoseStepper({ pose }: { pose: LivePose }) {
  const [current] = useState<{ pose: LivePose }>(() => ({ pose }));
  current.pose = pose;
  useFrame(({ gl }) => {
    const { step } = canvasShaderTime(gl);
    if (step <= 0) return;
    current.pose.delta = step;
    withFrameStep(gl, 'Particles', stepPose, current.pose);
  }, POSE_WRITE_PRIORITY);
  return null;
}

/** @perFrame */
function stepPose(pose: LivePose): void {
  const { settled, properties, viewAxis, meshAabb, rows, drawn, box } = pose;
  if (!advanceParticles(settled, pose.delta)) return;
  writeParticleRows(settled, rows);
  particlesInDrawOrder(settled, rows, viewAxis, drawn.rows);
  if (box) writeParticlesAabb(box, properties, rows, meshAabb);
  drawn.version++;
}
