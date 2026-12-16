/** The texture of one of the eight CheckBox icons: the Control's themed icon, else the vendored default. */
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import { CHECK_BOX_ICONS } from '../../../../r3f/controls/native/themeIcons';
import { useNodeIcon, type IconView } from '../../../../r3f/controls/native/useIconTexture';
import type { CheckBoxIconKey } from './nativeSolver';
import { CHECK_BOX_ICON_THEME_NAME } from '../../../../godot/scene/checkBox.js';

export function useCheckBoxIcon(
  solveNode: SolveNode,
  iconKey: CheckBoxIconKey,
  method: 'draw' | 'draw_rect' = 'draw_rect'
): IconView | null {
  return useNodeIcon(solveNode.icons[CHECK_BOX_ICON_THEME_NAME[iconKey]], CHECK_BOX_ICONS[iconKey], method);
}
