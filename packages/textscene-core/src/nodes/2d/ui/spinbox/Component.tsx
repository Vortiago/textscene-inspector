import { useMemo } from 'react';
import { CanvasItemGroup } from '../../../../r3f/components/CanvasItemGroup';
import type { NativeControlComponentProps } from '../../../../r3f/controls/ControlComponentRegistry';
import { painterView, controlLayoutOrder } from '../../../../r3f/controls/native/solveTree';
import { useIconOverride, useNodeIcon, type IconView } from '../../../../r3f/controls/native/useIconTexture';
import { tintColor } from '../../../../r3f/controls/native/buttonBase';
import { PositionedIcon } from '../../../../r3f/controls/native/PositionedIcon';
import { PositionedStyleBox } from '../../../../r3f/controls/native/PositionedStyleBox';
import { resolveRangeValue } from '../shared/range';
import { SPIN_BOX_ICONS } from './icons';
import {
  spinBoxArrowIcon,
  spinBoxArrowSize,
  spinBoxIconRect,
  spinBoxLayout,
  spinBoxUpButtonState,
  spinBoxUpdownSize,
  spinBoxDownButtonState,
  spinBoxIconColor,
  type SpinBoxButtonState,
  type SpinBoxDirection,
} from './nativeSolver';
import type { SpinBoxProperties } from './types';
import { useItemLinearColor, WHITE_MODULATE } from '../../../../r3f/canvasItemModulate';
import { requiredThemeItem } from '../../../../r3f/controls/native/themeItems';
import type { Rect2 } from '../../../../godot/math/rect2';
import type { Rgba } from '../../../../godot/math/math';

interface SpinBoxIconProps extends Pick<NativeControlComponentProps, 'tint' | 'renderOrder'> {
  icon: IconView | null;
  rect: Rect2;
  iconColor: Rgba;
}

function SpinBoxIcon({ icon, rect, iconColor, tint, renderOrder }: SpinBoxIconProps) {
  const colorSrgb = useMemo(() => tintColor(iconColor, tint.own), [iconColor, tint.own]);
  const color = useItemLinearColor(colorSrgb);
  return (
    <PositionedIcon
      rect={rect}
      texture={icon}
      color={color}
      opacity={colorSrgb.a}
      renderOrder={renderOrder}
      canvasKey={renderOrder}
    />
  );
}

interface StepperArrowProps extends Pick<
  NativeControlComponentProps,
  'solveNode' | 'theme' | 'tint' | 'renderOrder'
> {
  direction: SpinBoxDirection;
  state: SpinBoxButtonState;
  button: Rect2;
}

function StepperArrow({ solveNode, theme, direction, state, button, ...item }: StepperArrowProps) {
  const name = spinBoxArrowIcon(direction, state);
  const icon = useNodeIcon(solveNode.icons[name], SPIN_BOX_ICONS[direction]);
  return (
    <SpinBoxIcon
      {...item}
      icon={icon}
      rect={spinBoxIconRect(button, spinBoxArrowSize(solveNode, name, theme.scale))}
      iconColor={spinBoxIconColor(solveNode.colors, direction, state)}
    />
  );
}

export function SpinBox({ solveNode, tint, rect, renderOrder, theme }: NativeControlComponentProps) {
  const props = painterView<SpinBoxProperties>(solveNode);

  const layout = useMemo(
    () => spinBoxLayout(solveNode, { x: rect.w, y: rect.h }, theme.scale),
    [solveNode, rect.w, rect.h, theme.scale]
  );

  const resolvedValue = resolveRangeValue(props, controlLayoutOrder(solveNode));
  const upState = spinBoxUpButtonState(props, resolvedValue);
  const downState = spinBoxDownButtonState(props, resolvedValue);

  // Each is a StyleBoxEmpty in the default theme, so it draws only under a theme item of the scene.
  const upBox = requiredThemeItem(
    solveNode.styleBoxes,
    upState === 'disabled' ? 'up_background_disabled' : 'up_background'
  );
  const downBox = requiredThemeItem(
    solveNode.styleBoxes,
    downState === 'disabled' ? 'down_background_disabled' : 'down_background'
  );
  const buttonsSeparatorBox = requiredThemeItem(solveNode.styleBoxes, 'up_down_buttons_separator');
  const fieldSeparatorBox = requiredThemeItem(solveNode.styleBoxes, 'field_and_buttons_separator');

  const updownIcon = useIconOverride(solveNode.icons.updown);
  const updownSize = spinBoxUpdownSize(solveNode);
  const item = { tint, renderOrder };
  const arrow = { solveNode, theme, ...item };

  return (
    <CanvasItemGroup>
      <PositionedStyleBox box={buttonsSeparatorBox} rect={layout.upAndDownButtonsSeparatorRect} {...item} />
      <PositionedStyleBox box={fieldSeparatorBox} rect={layout.fieldAndButtonsSeparatorRect} {...item} />
      <PositionedStyleBox box={upBox} rect={layout.upRect} {...item} />
      <PositionedStyleBox box={downBox} rect={layout.downRect} {...item} />
      {updownSize ? (
        <SpinBoxIcon
          {...item}
          icon={updownIcon ?? null}
          rect={spinBoxIconRect(layout.buttonsRect, updownSize)}
          iconColor={WHITE_MODULATE}
        />
      ) : (
        <>
          <StepperArrow {...arrow} direction="up" state={upState} button={layout.upRect} />
          <StepperArrow {...arrow} direction="down" state={downState} button={layout.downRect} />
        </>
      )}
    </CanvasItemGroup>
  );
}
