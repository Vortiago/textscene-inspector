import { describe, expect, it } from 'vitest';
import './index.r3f';
import { controlSolverRegistry } from '../../../../r3f/controls/native/solverRegistry';
import { LineEditExpandMode } from '../../../../godot/scene/gui';
import { controlNode, solveNode } from '../../../../r3f/controls/native/testing/solveNode';

describe('LineEdit index.r3f self-registration', () => {
  it('asks for a second solve pass only for a stretched LineEdit with a fitted icon', () => {
    const iconExpandMode = LineEditExpandMode.EXPAND_MODE_FIT_TO_LINE_EDIT;
    const stretched = {
      ...solveNode(),
      path: 'L',
      node: controlNode('L', 'LineEdit', { iconExpandMode, anchorRight: 1 }),
      textureSlots: { right_icon: { x: 16, y: 16 } },
    };
    expect(controlSolverRegistry.readsTentativeRect(stretched)).toBe(true);
    expect(controlSolverRegistry.readsTentativeRect({ ...stretched, textureSlots: {} })).toBe(false);
  });
});
