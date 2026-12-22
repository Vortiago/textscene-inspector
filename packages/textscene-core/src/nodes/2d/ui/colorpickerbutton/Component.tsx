/**
 * The native (WebGL canvas) painter for ColorPickerButton. `NOTIFICATION_DRAW`
 * runs from base to derived: `<Button>` paints the chrome, then the checkerboard
 * and the colour swatch go over it (`color_picker.cpp:2426-2434`). The `PopupPanel`
 * is a `Window` and never draws here.
 */
import { useMemo } from 'react';
import { CanvasItemGroup } from '../../../../r3f/components/CanvasItemGroup';
import type { NativeControlComponentProps } from '../../../../r3f/controls/ControlComponentRegistry';
import { painterView } from '../../../../r3f/controls/native/solveTree';
import { ControlQuad } from '../../../../r3f/controls/native/controlQuad';
import { PositionedIcon } from '../../../../r3f/controls/native/PositionedIcon';
import { themeItemsOfType } from '../../../../r3f/controls/native/themeItems';
import { useNodeIcon } from '../../../../r3f/controls/native/useIconTexture';
import { pickButtonStyleBox } from '../../../../r3f/controls/native/buttonBase';
import { contentRect } from '../../../../r3f/controls/native/styleBoxFlat';
import { multiplyModulate, useItemLinearColor } from '../../../../r3f/canvasItemModulate';
import { parseColor } from '../../../../utils/colorParser';
import { Button } from '../button/Component';
import { AlphaCheckerboardQuad } from '../shared/AlphaCheckerboardQuad';
import { COLOR_PICKER_OVERBRIGHT_ICON } from '../../../../r3f/controls/native/themeIcons';
import { isColorOverbright, overbrightIndicatorSize } from '../shared/colorOverbright';
import type { ColorPickerButtonProperties } from './types';

export function ColorPickerButton(props: NativeControlComponentProps) {
  const { solveNode, tint, rect, renderOrder, theme } = props;
  const buttonProps = painterView<ColorPickerButtonProperties>(solveNode);

  const fill = useMemo(() => parseColor(buttonProps.color), [buttonProps.color]);
  const filled = useMemo(() => multiplyModulate(tint.own, fill), [tint.own, fill]);
  const swatchColor = useItemLinearColor(filled);

  // `Rect2(normal_style->get_offset(), get_size() - normal_style->get_minimum_size())`: the
  // margins of "normal" in every draw state.
  const normalStyle = pickButtonStyleBox(solveNode.styleBoxes, 'normal');
  const swatch = contentRect({ x: 0, y: 0, w: rect.w, h: rect.h }, normalStyle);

  // Looked up under the type ColorPicker, so no override on this node reaches it (`color_picker.cpp:2546`).
  const isOverbright = isColorOverbright(fill);
  const overbrightTexture = useNodeIcon(
    isOverbright ? themeItemsOfType(solveNode, 'ColorPicker').icons.overbright_indicator : undefined,
    isOverbright ? COLOR_PICKER_OVERBRIGHT_ICON : null
  );
  const overbrightSize = overbrightIndicatorSize(solveNode.textureSlots, theme.scale);

  // The checkerboard has no alpha gate (`color_picker.cpp:2428`), unlike the `preset_color.a < 1`
  // check of `ColorPresetButton`: an opaque swatch covers it.
  return (
    <>
      <Button {...props} />
      {swatch.w > 0 && swatch.h > 0 && (
        <CanvasItemGroup position={[swatch.x, -swatch.y, 0]}>
          <AlphaCheckerboardQuad
            width={swatch.w}
            height={swatch.h}
            color={tint.color}
            opacity={tint.opacity}
            renderOrder={renderOrder}
            themed={solveNode.icons.bg}
          />
          <ControlQuad
            width={swatch.w}
            height={swatch.h}
            color={swatchColor}
            opacity={filled.a}
            renderOrder={renderOrder}
          />
        </CanvasItemGroup>
      )}
      <PositionedIcon
        rect={{
          x: normalStyle.contentMargin.left,
          y: normalStyle.contentMargin.top,
          w: overbrightSize.x,
          h: overbrightSize.y,
        }}
        texture={overbrightTexture}
        color={tint.color}
        opacity={tint.opacity}
        renderOrder={renderOrder}
      />
    </>
  );
}
