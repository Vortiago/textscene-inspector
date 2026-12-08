import { bakedCurve } from '../../resources/curves/curve3d/bakedCurve.js';
import type { BakedCurve3D } from '../../resources/curves/curve3d/bake';
import type { Curve3DData } from '../../resources/curves/curve3d/types';
import { createParentPathCurveContext } from './parentPathCurve.js';

const { Provider: Path3DCurveProvider, useParentCurve } =
  createParentPathCurveContext<Curve3DData>('Path3DCurveContext');
export { Path3DCurveProvider };

export function useParentPath3DCurve(enabled = true): BakedCurve3D | null {
  const curve = useParentCurve(enabled);
  return curve ? bakedCurve(curve) : null;
}
