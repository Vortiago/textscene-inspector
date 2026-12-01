import { describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import type { ParsedHeading } from '../../../../parser/utils';
import { parseCheckButton } from './parser';

function h(attributes: Record<string, string>): ParsedHeading {
  return { type: 'node', attributes };
}

describe('parseCheckButton', () => {
  it('names CheckButton, not Button, when it keeps the default for a text_direction the setter refuses', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    try {
      parseCheckButton(h({ name: 'Sound', type: 'CheckButton' }), { text_direction: '7' });
      expect(String(warn.mock.calls[0]?.[0])).toContain('CheckButton.text_direction');
    } finally {
      warn.mockRestore();
    }
  });

  it("reads text, the checked flag and disabled through Button's own parse", () => {
    const p = parseCheckButton(h({ name: 'Sound', type: 'CheckButton' }), {
      text: '"Enable Sound"',
      button_pressed: 'true',
      disabled: 'true',
    });
    expect(p.text).toBe('Enable Sound');
    expect(p.buttonPressed).toBe(true);
    expect(p.disabled).toBe(true);
  });

  it('defaults button_pressed + disabled to false and leaves text undefined when absent', () => {
    const p = parseCheckButton(h({ name: 'Sound', type: 'CheckButton' }), {});
    expect(p.buttonPressed).toBe(false);
    expect(p.disabled).toBe(false);
    expect(p.text).toBeUndefined();
  });

  it("an unrecognised button_pressed value falls back to false, same as Button's own boolean slots", () => {
    const p = parseCheckButton(h({ name: 'Sound', type: 'CheckButton' }), { button_pressed: 'maybe' });
    expect(p.buttonPressed).toBe(false);
  });
});

describe('parseCheckButton button_pressed', () => {
  const parse = (properties: Record<string, string>) =>
    parseCheckButton(h({ name: 'X', type: 'CheckButton' }), properties).buttonPressed;

  it('is on without toggle_mode, which the constructor sets', () => {
    expect(parse({ button_pressed: 'true' })).toBe(true);
  });

  it('is off once toggle_mode is false, as BaseButton::set_pressed refuses it', () => {
    expect(parse({ toggle_mode: 'false', button_pressed: 'true' })).toBe(false);
  });
});
