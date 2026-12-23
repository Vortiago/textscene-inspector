import type * as THREE from 'three';
import { PositionedIcon } from '../../../../r3f/controls/native/PositionedIcon';
import { useTiledNodeIcon } from '../../../../r3f/controls/native/useIconTexture';
import type { ThemedIconRef } from '../../../../r3f/controls/native/solveTree';
import { MINI_CHECKERBOARD_ICON, MINI_CHECKERBOARD_SIZE } from '../../../../r3f/controls/native/themeIcons';

interface AlphaCheckerboardQuadProps {
  width: number;
  height: number;
  color: THREE.Color;
  opacity: number;
  renderOrder: number;
  /**
   * This node's themed background icon. The item name differs per caller (`"bg"` for
   * ColorPickerButton, `"sample_bg"` for ColorPicker, `"preset_bg"` for ColorPresetButton), so the
   * call site reads it from `SolveNode.icons`.
   */
  themed?: ThemedIconRef;
}

/** The backdrop of a translucent swatch at (0, 0), `draw_texture_rect(background_icon, r, true)`. */
export function AlphaCheckerboardQuad({
  width,
  height,
  color,
  opacity,
  renderOrder,
  themed,
}: AlphaCheckerboardQuadProps) {
  const size = { x: width, y: height };
  const shown = width > 0 && height > 0;
  const icon = useTiledNodeIcon(
    shown ? themed : undefined,
    shown ? MINI_CHECKERBOARD_ICON : null,
    MINI_CHECKERBOARD_SIZE,
    size
  );
  return (
    <PositionedIcon
      rect={{ x: 0, y: 0, w: width, h: height }}
      color={color}
      opacity={opacity}
      texture={icon}
      renderOrder={renderOrder}
    />
  );
}
