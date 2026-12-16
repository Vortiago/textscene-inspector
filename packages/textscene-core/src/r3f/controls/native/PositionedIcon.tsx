/**
 * One icon quad at a Control-local rect. Every Control painter that draws a theme icon or a texture
 * at a rect shares it, so an icon's origin, size and tint are placed in one spot.
 */
import type * as THREE from 'three';
import type { Rect2 } from '../../../godot/math/rect2';
import { CanvasItemGroup } from '../../components/CanvasItemGroup';
import { ControlQuad } from './controlQuad';
import type { IconView } from './useIconTexture';

interface PositionedIconProps {
  /** The icon's rect in the parent's top-left coordinates. */
  rect: Rect2;
  texture: THREE.Texture | IconView | null;
  clipUv?: boolean;
  color: THREE.Color;
  opacity: number;
  renderOrder: number;
  /** The group's own canvas key, for an icon drawn at another canvas position (`CanvasItemGroup`). Omitted, it inherits the item's. */
  canvasKey?: number;
}

function iconRect(rect: Rect2, { rect: cell, scaleFrom }: NonNullable<IconView['atlas']>): Rect2 {
  const sx = scaleFrom ? rect.w / scaleFrom.x : 1;
  const sy = scaleFrom ? rect.h / scaleFrom.y : 1;
  return { x: rect.x + sx * cell.x, y: rect.y + sy * cell.y, w: sx * cell.w, h: sy * cell.h };
}

/** Draws nothing while `texture` is still loading. */
export function PositionedIcon({
  rect,
  texture,
  clipUv,
  color,
  opacity,
  renderOrder,
  canvasKey,
}: PositionedIconProps) {
  if (!texture) return null;
  const isIcon = 'texture' in texture;
  const atlas = isIcon ? texture.atlas : undefined;
  const placed = atlas ? iconRect(rect, atlas) : rect;
  // Mirror the margin too, atlas_texture.cpp:212-222, renderer_canvas_cull.cpp:1638.
  const flipH = isIcon && placed.w < 0;
  const flipV = isIcon && placed.h < 0;
  const x = flipH ? placed.x - rect.w : placed.x;
  const y = flipV ? placed.y - rect.h : placed.y;
  return (
    <CanvasItemGroup
      position={[x, -y, 0]}
      scale={flipH || flipV ? [flipH ? -1 : 1, flipV ? -1 : 1, 1] : 1}
      renderOrder={canvasKey}
    >
      <ControlQuad
        width={flipH ? -placed.w : placed.w}
        height={flipV ? -placed.h : placed.h}
        color={color}
        opacity={opacity}
        map={isIcon ? texture.texture : texture}
        clipUv={atlas?.clipUv ?? clipUv}
        renderOrder={renderOrder}
      />
    </CanvasItemGroup>
  );
}
