import { describe, expect, it } from 'vitest';
import { controlNode } from '../../../../r3f/controls/native/testing/solveNode';
import { sizedIcon } from '../../../../r3f/controls/native/testing/ownIcon';
import { colorPickerButtonTextureSlots } from './nativeSolver';

const BUTTON = controlNode('Button', 'ColorPickerButton');
const ICON = sizedIcon([24, 18]);

describe('colorPickerButtonTextureSlots', () => {
  it('asks for the overbright_indicator of the type ColorPicker (color_picker.cpp:2546)', () => {
    const builtIcons = (type: string): Record<string, typeof ICON> =>
      type === 'ColorPicker' ? { overbright_indicator: ICON } : {};
    const request = colorPickerButtonTextureSlots(BUTTON, {}, builtIcons).at(-1);
    expect(request).toMatchObject({ key: 'overbright_indicator', ref: ICON.ref });
  });

  it('keeps the icon of the button first, which sizes its content', () => {
    const [first] = colorPickerButtonTextureSlots(BUTTON, { icon: ICON }, () => ({}));
    expect(first).toMatchObject({ key: 'icon', ref: ICON.ref });
  });

  it('asks for no indicator of the type of the button itself', () => {
    const keys = colorPickerButtonTextureSlots(BUTTON, { overbright_indicator: ICON }).map(({ key }) => key);
    expect(keys).toEqual(['icon']);
  });
});
