import { useMemo } from 'react';
import { rect2Corners, type Rect2 } from '../../../godot/math/rect2';
import { VISIBLE_ON_SCREEN_NOTIFIER_2D_FILL } from '../../../godot/scene/visibleOnScreen';
import { usePublishEditRect } from '../../../r3f/editRect/editRects';
import { useGizmoDrawn } from '../../../r3f/hooks/useGizmoState';
import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import type { ShapePart } from '../../../r3f/shapeDrawing/shapeLayers';
import { ShapePartsNode } from '../../../r3f/shapeDrawing/ShapePartsNode';
import type { VisibleOnScreenNotifier2DProperties } from './types';

export function VisibleOnScreenNotifier2D({ node, children }: NodeComponentProps) {
  const { rect, show_rect } = node.properties as VisibleOnScreenNotifier2DProperties;
  usePublishEditRect(show_rect ? rect : null);
  const isDrawn = useGizmoDrawn('every-node') && show_rect;
  const parts = useMemo(() => (isDrawn ? [rectFill(rect)] : null), [isDrawn, rect]);
  return (
    <ShapePartsNode node={node} parts={parts}>
      {children}
    </ShapePartsNode>
  );
}

// visible_on_screen_notifier_2d.cpp:113
function rectFill(rect: Rect2): ShapePart {
  return {
    drawing: [{ kind: 'fill', points: rect2Corners(rect), role: 'shape' }],
    colour: VISIBLE_ON_SCREEN_NOTIFIER_2D_FILL,
  };
}
