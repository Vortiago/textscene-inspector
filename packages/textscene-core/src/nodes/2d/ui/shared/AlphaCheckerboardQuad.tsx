/**
 * `<AlphaCheckerboardQuad>`: the tiled `mini_checkerboard.svg` backdrop under a translucent
 * ColorPicker swatch (`draw_texture_rect(theme_cache.background_icon, r, true)`, `p_tile` true), drawn
 * at local (0, 0). It tiles as `texturerect/Component.tsx`'s `STRETCH_TILE` does: the quad is a region
 * of the tile's size from the top-left, as `regionUvWindow` windows it.
 */
import type * as THREE from 'three';
import { PositionedIcon } from '../../../../r3f/controls/native/PositionedIcon';
import { useNodeIcon } from '../../../../r3f/controls/native/useIconTexture';
import type { ThemedIconRef } from '../../../../r3f/controls/native/solveTree';
import { useProjectSettings } from '../../../../r3f/contexts/ProjectSettingsContext';
import { scaledIconSize } from '../../../../r3f/controls/native/scaledSvgIcon';
import { MINI_CHECKERBOARD_ICON, MINI_CHECKERBOARD_SIZE } from '../../../../r3f/controls/native/themeIcons';
import { regionUvWindow } from '../../../../r3f/uvWindow';
import { useUvWindow } from '../../../../r3f/useUvWindow';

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

export function AlphaCheckerboardQuad({
  width,
  height,
  color,
  opacity,
  renderOrder,
  themed,
}: AlphaCheckerboardQuadProps) {
  const rect = { x: 0, y: 0, w: width, h: height };
  const shown = width > 0 && height > 0;
  const icon = useNodeIcon(
    shown ? themed : undefined,
    shown ? MINI_CHECKERBOARD_ICON : null,
    'draw_rect',
    rect
  );
  const { themeScale } = useProjectSettings();
  // The vendored image has no dimensions until its data URL has loaded.
  const side = scaledIconSize(MINI_CHECKERBOARD_SIZE, themeScale);
  useUvWindow(icon?.texture ?? null, icon && !icon.size ? regionUvWindow(rect, { x: side, y: side }) : null);
  return (
    <PositionedIcon rect={rect} color={color} opacity={opacity} texture={icon} renderOrder={renderOrder} />
  );
}
