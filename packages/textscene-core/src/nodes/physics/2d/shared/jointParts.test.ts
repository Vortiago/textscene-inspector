import { describe, expect, it } from 'vitest';
import { dampedSpringParts, grooveParts, PIN_PARTS } from './jointParts';

const bar = (y: number) => ({
  points: [
    { x: -10, y },
    { x: 10, y },
  ],
});
const axisTo = (y: number) => ({
  points: [
    { x: 0, y: 0 },
    { x: 0, y },
  ],
});
const FRAME = { r: 0.7, g: 0.6, b: 0, a: 0.5 };

describe('PIN_PARTS', () => {
  // pin_joint_2d.cpp:46
  it('holds two 3 px strokes that cross at the origin', () => {
    const crossing = {
      points: [
        { x: 0, y: -10 },
        { x: 0, y: 10 },
      ],
    };

    expect(PIN_PARTS).toMatchObject([
      {
        colour: FRAME,
        drawing: [
          { width: 3, ...bar(0) },
          { width: 3, ...crossing },
        ],
      },
    ]);
  });
});

describe('dampedSpringParts', () => {
  // damped_spring_joint_2d.cpp:46
  it.each([80, 0, -30])('draws a bar at 0 and at a length of %d, then the line between', (length) => {
    expect(dampedSpringParts({ length })).toMatchObject([
      { colour: FRAME, drawing: [bar(0), bar(length), axisTo(length)] },
    ]);
  });
});

describe('grooveParts', () => {
  // groove_joint_2d.cpp:46
  it.each([
    ['inside the groove', 60, 20],
    ['past its end', 60, 90],
    ['of zero', 60, 0],
    ['that is negative, on a negative length', -30, -5],
  ])('draws the 5 px offset bar over the frame for an offset %s', (_case, length, initial_offset) => {
    expect(grooveParts({ length, initial_offset })).toMatchObject([
      { colour: FRAME, drawing: [bar(0), bar(length), axisTo(length)] },
      { colour: { r: 0.8, g: 0.8, b: 0.9, a: 0.5 }, drawing: [{ width: 5, ...bar(initial_offset) }] },
    ]);
  });
});
