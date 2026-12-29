/**
 * Places a PathFollow2D's children on the parent Path2D's curve, overriding the
 * authored position as Godot does. With no curve in scope it keeps its authored
 * Node2D transform (ADR-0008). A dot marks the point while the node is selected: a previewer
 * addition, since Godot draws no gizmo for a PathFollow2D (ADR-0056).
 */

import { useMemo } from 'react';
import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import { Node2D } from '../../base/node2d/Component';
import { GizmoLine } from '../../../r3f/components/GizmoLine';
import { useGizmoDrawn } from '../../../r3f/hooks/useGizmoState';
import { useParentPath2DCurve } from '../../../r3f/contexts/Path2DCurveContext';
import { node2dGroupProps } from '../../../r3f/node2dTransform';
import { canvasItemUserData } from '../../../r3f/snappedCanvasTransform';
import { Node2DGroup } from '../../../r3f/node2dGroup';
import { node2dZStep, useCanvasKeyOfNode } from '../../../r3f/canvasItemState';
import { CanvasParentProvider, useDrawnCanvasItem } from '../../../r3f/canvasItemPass/inheritedCanvasState';
import { useNodePath } from '../../../r3f/contexts/NodePathContext';
import { useSceneResources } from '../../../r3f/SceneResourcesContext';
import type { PathFollow2DProperties } from './types';
import { followPose } from './followPose';

/** Godot editor path-follow handle color (orange). */
const FOLLOW_COLOR = 0xffa733;

// A small diamond marker (radius 6 px) at the follow point.
const FOLLOW_DOT_POSITIONS = new Float32Array([
  -6, 0, 0, 0, -6, 0, 0, -6, 0, 6, 0, 0, 6, 0, 0, 0, 6, 0, 0, 6, 0, -6, 0, 0,
]);

export function PathFollow2D({ node, children }: NodeComponentProps) {
  const props = node.properties as PathFollow2DProperties;
  const sampler = useParentPath2DCurve();
  const gizmoVisible = useGizmoDrawn('selected-only');

  const path = useNodePath();
  const { handedDown } = useDrawnCanvasItem(node, path, useSceneResources());

  const followTransform = useMemo(() => {
    const pose = followPose(sampler, props);
    return pose && node2dGroupProps({ ...pose, scale: props.scale, skew: props.skew });
  }, [sampler, props]);

  const dot = gizmoVisible ? <FollowDot /> : null;
  const renderOrder = useCanvasKeyOfNode(node, node2dZStep(props));

  // No curve in scope → behave like a plain Node2D at the authored transform.
  if (!followTransform) {
    return (
      <Node2D node={node}>
        {dot}
        {children}
      </Node2D>
    );
  }

  return (
    // This group replaces `<Node2D>`'s, so it carries the canvas draw-order key
    // `<CanvasItem2D>` would have set. three reads a drawn object's place from its
    // nearest enclosing group, and a bare one sinks the dot behind the canvas.
    <Node2DGroup
      name={node.name}
      {...followTransform}
      visible={props.visible !== false}
      renderOrder={renderOrder}
      userData={canvasItemUserData(node)}
    >
      {dot}
      <CanvasParentProvider value={handedDown}>{children}</CanvasParentProvider>
    </Node2DGroup>
  );
}

function FollowDot() {
  return <GizmoLine positions={FOLLOW_DOT_POSITIONS} color={FOLLOW_COLOR} />;
}
