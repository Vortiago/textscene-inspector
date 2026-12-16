/** The texture of one of the eight CheckButton icons: the Control's themed icon, else the vendored default. */
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import { CHECK_BUTTON_ICONS } from '../../../../r3f/controls/native/themeIcons';
import { useNodeIcon, type IconView } from '../../../../r3f/controls/native/useIconTexture';
import type { CheckButtonIconKey } from './nativeSolver';
import { CHECK_BUTTON_ICON_THEME_NAME } from '../../../../godot/scene/checkButton.js';

export function useCheckButtonIcon(solveNode: SolveNode, iconKey: CheckButtonIconKey): IconView | null {
  return useNodeIcon(
    solveNode.icons[CHECK_BUTTON_ICON_THEME_NAME[iconKey]],
    CHECK_BUTTON_ICONS[iconKey],
    'draw_rect'
  );
}
