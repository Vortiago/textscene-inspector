import { describe, expect, it } from 'vitest';
import {
  closestPointOnSegment,
  isCollinear,
  isSamePoint,
  isSpike,
  roundHalfToEven,
  segmentIntersection,
  segmentsCross,
  squaredDistanceFromLine,
  turnSign,
} from './gridGeometry';
import { path } from './path.testkit';

const corners = (text: string) => path(text) as [Corner, Corner, Corner, Corner];
type Corner = { x: number; y: number };

describe('isSamePoint', () => {
  it.each([
    ['1,2 1,2', true],
    ['1,2 1,3', false],
    ['1,2 2,2', false],
  ])('%s: %s', (text, expected) => {
    const [a, b] = corners(text);
    expect(isSamePoint(a, b)).toBe(expected);
  });
});

describe('roundHalfToEven', () => {
  it.each([
    [0.5, 0],
    [1.5, 2],
    [2.5, 2],
    [-0.5, 0],
    [-1.5, -2],
    [-2.5, -2],
    [-2.6, -3],
    [2.4, 2],
  ])('rounds %f to %i', (value, expected) => {
    expect(roundHalfToEven(value)).toBe(expected);
  });
});

describe('turnSign', () => {
  it.each([
    ['0,0 4,0 4,4', 1],
    ['0,0 4,0 4,-4', -1],
    ['0,0 4,0 8,0', 0],
  ])('%s: %i', (text, expected) => {
    const [a, b, c] = corners(text);
    expect(turnSign(a, b, c)).toBe(expected);
  });
});

describe('isCollinear', () => {
  it.each([
    ['0,0 2,1 4,2', true],
    ['0,0 4,2 2,1', true],
    ['0,0 2,1 4,3', false],
  ])('%s: %s', (text, expected) => {
    const [a, b, c] = corners(text);
    expect(isCollinear(a, b, c)).toBe(expected);
  });
});

describe('isSpike', () => {
  it.each([
    ['0,0 4,0 2,0', true],
    ['0,0 2,0 4,0', false],
    ['0,0 4,0 4,4', false],
  ])('%s: %s', (text, expected) => {
    const [a, b, c] = corners(text);
    expect(isSpike(a, b, c)).toBe(expected);
  });
});

describe('squaredDistanceFromLine', () => {
  it.each([
    ['2,3 0,0 4,0', 9],
    ['9,0 0,0 4,0', 0],
    ['2,3 1,1 1,1', 0],
  ])('%s: %i', (text, expected) => {
    const [point, start, end] = corners(text);
    expect(squaredDistanceFromLine(point, start, end)).toBe(expected);
  });
});

describe('segmentIntersection', () => {
  it.each([
    ['cuts a positive coordinate towards zero', '0,0 5,5 0,5 4,0', { x: 2, y: 2 }],
    ['cuts a negative coordinate towards zero', '0,0 -5,-5 0,-5 -4,0', { x: -2, y: -2 }],
    ['stays on the first segment', '0,0 2,0 4,-1 4,1', { x: 2, y: 0 }],
    ['is null for parallel segments', '0,0 4,0 0,1 4,1', null],
  ])('%s', (_name, text, expected) => {
    expect(segmentIntersection(...corners(text))).toEqual(expected);
  });
});

describe('segmentsCross', () => {
  it.each([
    ['0,0 4,4 0,4 4,0', true],
    ['0,0 4,4 4,4 8,0', false],
    ['0,0 1,1 0,4 4,0', false],
  ])('%s: %s', (text, expected) => {
    expect(segmentsCross(...corners(text))).toBe(expected);
  });
});

describe('closestPointOnSegment', () => {
  it.each([
    ['rounds a half to the even step', '5,0 0,0 5,5', { x: 2, y: 2 }],
    ['stays on the segment', '9,9 0,0 4,0', { x: 4, y: 0 }],
    ['is the start of a segment of no length', '9,9 1,2 1,2', { x: 1, y: 2 }],
  ])('%s', (_name, text, expected) => {
    const [point, start, end] = corners(text);
    expect(closestPointOnSegment(point, start, end)).toEqual(expected);
  });
});
