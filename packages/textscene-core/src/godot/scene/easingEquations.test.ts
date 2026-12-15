import { describe, expect, it } from 'vitest';
import { runEquation } from './easingEquations.js';
import measured from './easing.godot.json';
import { EaseType, TransitionType } from './tween.js';

describe('runEquation', () => {
  for (const [name, transition] of Object.entries(TransitionType)) {
    it.each(Object.entries(EaseType))(
      `matches Godot 4.6.3 Tween.interpolate_value for ${name} %s`,
      (_, ease) => {
        const values = [0, 0.25, 0.5, 0.75, 1].map((t) => runEquation(transition, ease, t, 0, 1, 1));
        expect(values).toEqual(measured[transition]![ease]);
      }
    );
  }
  it.each([
    [TransitionType.QUAD, EaseType.OUT, 0.2333335280418396, 0.4122225046157837],
    [TransitionType.EXPO, EaseType.IN, 0.03333336114883423, 0.00023039219377096742],
    [TransitionType.BOUNCE, EaseType.OUT, 0.10000008344650269, 0.07562512159347534],
  ] as const)(
    'matches Godot 4.6.3 playback at 60 Hz for transition %d and ease %d',
    (transition, ease, t, weight) => {
      expect(runEquation(transition, ease, t, 0, 1, 1)).toBe(weight);
    }
  );
  it('matches Godot 4.6.3 rounding after each cubic multiplication', () => {
    expect(runEquation(TransitionType.CUBIC, EaseType.IN, 0.10000002384185791, 0, 1, 1)).toBe(
      0.0010000006295740604
    );
  });
  it('multiplies before dividing in Linear::in', () => {
    expect(runEquation(TransitionType.LINEAR, EaseType.IN, 0.3, 0, 0.1, 0.7)).toBe(0.04285714402794838);
  });
  it('matches Tween.interpolate_value when the variant scales the normalized weight', () => {
    const weight = runEquation(TransitionType.LINEAR, EaseType.IN, 0.3, 0, 1, 0.7);
    expect(weight * 0.1).toBeCloseTo(0.04285714626312, 13);
  });
  it('matches Godot 4.6.3 elastic amplitude rounding just after the midpoint', () => {
    expect(runEquation(TransitionType.ELASTIC, EaseType.IN_OUT, 0.503, 0, 1, 1)).toBe(0.5220502018928528);
  });
  it('scales time and a negative delta around a nonzero initial value', () => {
    expect(runEquation(TransitionType.QUAD, EaseType.IN, 1, 3, -4, 2)).toBe(2);
  });
  it('extrapolates elastic curves beyond their endpoints', () => {
    expect(runEquation(TransitionType.ELASTIC, EaseType.OUT, -0.3, 0, 1, 1)).toBeCloseTo(-7, 5);
    expect(runEquation(TransitionType.ELASTIC, EaseType.IN, 1.3, 0, 1, 1)).toBeCloseTo(8, 5);
  });
  it('selects the Godot half of each split curve with negative duration', () => {
    expect(runEquation(TransitionType.SINE, EaseType.OUT_IN, -0.25, 0, 1, -1)).toBeCloseTo(0.64644659, 7);
    expect(runEquation(TransitionType.QUAD, EaseType.IN_OUT, -0.25, 0, 1, -1)).toBe(0.125);
    expect(runEquation(TransitionType.BOUNCE, EaseType.IN_OUT, -0.25, 0, 1, -1)).toBe(1.4453125);
    expect(runEquation(TransitionType.SPRING, EaseType.IN_OUT, -0.75, 0, 1, -1)).toBeCloseTo(
      (1 - runEquation(TransitionType.SPRING, EaseType.OUT, -0.5, 0, 1, 1)) / 2,
      6
    );
  });
  it('finishes immediately for zero duration', () => {
    expect(runEquation(TransitionType.EXPO, EaseType.IN, 0, 3, 4, 0)).toBe(7);
  });
  it('falls back to linear for integers outside the enum hints', () => {
    expect(runEquation(-1, 10, 1, 3, 4, 2)).toBe(5);
  });
});
