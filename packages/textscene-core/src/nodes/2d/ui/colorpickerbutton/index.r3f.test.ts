import { describe, expect, it } from 'vitest';
import './index.r3f';
import { controlComponentRegistry } from '../../../../r3f/controls/ControlComponentRegistry';
import { controlSolverRegistry } from '../../../../r3f/controls/native/solverRegistry';
import { buttonMinimumSize } from '../button/nativeSolver';
import { ColorPickerButton } from './Component';
import { colorPickerButtonTextureSlots } from './nativeSolver';

describe('ColorPickerButton index.r3f self-registration', () => {
  it('registers the native painter', () => {
    expect(controlComponentRegistry.get('ColorPickerButton')).toBe(ColorPickerButton);
  });

  it("registers Button's own minimum-size solver, reused rather than re-derived", () => {
    expect(controlSolverRegistry.minimumSize('ColorPickerButton')).toBe(buttonMinimumSize);
  });

  it('registers its texture slots, so the theme icons have a size', () => {
    expect(controlSolverRegistry.textureSlots('ColorPickerButton')).toBe(colorPickerButtonTextureSlots);
  });
});
