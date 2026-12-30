/**
 * A line gizmo: a BufferGeometry from flat `positions` and optional `colors`, drawn as an unlit
 * transparent `<lineSegments>` over the scene. A Godot gizmo-plugin gizmo mounts it inside a
 * `PluginGizmo`, which gives it the look of its node. R3F does not dispose an attached geometry, so
 * the gizmo disposes it on rebuild.
 */

import { useMemo } from 'react';
import * as THREE from 'three';
import { FLOATS_PER_SEGMENT } from '../../godot/math/vector.js';
import { materialProgramInputs } from '../materialProgramInputs';
import { useDisposeOnRelease } from '../useDisposeOnRelease';
import { useGizmoLook } from '../gizmo/useGizmoLook';
import { GIZMO_RENDER_ORDER, GizmoGroup } from './GizmoGroup';
import { useKeptProgramsRef } from '../keptPrograms/keptPrograms';
import { finitePrimitives } from './finitePrimitives';

interface GizmoLineProps {
  /** Flat line-segment vertex positions `[x0,y0,z0, x1,y1,z1, …]`. */
  positions: Float32Array;
  /** Optional flat per-vertex RGB colours; when set, the material uses them. */
  colors?: Float32Array;
  /** Solid line colour, which multiplies `colors` when those are set. Defaults to white. */
  color?: THREE.ColorRepresentation;
  /** The opacity of the lines, from 0 to 1: the alpha of the colour a Godot gizmo material has. */
  opacity?: number;
  /** Added to the gizmo render order, so a line draws after another at a lesser value. Keep it below 1. */
  order?: number;
}

export function GizmoLine({
  positions: allPositions,
  colors: allColors,
  color: ownColor,
  opacity: ownOpacity = 1,
  order = 0,
}: GizmoLineProps) {
  const { color, opacity } = useGizmoLook(ownColor ?? 0xffffff, ownOpacity);
  const { positions, colors } = useMemo(
    () => finitePrimitives({ positions: allPositions, colors: allColors }, FLOATS_PER_SEGMENT),
    [allPositions, allColors]
  );
  const geometry = useMemo(() => {
    if (positions.length === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    if (colors) g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return g;
  }, [positions, colors]);
  useDisposeOnRelease(geometry);
  const hasColors = colors !== undefined;
  const keepPrograms = useKeptProgramsRef();
  // `vertexColors` is a program input (r187 `WebGLPrograms.js:319`), and a gizmo that
  // gains or loses its colour attribute would otherwise keep the first program.
  const program = useMemo(
    () =>
      materialProgramInputs({
        props: {
          color,
          opacity,
          vertexColors: hasColors,
          depthWrite: false,
          transparent: true,
        },
      }),
    [color, opacity, hasColors]
  );
  if (!geometry) return null;

  return (
    <GizmoGroup>
      <lineSegments renderOrder={GIZMO_RENDER_ORDER + order}>
        <primitive object={geometry} attach="geometry" />
        <lineBasicMaterial ref={keepPrograms} key={program.key} {...program.props} />
      </lineSegments>
    </GizmoGroup>
  );
}
