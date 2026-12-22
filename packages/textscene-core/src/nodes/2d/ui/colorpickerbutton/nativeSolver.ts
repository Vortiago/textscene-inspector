import { themedSlotRequests, type TextureSlotsFn } from '../../../../r3f/controls/native/solverRegistry';
import { buttonTextureSlots } from '../button/nativeSolver';

/** The indicator resolves under ColorPicker, never under the button's own type (`color_picker.cpp:2546`). */
export const colorPickerButtonTextureSlots: TextureSlotsFn = (node, themedIcons, builtIcons) => [
  ...buttonTextureSlots(node, themedIcons),
  ...themedSlotRequests(['overbright_indicator'], builtIcons?.('ColorPicker') ?? {}),
];
