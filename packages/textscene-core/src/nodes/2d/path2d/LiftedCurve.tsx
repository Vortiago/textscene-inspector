import type { ReactNode } from 'react';
import { NodePathProvider } from '../../../r3f/contexts/NodePathContext';
import { Path2DCurveProvider } from '../../../r3f/contexts/Path2DCurveContext';
import { useSceneResources } from '../../../r3f/SceneResourcesContext';
import { scopeOf, type LiveNode } from '../../../resources/liveNode';
import { CURVE_2D } from '../../../resources/curves/curve2d';
import { useNodeReference, useReferencedResource } from '../../../resources/reading';
import { path2DSampler } from './sampler';
import type { Path2DProperties } from './types';

export function LiftedPath2DCurve({
  ancestors,
  path,
  children,
}: {
  ancestors: readonly LiveNode[];
  path: string;
  children: ReactNode;
}) {
  const ambientScope = useSceneResources();
  const scope = ancestors.reduce((inherited, node) => scopeOf(node, inherited), ambientScope);
  const parent = ancestors.at(-1)!;
  const reference = useNodeReference((parent.properties as Path2DProperties).curve, scope);
  const curve = useReferencedResource(reference, CURVE_2D).value;
  return (
    <NodePathProvider path={path}>
      <Path2DCurveProvider value={curve ? path2DSampler(curve) : null}>{children}</Path2DCurveProvider>
    </NodePathProvider>
  );
}
