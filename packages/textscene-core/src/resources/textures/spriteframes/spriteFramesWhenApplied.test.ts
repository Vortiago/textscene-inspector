import { describe, expect, it } from 'vitest';
import { overlayPropertyWrites } from '../../../parser/overridePropertyWrites';
import { spriteFramesWhenApplied } from './spriteFramesWhenApplied';

describe('spriteFramesWhenApplied', () => {
  it('answers the frames written above the key', () => {
    const texts = { sprite_frames: 'SubResource("1")', animation: '&"run"' };
    expect(spriteFramesWhenApplied(texts, 'animation')).toBe('SubResource("1")');
  });

  it('answers nothing for frames written below the key', () => {
    const texts = { animation: '&"run"', sprite_frames: 'SubResource("1")' };
    expect(spriteFramesWhenApplied(texts, 'animation')).toBeUndefined();
  });

  it('answers the frames below the file text of a key a later write sets again', () => {
    const file = { animation: '&"run"', sprite_frames: 'SubResource("1")' };
    const texts = overlayPropertyWrites(file, { animation: '&"idle"' });
    expect(spriteFramesWhenApplied(texts, 'animation')).toBe('SubResource("1")');
  });

  it('answers nothing for null frames', () => {
    expect(
      spriteFramesWhenApplied({ sprite_frames: 'null', animation: '&"run"' }, 'animation')
    ).toBeUndefined();
  });
});
