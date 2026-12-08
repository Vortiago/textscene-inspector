/**
 * The editor gizmos that GPUParticles3D and CPUParticles3D share: the box around the emitter, and
 * the lines of its emission shape. Each Component mounts them in a `PluginGizmo`.
 */

import { useMemo } from 'react';
import type { Aabb } from '../../../../godot/math/aabb';
import { AabbAxesGizmo } from '../../../../r3f/components/AabbAxesGizmo';
import { AabbGizmo } from '../../../../r3f/components/AabbGizmo';
import { GizmoLine } from '../../../../r3f/components/GizmoLine';
import { useGodotLinearColor } from '../../../../r3f/godotColor';
import type { ParticleEmission } from '../../../../resources/materials/particleprocessmaterial/types';
import { emissionShapeLines } from './emissionShapeLines';
import { CPU_PARTICLES_3D_GIZMO_SOLID_BOX_ALPHA } from '../../../../godot/editors/cpuParticles3dGizmoPlugin.js';

/** `editors/3d_gizmos/gizmo_colors/particles` (`editor_settings.cpp:886`), which both box gizmos draw in. */
const BOX_COLOR = Object.freeze({ r: 0.8, g: 0.7, b: 0.4 });

/** `editors/3d_gizmos/gizmo_colors/particles_emission_shape` (`particles_3d_emission_shape_gizmo_plugin.cpp:46`). */
const EMISSION_SHAPE_COLOR = Object.freeze({ r: 0.5, g: 0.7, b: 1 });

/** The 12 edges of the box (`gpu_particles_3d_gizmo_plugin.cpp:67-80`). */
export function ParticlesBoxGizmo({ box }: { box: Aabb }) {
  return <AabbGizmo aabb={box} color={BOX_COLOR} />;
}

/**
 * The 12 edges of the box and the three unit axes from its centre (`cpu_particles_3d_gizmo_plugin.cpp:67-98`),
 * and the faint fill of a selected box (`:100-103`).
 */
export function CPUParticlesBoxGizmo({ box }: { box: Aabb }) {
  return <AabbAxesGizmo aabb={box} color={BOX_COLOR} solidAlpha={CPU_PARTICLES_3D_GIZMO_SOLID_BOX_ALPHA} />;
}

export function EmissionShapeGizmo({ emission }: { emission: ParticleEmission }) {
  const positions = useMemo(() => new Float32Array(emissionShapeLines(emission)), [emission]);
  return <GizmoLine positions={positions} color={useGodotLinearColor(EMISSION_SHAPE_COLOR)} />;
}
