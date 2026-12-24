import { describe, expect, it } from 'vitest';
import { nextWrite } from '../writeOrder';
import { PosePlace } from './posePlace';

describe('PosePlace', () => {
  it('stands before each write until it is renewed, and then after each one', () => {
    const place = new PosePlace();
    const before = nextWrite();
    expect(place.writtenAt).toBeLessThan(before);
    place.renew();
    expect(place.writtenAt).toBeGreaterThan(before);
  });

  it('keeps its place while it is held, until it is renewed', () => {
    const place = new PosePlace();
    place.renew();
    const { writtenAt } = place;
    place.hold();
    expect([place.isHeld, place.writtenAt]).toEqual([true, writtenAt]);
    place.renew();
    expect([place.isHeld, place.writtenAt > writtenAt]).toEqual([false, true]);
  });

  it('gives a key that moved on a place of its own, until it is renewed', () => {
    const place = new PosePlace();
    place.renew();
    const between = nextWrite();
    const moved = place.moveOn('a');
    place.hold();
    expect([moved > between, place.of('a'), place.of('b')]).toEqual([true, moved, place.writtenAt]);
    place.renew();
    expect(place.of('a')).toBe(place.writtenAt);
  });
});
