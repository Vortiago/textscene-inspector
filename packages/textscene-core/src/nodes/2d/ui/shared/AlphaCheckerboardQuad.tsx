/**
 * `<AlphaCheckerboardQuad>`: the tiled `mini_checkerboard.svg` backdrop under a translucent
 * ColorPicker swatch (`draw_texture_rect(theme_cache.background_icon, r, true)`, `p_tile` true), drawn
 * at local (0, 0). It tiles as `texturerect/Component.tsx`'s `STRETCH_TILE` does: the quad is a region
 * of the tile's size from the top-left, as `regionUvWindow` windows it.
 */
import { useMemo } from 'react';
import * as THREE from 'three';
import { ControlQuad } from '../../../../r3f/controls/native/controlQuad';
import { useNodeIcon } from '../../../../r3f/controls/native/useIconTexture';
import type { ThemedIconRef } from '../../../../r3f/controls/native/solveTree';
import { useProjectSettings } from '../../../../r3f/contexts/ProjectSettingsContext';
import { scaledIconSize } from '../../../../r3f/controls/native/scaledSvgIcon';
import { MINI_CHECKERBOARD_ICON, MINI_CHECKERBOARD_SIZE } from '../../../../r3f/controls/native/themeIcons';
import { applyUvWindow, regionUvWindow } from '../../../../r3f/uvWindow';
import { useDisposeOnRelease } from '../../../../r3f/useDisposeOnRelease';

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
  // `useNodeIcon` clones a themed ref or loads the vendored fallback per input, so this instance
  // is ours to mutate without a `.clone()`.
  const texture = useNodeIcon(themed, MINI_CHECKERBOARD_ICON);
  const { themeScale } = useProjectSettings();

  const tiled = useMemo(() => {
    if (!texture) return null;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    // A themed icon's own size sets the repeat. The vendored size at the theme scale stands in
    // while it loads (no `.image` yet) or when nothing themed it.
    const vendoredSide = scaledIconSize(MINI_CHECKERBOARD_SIZE, themeScale);
    const image = texture.image as { width?: number; height?: number } | undefined;
    const tileSize = { x: image?.width || vendoredSide, y: image?.height || vendoredSide };
    applyUvWindow(texture, regionUvWindow({ x: 0, y: 0, w: width, h: height }, tileSize));
    // A pending worker icon is 0x0, which WebGL cannot allocate. Its answer uploads it with these wraps.
    if (image?.width && image.height) texture.needsUpdate = true;
    return texture;
  }, [texture, width, height, themeScale]);

  useDisposeOnRelease(tiled);

  if (width <= 0 || height <= 0 || !tiled) return null;

  return (
    <ControlQuad
      width={width}
      height={height}
      color={color}
      opacity={opacity}
      map={tiled}
      renderOrder={renderOrder}
    />
  );
}
