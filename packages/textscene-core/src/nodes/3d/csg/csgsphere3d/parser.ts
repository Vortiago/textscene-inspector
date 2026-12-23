/** CSGSphere3D parser - parses CSGSphere3D nodes from TSCN. */

import type { ParsedHeading } from '../../../../parser/utils';
import type { CSGSphere3DProperties } from './types';
import { parseGeometryInstance3D } from '../../geometryinstance3d/parser';
import { finishCsgParse } from '../sharedParser';
import { boolOr, settableRealOr } from '../../../../parser/valueParsers';
import { flooredCount } from '../../../../resources/meshes/meshCounts';

/** Godot CSGSphere3D defaults. */
const DEFAULTS = {
  radius: 0.5,
  radialSegments: 12,
  rings: 6,
  smoothFaces: true,
  flipFaces: false,
} as const;

export function parseCSGSphere3D(
  heading: ParsedHeading,
  properties: Record<string, string>
): CSGSphere3DProperties {
  const geometry = parseGeometryInstance3D(heading, properties);

  const result: CSGSphere3DProperties = {
    ...geometry,
    // csg_shape.cpp:1478, :1489, :1499
    radius: settableRealOr(
      properties.radius,
      DEFAULTS.radius,
      { min: { at: 0, exclusive: true } },
      'CSGSphere3D radius'
    ),
    radialSegments: flooredCount(
      properties.radial_segments,
      4,
      DEFAULTS.radialSegments,
      'CSGSphere3D radial_segments'
    ),
    rings: flooredCount(properties.rings, 1, DEFAULTS.rings, 'CSGSphere3D rings'),
    smoothFaces: boolOr(properties.smooth_faces, DEFAULTS.smoothFaces, 'CSGSphere3D smooth_faces'),
    flipFaces: boolOr(properties.flip_faces, DEFAULTS.flipFaces, 'CSGSphere3D flip_faces'),
  };

  finishCsgParse(result, properties);

  return result;
}
