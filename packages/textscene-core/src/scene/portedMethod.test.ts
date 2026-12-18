import { describe, expect, it } from 'vitest';
import { resourceArgument } from './portedMethod';
import { variant } from './variant';

const NAME = 'AnimatedSprite2D::set_sprite_frames';

describe('resourceArgument', () => {
  it('takes a resource', () => {
    const frames = variant('ExtResource("1")');
    expect(resourceArgument(frames, NAME, 1)).toBe(frames);
  });

  it('takes null', () => {
    const none = variant('null');
    expect(resourceArgument(none, NAME, 1)).toBe(none);
  });

  it('refuses an int as Godot does', () => {
    expect(() => resourceArgument(5, NAME, 1)).toThrow(
      `${NAME}: Cannot convert argument 1 from int to Object.`
    );
  });
});
