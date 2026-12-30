import { perObject } from '@textscene/utils/perObject';
import type * as THREE from 'three';
import type { Rgba } from '../../../godot/math/math.js';
import { customDebugColour } from '../../../godot/scene/debugCustomColor.js';
import { DEBUG_PATHS_COLOR } from '../../../godot/scene/sceneTree.js';
import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import { Node3D } from '../../base/node3d/Component';
import { GizmoLine } from '../../../r3f/components/GizmoLine';
import { gizmoVertexAlpha } from '../../../r3f/gizmo/gizmoVariant';
import { PluginGizmo } from '../../../r3f/gizmo/PluginGizmo';
import { godotColorToLinear, useGodotLinearColor } from '../../../r3f/godotColor';
import { useGizmoState } from '../../../r3f/hooks/useGizmoState';
import { useLiveNodeResource } from '../../../r3f/useLiveNodeResource';
import { CURVE_3D, type Curve3DData } from '../../../resources/curves/curve3d';
import { bakedCurve } from '../../../resources/curves/curve3d/bakedCurve.js';
import { Path3DCurveProvider } from '../../../r3f/contexts/Path3DCurveContext';
import { pathGizmoSegments } from './pathGizmoSegments';
import type { Path3DProperties } from './types';

const PATH_COLOR = godotColorToLinear(DEBUG_PATHS_COLOR);

// Kept with the curve: a 10 km path takes 0.1 s, and the Gizmos toggle remounts the line.
const gizmoSegments = perObject((curve: Curve3DData) => pathGizmoSegments(bakedCurve(curve)));

export function Path3D({ node, children }: NodeComponentProps) {
  const props = node.properties as Path3DProperties;
  // The live files: the CSGPolygon3D pass reads the same curve, so the two share one load.
  const curve = useLiveNodeResource(props.curve, CURVE_3D);
  const customColor = customDebugColour(props.debug_custom_color);

  return (
    <Node3D node={node}>
      {curve.value &&
        (customColor ? (
          <CustomColorPathGizmo curve={curve.value} color={customColor} />
        ) : (
          <PluginGizmo drawnFor="every-node">
            <PathLines curve={curve.value} color={PATH_COLOR} opacity={DEBUG_PATHS_COLOR.a} />
          </PluginGizmo>
        ))}
      <Path3DCurveProvider value={curve.value}>{children}</Path3DCurveProvider>
    </Node3D>
  );
}

// path_3d_editor_plugin.cpp:318-327
function CustomColorPathGizmo({ curve, color }: { curve: Curve3DData; color: Rgba }) {
  const state = useGizmoState('every-node');
  const linear = useGodotLinearColor(color);
  if (state === 'hidden' || !(color.a > 0)) return null;
  return <PathLines curve={curve} color={linear} opacity={gizmoVertexAlpha(state, color.a)} />;
}

interface PathLinesProps {
  curve: Curve3DData;
  color: THREE.Color;
  opacity: number;
}

function PathLines({ curve, color, opacity }: PathLinesProps) {
  return <GizmoLine positions={gizmoSegments(curve)} color={color} opacity={opacity} />;
}
