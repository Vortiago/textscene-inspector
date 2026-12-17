/**
 * The name `set_sprite_frames` leaves on a sprite that held `name` (animated_sprite_2d.cpp:318-326).
 * @canonical The animation an AnimatedSprite2D holds once a SpriteFrames is set
 */
export function animationAfterFrames(animations: ReadonlyMap<string, unknown>, name: string): string {
  return animations.has(name) ? name : (animations.keys().next().value ?? '');
}
