import { decodedResource } from '../../reading/decodedResource.testkit';
import { CURVE_3D } from './decode';

export function bankedCurve(properties: Record<string, string> = {}) {
  return decodedResource(CURVE_3D, {
    _data:
      '{"points": PackedVector3Array(0,0,0, 0,0.5,-1, -1.5,0,1, -1,0,0, 1,0,0, 0,0.5,-1, 0,0.5,-1, 0,0,0, 1.5,0,1), "tilts": PackedFloat32Array(0, 0.7, 0)}',
    ...properties,
  })!;
}
