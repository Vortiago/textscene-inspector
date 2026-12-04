import { perObject } from '@textscene/utils/perObject';
import { tessellateCurve2D, type Curve2DControlPoint } from '../../../resources/curves/curve2d';

/** @canonical The sampled polyline a Path2D and its direct followers share. */
export const path2DSampler = perObject((points: Curve2DControlPoint[]) =>
  points.length >= 2 ? tessellateCurve2D(points) : null
);
