import type { Curve2DSampler } from '../../resources/curves/curve2d';
import { createParentPathCurveContext } from './parentPathCurve.js';

// The follower binds on enter-tree (path_2d.cpp:347).
export const { Provider: Path2DCurveProvider, useParentCurve: useParentPath2DCurve } =
  createParentPathCurveContext<Curve2DSampler>('Path2DCurveContext');
