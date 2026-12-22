import type { Vector2 } from '../../../godot/math/vector';
import { useProjectSettings } from '../../contexts/ProjectSettingsContext';
import { useUvWindow } from '../../useUvWindow';
import { regionUvWindow } from '../../uvWindow';
import { scaledIconSizeOf } from './scaledSvgIcon';
import { tiledRegion, type IconView } from './useIconTexture';

/**
 * @canonical Repeat the default icon of `useNodeIcon` over `tiledSize`
 * A theme's icon holds its own repeat. The image of a default icon has no size until its data URL loads.
 */
export function useTiledIconWindow(
  icon: IconView | null,
  tiledSize: Vector2 | undefined,
  authoredSize: Vector2
) {
  const { themeScale } = useProjectSettings();
  const isDefaultIcon = icon !== null && !icon.size;
  const window =
    tiledSize && isDefaultIcon
      ? regionUvWindow(tiledRegion(tiledSize), scaledIconSizeOf(authoredSize, themeScale))
      : null;
  useUvWindow(icon?.texture ?? null, window);
}
