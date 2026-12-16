import { SliderTickPosition } from '../../../../godot/scene/gui';
import type { Vector2 } from '../../../../godot/math/vector';
import type { NativeControlComponentProps } from '../../../../r3f/controls/ControlComponentRegistry';
import { PositionedIcon } from '../../../../r3f/controls/native/PositionedIcon';
import { SLIDER_TICK_ICONS } from '../../../../r3f/controls/native/themeIcons';
import { useIconRectVariant, useThemeIcon } from '../../../../r3f/controls/native/useIconTexture';
import type { SliderProperties } from './slider';
import { sliderTickOffset, sliderTickRects, type SliderBoxes, type SliderGrabber } from './sliderSolver';

interface SliderTicksProps {
  control: NativeControlComponentProps;
  properties: SliderProperties;
  vertical: boolean;
  indices: readonly number[];
  size: Vector2;
  grabber: SliderGrabber;
  track: SliderBoxes['slider'];
}

/** @canonical A slider's tick draws in track order, slider.cpp:304-325,341-362 */
export function SliderTicks({
  control: { solveNode, theme, renderOrder, tint },
  properties: { tickCount, ticksPosition },
  vertical,
  indices,
  size,
  grabber,
  track,
}: SliderTicksProps) {
  const icon = useThemeIcon(
    solveNode,
    'tick',
    vertical ? SLIDER_TICK_ICONS.vslider : SLIDER_TICK_ICONS.hslider,
    ticksPosition === SliderTickPosition.TOP_LEFT ? 'draw_rect' : 'draw'
  );
  const both = ticksPosition === SliderTickPosition.BOTH;
  const mirrored = useIconRectVariant(both ? icon : null);
  if (!icon) return null;
  const rects = sliderTickRects(
    vertical,
    size,
    indices,
    tickCount ?? 0,
    theme,
    grabber,
    track,
    sliderTickOffset(solveNode),
    icon.size,
    ticksPosition
  );
  // In BOTH each draw precedes its draw_rect regardless of the tick size, slider.cpp:312-319,349-356.
  return rects.map((rect, i) => (
    <PositionedIcon
      key={i}
      rect={rect}
      texture={both && i % 2 === 1 ? mirrored : icon}
      color={tint.color}
      opacity={tint.opacity}
      renderOrder={renderOrder}
      canvasKey={renderOrder}
    />
  ));
}
