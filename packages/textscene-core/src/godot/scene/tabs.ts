/** Godot 4.6.3's TabBar and TabContainer facts a scene's properties carry. */

import { enumNamesByValue, pascalCaseLabel, relabelEnumNames } from '../classdb/enumNames.js';
import { TabBarAlignmentMode } from './tabBar.js';
import { TabContainerTabPosition } from './tabContainer.js';

/** Each tab alignment by its integer, spelled as its constant without `ALIGNMENT_`. */
export const TAB_BAR_ALIGNMENT_NAMES = enumNamesByValue(TabBarAlignmentMode);

/** Each tab alignment by its integer, as `tab_container.cpp:1208` hints it. */
export const TAB_BAR_ALIGNMENT_HINT_NAMES = relabelEnumNames(TAB_BAR_ALIGNMENT_NAMES, pascalCaseLabel);

/** `TabBar::CloseButtonDisplayPolicy` (`tab_bar.h:50-55`), `CLOSE_BUTTON_MAX` left out. */
const CloseButtonDisplayPolicy = {
  SHOW_NEVER: 0,
  SHOW_ACTIVE_ONLY: 1,
  SHOW_ALWAYS: 2,
} as const;

/** Each close button policy by its integer, spelled as its constant without `CLOSE_BUTTON_`. */
export const TAB_BAR_CLOSE_BUTTON_DISPLAY_POLICY_NAMES = enumNamesByValue(CloseButtonDisplayPolicy);

/** Each tabs position by its integer, as `tab_container.cpp:1210` hints it. */
export const TAB_CONTAINER_TABS_POSITION_NAMES = relabelEnumNames(
  enumNamesByValue(TabContainerTabPosition),
  pascalCaseLabel
);
