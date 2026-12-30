import {
  EDITOR_GIZMO_BONE_AXIS_LENGTH,
  EDITOR_GIZMO_SKELETON_COLOR,
} from '../../../godot/editors/editorSettings.js';
import { SKELETON_3D_GIZMO_RING } from '../../../godot/editors/gizmoPlugins.js';
import { EDITOR_THEME_AXIS_COLORS } from '../../../godot/editors/themeClassic.js';
import { affineInverseTransform3D, type Transform3D } from '../../../godot/math/transform3d.js';
import {
  vector3Add,
  vector3CrossOf,
  vector3IsZero,
  vector3Length,
  vector3Scaled,
  vector3Sub,
  vector3Unit,
  VECTOR3_ZERO,
  type Vector3,
} from '../../../godot/math/vector.js';
import type { BonePoses } from './skeletonPose.js';

/** The segments of a skeleton gizmo at the bone rests, in skeleton space, two vertices for each. */
export interface BoneGizmoLines {
  /** Flat `[x0, y0, z0, x1, …]`. */
  positions: Float32Array;
  /** The flat sRGB colour of each vertex. */
  colors: Float32Array;
  /** The bone that moves each vertex. */
  bones: Uint16Array;
}

interface End {
  at: Vector3;
  bone: number;
}

interface Segment {
  from: End;
  to: End;
  color: { r: number; g: number; b: number };
}

/** @canonical The lines of a skeleton gizmo, or null where no bone has a child */
export function boneGizmoLines(rig: BonePoses['rig']): BoneGizmoLines | null {
  const segments: Segment[] = [];
  // Breadth first: a later line draws over an earlier one.
  const queue = rig.childrenOf(-1).slice();
  for (const parent of queue) {
    const children = rig.childrenOf(parent);
    children.forEach((child, index) => {
      const [parentRest, childRest] = [rig.globalRests[parent]!, rig.globalRests[child]!];
      const length = vector3Length(...components(vector3Sub(childRest.origin, parentRest.origin)));
      segments.push(...octahedron(parentRest, { at: childRest.origin, bone: child }, parent, length));
      segments.push(...axes(parentRest, parent, length));
      if (index === children.length - 1) segments.push(...axes(childRest, child, length));
    });
    queue.push(...children);
  }
  return segments.length ? toVertices(segments) : null;
}

const components = ({ x, y, z }: Vector3) => [x, y, z] as const;

function octahedron(rest: Transform3D, tip: End, parent: number, length: number): Segment[] {
  const base: End = { at: rest.origin, bone: parent };
  const ring = octahedronRing(rest, tip.at, length).map((at): End => ({ at, bone: parent }));
  const spokes = ring.flatMap((point) => [
    { from: base, to: point, color: EDITOR_GIZMO_SKELETON_COLOR },
    { from: point, to: tip, color: EDITOR_GIZMO_SKELETON_COLOR },
  ]);
  [ring[1], ring[2]] = [ring[2]!, ring[1]!];
  const edges = ring.map((from, i) => ({
    from,
    to: ring[(i + 1) % ring.length]!,
    color: EDITOR_GIZMO_SKELETON_COLOR,
  }));
  return [...spokes, ...edges];
}

/** Two opposite points for each basis row. */
function octahedronRing(rest: Transform3D, tip: Vector3, length: number): Vector3[] {
  const direction = vector3Unit(vector3Sub(tip, rest.origin));
  const { along, radius } = SKELETON_3D_GIZMO_RING;
  const centre = vector3Add(rest.origin, vector3Scaled(vector3Scaled(direction, length), along));
  let first: Vector3 = VECTOR3_ZERO;
  return [rest.basis_x, rest.basis_y, rest.basis_z].flatMap((row) => {
    let axis: Vector3;
    if (vector3IsZero(first)) {
      axis = first = vector3Unit(vector3CrossOf(direction, vector3CrossOf(direction, row)));
    } else {
      axis = vector3Unit(vector3CrossOf(direction, first));
    }
    const offset = vector3Scaled(vector3Scaled(axis, length), radius);
    return [vector3Add(centre, offset), vector3Sub(centre, offset)];
  });
}

function axes(rest: Transform3D, bone: number, length: number): Segment[] {
  const inverse = affineInverseTransform3D(rest);
  const from: End = { at: rest.origin, bone };
  return [inverse.basis_x, inverse.basis_y, inverse.basis_z].map((row, axis) => {
    const arm = vector3Scaled(vector3Scaled(vector3Unit(row), length), EDITOR_GIZMO_BONE_AXIS_LENGTH);
    return { from, to: { at: vector3Add(rest.origin, arm), bone }, color: EDITOR_THEME_AXIS_COLORS[axis]! };
  });
}

function toVertices(segments: readonly Segment[]): BoneGizmoLines {
  const vertices = segments.flatMap(({ from, to, color }) => [
    { ...from, color },
    { ...to, color },
  ]);
  return {
    positions: Float32Array.from(vertices.flatMap(({ at }) => components(at))),
    colors: Float32Array.from(vertices.flatMap(({ color }) => [color.r, color.g, color.b])),
    bones: Uint16Array.from(vertices, ({ bone }) => bone),
  };
}
