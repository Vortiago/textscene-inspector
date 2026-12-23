import { groundedArm } from '../../../linter/ruleArms';
import type { RawNode, TscnInternalResource } from '../../../parser/types';

export const TEST_ARM = groundedArm('test-arm', { kind: 'configuration-warning' });

/** Holds each key that Godot needs. */
export const FRAME = '{ "duration": 1.0, "texture": null }';

export const animation = (frames: string, name = '&"walk"') =>
  `{ "frames": ${frames}, "loop": true, "name": ${name}, "speed": 5.0 }`;

export const clip = (name: string, frameCount: number) =>
  animation(`[${Array(frameCount).fill(FRAME).join(', ')}]`, `&"${name}"`);

/** The line that holds the {@link spriteFrames} of the file. */
export const HOLDS_FRAMES = { sprite_frames: 'SubResource("1")' };

export function spriteFrames(animations?: string): TscnInternalResource {
  return { id: '1', type: 'SpriteFrames', data: animations === undefined ? {} : { animations } };
}

export function animatedSprite(rawProperties: Record<string, string>): RawNode {
  return { name: 'S', type: 'AnimatedSprite3D', children: [], rawProperties };
}
