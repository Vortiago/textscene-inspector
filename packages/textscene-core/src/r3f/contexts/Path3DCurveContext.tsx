import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { bakedCurve } from '../../resources/curves/curve3d/bakedCurve.js';
import { parentPathOf } from '../../utils/nodePath.js';
import type { BakedCurve3D } from '../../resources/curves/curve3d/bake';
import type { Curve3DData } from '../../resources/curves/curve3d/types';
import { useNodePath } from './NodePathContext.js';

const Path3DCurveContext = createContext<{ path: string; curve: Curve3DData } | null>(null);
Path3DCurveContext.displayName = 'Path3DCurveContext';

export function Path3DCurveProvider({
  value,
  children,
}: {
  value: Curve3DData | null;
  children?: ReactNode;
}) {
  const path = useNodePath();
  const parent = useMemo(() => (value && path ? { path, curve: value } : null), [value, path]);
  return <Path3DCurveContext.Provider value={parent}>{children}</Path3DCurveContext.Provider>;
}

export function useParentPath3DCurve(enabled = true): BakedCurve3D | null {
  const parent = useContext(Path3DCurveContext);
  const path = useNodePath();
  if (!enabled || !parent || !path || parent.path !== parentPathOf(path)) return null;
  return bakedCurve(parent.curve);
}
