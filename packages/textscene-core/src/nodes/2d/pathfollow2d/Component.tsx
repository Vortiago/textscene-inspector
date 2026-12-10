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
import { node2dGroupProps, type Node2DGroupProps } from '../../../r3f/node2dTransform';
import { Node2DGroup } from '../../../r3f/node2dGroup';
import { node2dZStep, useCanvasKeyOfNode } from '../../../r3f/canvasItemState';
import { CanvasParentProvider, useDrawnCanvasItem } from '../../../r3f/canvasItemPass/inheritedCanvasState';
import { useNodePath } from '../../../r3f/contexts/NodePathContext';
import { useSceneResources } from '../../../r3f/SceneResourcesContext';
import type { Curve2DSample, Curve2DSampler } from '../../../resources/curves/curve2d';
import type { PathFollow2DProperties } from './types';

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

  const followTransform = useMemo(() => computeFollowTransform(sampler, props), [sampler, props]);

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
    >
      {dot}
      <CanvasParentProvider value={handedDown}>{children}</CanvasParentProvider>
    </Node2DGroup>
  );
}

/** The group transform at the sampled curve point, in Path2D-local Godot pixels, or null with no curve. */
function computeFollowTransform(
  sampler: Curve2DSampler | null,
  props: PathFollow2DProperties
): Node2DGroupProps | null {
  if (!sampler || sampler.length <= 0) return null;

  // `progress` alone, unwrapped, whatever `loop` says. Properties apply before
  // parenting (packed_scene.cpp:492 sets, :541 parents), so `set_progress_ratio`
  // refuses every ratio (path_2d.cpp:472) and `set_progress` skips its wrap. The
  // sampler's clamp (curve.cpp:1079) is all that is left.
  const sample = sampler.sampleAt(props.progress ?? 0);
  return node2dGroupProps({
    ...(props.rotates ? turnedToTangent(sample, props) : offsetOnAxes(sample, props)),
    scale: props.scale,
    skew: props.skew,
  });
}

/** The branch of `_update_transform` that turns to the tangent and offsets along it (path_2d.cpp:321-325). */
function turnedToTangent(sample: Curve2DSample, props: PathFollow2DProperties) {
  const cos = Math.cos(sample.angle);
  const sin = Math.sin(sample.angle);
  const x = sample.x + cos * props.h_offset - sin * props.v_offset;
  const y = sample.y + sin * props.h_offset + cos * props.v_offset;
  return { position: { x, y }, rotation: sample.angle };
}

/** The branch that keeps the rotation and offsets on the axes (path_2d.cpp:326-330). */
function offsetOnAxes(sample: Curve2DSample, props: PathFollow2DProperties) {
  return {
    position: { x: sample.x + props.h_offset, y: sample.y + props.v_offset },
    rotation: props.rotation,
  };
}

function FollowDot() {
  return <GizmoLine positions={FOLLOW_DOT_POSITIONS} color={FOLLOW_COLOR} />;
}
