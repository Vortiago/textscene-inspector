/**
 * <BackBufferCopy>: a Node2D that copies the canvas drawn so far into the back buffer at its place
 * in the draw order, so the screen readers after it read that copy (`back_buffer_copy.cpp:32-45`).
 */

import { useMemo, useState } from 'react';
import type * as THREE from 'three';
import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import { CanvasItem2D } from '../../../r3f/components/CanvasItem2D';
import { useBackBufferCopy } from '../../../r3f/canvasBackBuffer/canvasScreen';
import type { TargetRect } from '../../../r3f/canvasBackBuffer/copyPlan';
import { BackBufferCopyMode } from '../../../godot/scene/canvasNodes';
import type { Rect2 } from '../../../godot/math/rect2';
import type { BackBufferCopyProperties } from './types';

export function BackBufferCopy({ node, children }: NodeComponentProps) {
  const props = node.properties as BackBufferCopyProperties;
  const copied = useMemo(() => copiedRectOf(props.copy_mode, props.rect), [props.copy_mode, props.rect]);
  return (
    <CanvasItem2D node={node} props={props} isDrawn={false} body={() => <CopyPoint rect={copied} />}>
      {children}
    </CanvasItem2D>
  );
}

/**
 * The target rect `mode` copies, or null for none. Godot copies `rect` as target pixels, not the
 * `screen_rect` its cull transforms (`renderer_canvas_render_rd.cpp:768`).
 */
function copiedRectOf(mode: number, { x, y, w, h }: Rect2): TargetRect | null {
  if (mode === BackBufferCopyMode.RECT) return { x, y, width: w, height: h };
  // The zero rect is the whole viewport (`renderer_canvas_cull.cpp:1898`).
  if (mode === BackBufferCopyMode.VIEWPORT) return { x: 0, y: 0, width: 0, height: 0 };
  return null;
}

/** An empty object at the item's draw-order key, where the canvas pass copies. */
function CopyPoint({ rect }: { rect: TargetRect | null }) {
  const [object, setObject] = useState<THREE.Object3D | null>(null);
  useBackBufferCopy(object, rect);
  return <object3D ref={setObject} />;
}
