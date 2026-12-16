/**
 * Shared Slider base for the HSlider/VSlider slices. `Slider` is Godot's abstract base (Range →
 * Slider → H/VSlider), so its properties and their parse live here, in pure `.ts` for the linter
 * graph. The native geometry is `shared/sliderSolver.ts`.
 */

import type { ParsedHeading } from '../../../../parser/utils';
import { SliderTickPosition } from '../../../../godot/scene/gui';
import { enumMember, type EnumValue } from '../../../../godot/classdb/enumNames';
import { parseOptionalBool, parseOptionalInt } from '../../../../parser/valueParsers';
import type { ControlProperties } from '../control/types';
import { parseControl } from '../control/parser';
import { parseRange, type RangeProperties } from './range';
import { MAX_WALKED_ELEMENTS } from './countWalk';

export interface SliderProperties extends ControlProperties, RangeProperties {
  /**
   * `tick_count`: how many tick marks to space across the travel. Godot draws
   * them only `if (ticks > 1)`; the default is 0, so an unset `tick_count`
   * draws none whatever `ticks_on_borders` says.
   */
  tickCount?: number;
  /** Draw the first and last tick too. Godot default false. */
  ticksOnBorders?: boolean;
  // slider.cpp:416-422 stores even integers outside TickPosition. Only a named position draws ticks.
  ticksPosition?: number;
  /** Godot default true; a non-editable slider wears the disabled grabber. */
  editable?: boolean;
}

/** Godot `Slider` property defaults (doc/classes/Slider.xml). */
const SLIDER_DEFAULT_TICK_COUNT = 0;
export const SLIDER_DEFAULT_EDITABLE = true;

/** Control + Range bases plus Slider's own tick/editable properties. */
export function parseSlider(heading: ParsedHeading, properties: Record<string, string>): SliderProperties {
  return {
    ...parseControl(heading, properties),
    // HSlider and VSlider both set `step = 1.0` in their constructors
    // (`ClassDB.class_get_property_default_value`, 4.6.3), so a slider without the key still snaps.
    ...parseRange(properties, { step: 1 }),
    tickCount: parseOptionalInt(properties.tick_count),
    ticksOnBorders: parseOptionalBool(properties.ticks_on_borders),
    ticksPosition: parseOptionalInt(properties.ticks_position),
    editable: parseOptionalBool(properties.editable),
  };
}

export interface SliderTickLayout {
  count: number;
  indices: readonly number[];
  position: EnumValue<typeof SliderTickPosition>;
}

/** @canonical Visible tick indices and side for either slider orientation, slider.cpp:304-325,341-362 */
export function sliderTickLayout(props: SliderProperties): SliderTickLayout | null {
  const count = props.tickCount ?? SLIDER_DEFAULT_TICK_COUNT;
  const onBorders = props.ticksOnBorders ?? false;
  // Bound the walk, keeping the declared count for spacing.
  const first = onBorders ? 0 : 1;
  const end = Math.min(count - first, MAX_WALKED_ELEMENTS);
  if (count <= 1 || first >= end) return null;
  const position = enumMember(SliderTickPosition, props.ticksPosition ?? SliderTickPosition.BOTTOM_RIGHT);
  if (position === null) return null;
  const indices: number[] = [];
  for (let i = first; i < end; i++) indices.push(i);
  return { indices, count, position };
}
