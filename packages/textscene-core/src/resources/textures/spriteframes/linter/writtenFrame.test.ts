import { describe, expect, it } from 'vitest';
import { animatedSprite } from '../spriteFrames.testkit';
import { writtenFrame } from './writtenFrame';

describe('writtenFrame', () => {
  it('reads a frame past the first', () => {
    expect(writtenFrame(animatedSprite({ frame: '2' }))).toBe(2);
  });

  it('is null for frame 0, and for a node that writes none', () => {
    expect(writtenFrame(animatedSprite({ frame: '0' }))).toBeNull();
    expect(writtenFrame(animatedSprite({}))).toBeNull();
  });

  it('is null for a frame that the validator reports', () => {
    expect(writtenFrame(animatedSprite({ frame: '-1' }))).toBeNull();
    expect(writtenFrame(animatedSprite({ frame: 'two' }))).toBeNull();
  });
});
