/**
 * `<HSlider>`, the native (WebGL canvas) painter for `Slider::_notification(NOTIFICATION_DRAW)`
 * in Godot's order (`scene/gui/slider.cpp:333-363`): the `slider` track, the
 * `grabber_area` fill to the grabber's centre, each `tick`, then the `grabber`.
 * `shared/sliderSolver.ts` owns the geometry, `ControlCanvasWalker` `visible`, `children` and the transform.
 */
import type { NativeControlComponentProps } from '../../../../r3f/controls/ControlComponentRegistry';
import { painterView, controlLayoutOrder } from '../../../../r3f/controls/native/solveTree';
import { CanvasItemGroup } from '../../../../r3f/components/CanvasItemGroup';
import { StyleBoxQuad } from '../../../../r3f/controls/native/StyleBoxQuad';
import { SLIDER_GRABBER_ICONS } from '../../../../r3f/controls/native/themeIcons';
import { useThemeIcon } from '../../../../r3f/controls/native/useIconTexture';
import { PositionedIcon } from '../../../../r3f/controls/native/PositionedIcon';
import {
  resolveSliderRatio,
  sliderGrabberAreaRect,
  sliderGrabber,
  sliderGrabberRect,
  sliderTrackRect,
  sliderBoxes,
} from '../shared/sliderSolver';
import { SLIDER_DEFAULT_EDITABLE, sliderTickIndices } from '../shared/slider';
import { SliderTicks } from '../shared/SliderTicks';
import type { HSliderProperties } from './types';

// A StyleBox has two base colours, so each `<StyleBoxQuad>` takes the raw sRGB
// `tint.own`. Slider draws its icons with the modulate alone, so they take
// `tint.color`/`tint.opacity`.
export function HSlider(control: NativeControlComponentProps) {
  const { solveNode, tint, rect, theme, renderOrder } = control;
  const props = painterView<HSliderProperties>(solveNode);
  const size = { x: rect.w, y: rect.h };
  const ratio = resolveSliderRatio(props, controlLayoutOrder(solveNode));

  const { slider: trackBase, grabberArea: fillBase } = sliderBoxes(solveNode.styleBoxes);

  const editable = props.editable ?? SLIDER_DEFAULT_EDITABLE;
  const grabberTexture = useThemeIcon(
    solveNode,
    editable ? 'grabber' : 'grabber_disabled',
    editable ? SLIDER_GRABBER_ICONS.grabber : SLIDER_GRABBER_ICONS.grabberDisabled
  );
  const grabber = sliderGrabber(theme, solveNode, editable, grabberTexture?.size);
  const trackRect = sliderTrackRect(false, size, trackBase);
  const fillRect = sliderGrabberAreaRect(false, size, ratio, trackBase, grabber, solveNode.rtl);
  const grabberRect = sliderGrabberRect(false, size, ratio, grabber, solveNode.rtl);
  const tickIndices = sliderTickIndices(props);

  return (
    <>
      <CanvasItemGroup position={[trackRect.x, -trackRect.y, 0]}>
        <StyleBoxQuad
          styleBox={trackBase}
          color={tint.own}
          rect={{ x: 0, y: 0, w: trackRect.w, h: trackRect.h }}
          renderOrder={renderOrder}
        />
      </CanvasItemGroup>
      <CanvasItemGroup position={[fillRect.x, -fillRect.y, 0]}>
        <StyleBoxQuad
          styleBox={fillBase}
          color={tint.own}
          rect={{ x: 0, y: 0, w: fillRect.w, h: fillRect.h }}
          renderOrder={renderOrder}
        />
      </CanvasItemGroup>
      {tickIndices.length > 0 && (
        <SliderTicks
          control={control}
          properties={props}
          vertical={false}
          size={size}
          indices={tickIndices}
          grabber={grabber}
          track={trackBase}
        />
      )}
      <PositionedIcon
        rect={grabberRect}
        texture={grabberTexture}
        color={tint.color}
        opacity={tint.opacity}
        renderOrder={renderOrder}
        canvasKey={renderOrder}
      />
    </>
  );
}
