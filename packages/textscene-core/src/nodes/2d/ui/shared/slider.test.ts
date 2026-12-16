import { describe, it, expect } from 'vitest';
import { parseSlider, sliderTickLayout } from './slider';
import { SliderTickPosition } from '../../../../godot/scene/gui';
import { controlProps } from '../control/testing/controlProps';

const heading = { type: 'node', attributes: { type: 'HSlider', name: 'S' } };

describe('parseSlider', () => {
  it('carries the Control, Range and Slider properties together (happy path)', () => {
    const result = parseSlider(heading, {
      layout_mode: '2',
      value: '40',
      max_value: '80',
      tick_count: '5',
      ticks_on_borders: 'true',
      ticks_position: '2',
      editable: 'false',
    });
    expect(result.name).toBe('S');
    expect(result.layoutMode).toBe(2);
    expect(result.value).toBe(40);
    expect(result.maxValue).toBe(80);
    expect(result.tickCount).toBe(5);
    expect(result.ticksOnBorders).toBe(true);
    expect(result.ticksPosition).toBe(2);
    expect(result.editable).toBe(false);
  });

  it('leaves a malformed tick_count undefined rather than defaulting to a count (error path)', () => {
    expect(parseSlider(heading, { tick_count: 'lots' }).tickCount).toBeUndefined();
  });

  it('leaves the Slider-specific properties undefined for a bare node (edge case)', () => {
    const result = parseSlider(heading, {});
    expect(result.tickCount).toBeUndefined();
    expect(result.ticksOnBorders).toBeUndefined();
    expect(result.ticksPosition).toBeUndefined();
    expect(result.editable).toBeUndefined();
  });
});

describe('sliderTickLayout', () => {
  it.each(['4', '-1'])('keeps an unknown position %s but draws no ticks', (ticks_position) => {
    const props = parseSlider(heading, { tick_count: '5', ticks_position });
    expect(props.ticksPosition).toBe(Number(ticks_position));
    expect(sliderTickLayout(props)).toBeNull();
  });

  it('uses the default side for an unparseable position', () => {
    const props = parseSlider(heading, { tick_count: '3', ticks_position: '"middle"' });
    expect(props.ticksPosition).toBeUndefined();
    expect(sliderTickLayout(props)).toEqual({
      indices: [1],
      count: 3,
      position: SliderTickPosition.BOTTOM_RIGHT,
    });
  });

  it('draws no ticks when tick_count is unset — the acceptance scene case', () => {
    expect(sliderTickLayout(controlProps({ name: 'S', ticksOnBorders: true }))).toBeNull();
  });

  it('draws no ticks for tick_count 1, since Godot guards on ticks > 1', () => {
    expect(sliderTickLayout(controlProps({ name: 'S', tickCount: 1, ticksOnBorders: true }))).toBeNull();
  });

  it('skips the first and last tick unless ticks_on_borders is set', () => {
    expect(sliderTickLayout(controlProps({ name: 'S', tickCount: 5 }))?.indices).toEqual([1, 2, 3]);
  });

  it('keeps the border ticks when ticks_on_borders is set', () => {
    expect(
      sliderTickLayout(controlProps({ name: 'S', tickCount: 5, ticksOnBorders: true }))?.indices
    ).toEqual([0, 1, 2, 3, 4]);
  });

  it('yields nothing for tick_count 2 without borders — both ticks ARE borders (edge case)', () => {
    expect(sliderTickLayout(controlProps({ name: 'S', tickCount: 2 }))).toBeNull();
  });
});
