/**
 * The Occluder3D kind: an occluder from any origin, as the shape `occluderAabb` measures. Any other
 * class is refused, as the `occluder` slot of Godot refuses it.
 */

import {
  BOX_OCCLUDER_3D_DEFAULT_SIZE,
  QUAD_OCCLUDER_3D_DEFAULT_SIZE,
  SPHERE_OCCLUDER_3D_DEFAULT_RADIUS,
  type OccluderShape,
} from '../../../godot/scene/occluder.js';
import { floatOr, packedOr, vec2Or, vec3Or } from '../../../parser/valueParsers';
import type { ResourceKind } from '../../../resources/reading';
import {
  NO_FLOATS,
  parsePackedInt32Array,
  parsePackedVector2Array,
  parsePackedVector3Array,
  vector2Elements,
} from '../../../resources/shapes/packedArray';

type Properties = Readonly<Record<string, string>>;

const DECODERS: Readonly<Record<string, (data: Properties) => OccluderShape>> = {
  BoxOccluder3D: (data) => ({
    kind: 'box',
    size: vec3Or(data.size, BOX_OCCLUDER_3D_DEFAULT_SIZE, 'BoxOccluder3D size'),
  }),
  QuadOccluder3D: (data) => ({
    kind: 'quad',
    size: vec2Or(data.size, QUAD_OCCLUDER_3D_DEFAULT_SIZE, 'QuadOccluder3D size'),
  }),
  SphereOccluder3D: (data) => ({
    kind: 'sphere',
    radius: floatOr(data.radius, SPHERE_OCCLUDER_3D_DEFAULT_RADIUS, 'SphereOccluder3D radius'),
  }),
  PolygonOccluder3D: (data) => ({
    kind: 'polygon',
    polygon: vector2Elements(
      packedOr(data.polygon, parsePackedVector2Array, NO_FLOATS, 'PolygonOccluder3D polygon')
    ),
  }),
  ArrayOccluder3D: (data) => ({
    kind: 'array',
    vertices: packedOr(data.vertices, parsePackedVector3Array, NO_FLOATS, 'ArrayOccluder3D vertices'),
    indices: packedOr(data.indices, parsePackedInt32Array, [], 'ArrayOccluder3D indices'),
  }),
};

export const OCCLUDER_3D: ResourceKind<OccluderShape> = {
  name: 'Occluder3D',
  accepts: (type) => Object.hasOwn(DECODERS, type),
  decode: ({ type, properties }) => DECODERS[type]!(properties),
};
