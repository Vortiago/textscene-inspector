import { describe, expect, it } from 'vitest';
import { SIZE_EXPAND_FILL } from '../../../../godot/scene/control';
import { parseOpenXRInteractionProfileEditor } from './parser';

const heading = { type: 'node', attributes: { type: 'OpenXRInteractionProfileEditor', name: 'Editor' } };

describe('parseOpenXRInteractionProfileEditor', () => {
  it('gives both axes the size flags its constructor sets', () => {
    const result = parseOpenXRInteractionProfileEditor(heading, { offset_right: '40' });
    expect(result.offsetRight).toBe(40);
    expect(result.sizeFlagsHorizontal).toBe(SIZE_EXPAND_FILL);
    expect(result.sizeFlagsVertical).toBe(SIZE_EXPAND_FILL);
  });

  it('keeps the flags the scene states, 0 included', () => {
    const result = parseOpenXRInteractionProfileEditor(heading, {
      size_flags_horizontal: '0',
      size_flags_vertical: '4',
    });
    expect(result.sizeFlagsHorizontal).toBe(0);
    expect(result.sizeFlagsVertical).toBe(4);
  });

  it('keeps the constructor value for a flag that does not parse', () => {
    const result = parseOpenXRInteractionProfileEditor(heading, { size_flags_horizontal: 'wide' });
    expect(result.sizeFlagsHorizontal).toBe(SIZE_EXPAND_FILL);
  });
});
