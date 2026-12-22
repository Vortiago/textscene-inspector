/** CSGTorus3D parser - parses CSGTorus3D nodes from TSCN. */

import { CSG_TORUS_3D_DEFAULTS } from '../../../../godot/scene/csgTorus3d.js';
import type { ParsedHeading } from '../../../../parser/utils';
import { parseGeometryInstance3D } from '../../geometryinstance3d/parser';
import { finishCsgParse } from '../sharedParser';
import { boolOr, floatOr, settableIntOr } from '../../../../parser/valueParsers';
import type { CSGTorus3DProperties } from './types';

export function parseCSGTorus3D(
  heading: ParsedHeading,
  properties: Record<string, string>
): CSGTorus3DProperties {
  const geometry = parseGeometryInstance3D(heading, properties);

  const result: CSGTorus3DProperties = {
    ...geometry,
    innerRadius: floatOr(
      properties.inner_radius,
      CSG_TORUS_3D_DEFAULTS.innerRadius,
      'CSGTorus3D inner_radius'
    ),
    outerRadius: floatOr(
      properties.outer_radius,
      CSG_TORUS_3D_DEFAULTS.outerRadius,
      'CSGTorus3D outer_radius'
    ),
    // csg_shape.cpp:2101 and :2112
    sides: settableIntOr(properties.sides, CSG_TORUS_3D_DEFAULTS.sides, { min: 3 }, 'CSGTorus3D sides'),
    ringSides: settableIntOr(
      properties.ring_sides,
      CSG_TORUS_3D_DEFAULTS.ringSides,
      { min: 3 },
      'CSGTorus3D ring_sides'
    ),
    smoothFaces: boolOr(
      properties.smooth_faces,
      CSG_TORUS_3D_DEFAULTS.smoothFaces,
      'CSGTorus3D smooth_faces'
    ),
    flipFaces: boolOr(properties.flip_faces, CSG_TORUS_3D_DEFAULTS.flipFaces, 'CSGTorus3D flip_faces'),
  };

  finishCsgParse(result, properties);

  return result;
}
