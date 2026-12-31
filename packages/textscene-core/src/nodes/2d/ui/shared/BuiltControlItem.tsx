import type { ReactNode } from 'react';
import type { Vector2 } from '../../../../godot/math/vector';
import { CanvasItemGroup } from '../../../../r3f/components/CanvasItemGroup';
import { BuiltControlPixels } from '../../../../r3f/components/LitCanvasItemPixels';
import { builtControlOrigin } from '../../../../r3f/controls/native/controlPixelSnap';
import { CANVAS_ITEM_USER_DATA } from '../../../../r3f/snappedCanvasTransform';

interface BuiltControlItemProps {
  /** `Control.position`, unrounded. */
  position: Vector2;
  /** The draw-order key of the item's first pixels. */
  renderOrder: number;
  /** The walker's `gui/common/snap_controls_to_pixels`, the only value correct inside a SubViewport. */
  snapToPixels: boolean;
  /** `Node.name`, such as `_h_scroll` in a ScrollContainer. */
  name?: string;
  children: ReactNode;
}

/** The canvas item of a scroll bar, a minimap or another unturned Control that its parent builds. */
export function BuiltControlItem({
  position,
  renderOrder,
  snapToPixels,
  name,
  children,
}: BuiltControlItemProps) {
  const origin = builtControlOrigin(position, snapToPixels);
  return (
    <CanvasItemGroup
      name={name}
      position={[origin.x, -origin.y, 0]}
      renderOrder={renderOrder}
      userData={CANVAS_ITEM_USER_DATA}
    >
      <BuiltControlPixels>{children}</BuiltControlPixels>
    </CanvasItemGroup>
  );
}
