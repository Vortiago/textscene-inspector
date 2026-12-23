import { describe, expect, it } from 'vitest';
import { validatorRegistry } from '../../../linter/ValidatorRegistry';
import { checkerFor, expectAccepted, expectError } from '../../../linter/testing/validatorCheck';
import './linterValidators';

const check = checkerFor('SpriteFrames');
const animation = (frames: string) => `{ "frames": ${frames}, "loop": true, "name": &"a", "speed": 5.0 }`;
const WALK = animation('[{ "duration": 1.0, "texture": SubResource("1") }]');

describe('SpriteFrames animations', () => {
  it.each([
    ['name', 'sprite_frames.cpp:200'],
    ['speed', 'sprite_frames.cpp:201'],
    ['loop', 'sprite_frames.cpp:202'],
    ['frames', 'sprite_frames.cpp:203'],
  ])('errors on an animation without %s, which _set_animations drops (%s)', (key, guard) => {
    const incomplete = animation('[]').replace(`"${key}":`, `"no_${key}":`);
    expectError(check('animations', `[${WALK}, ${incomplete}]`), 'animation 1', `"${key}"`, guard);
  });

  it.each([
    ['texture', '{ "duration": 1.0 }', 'sprite_frames.cpp:222'],
    ['duration', '{ "texture": null }', 'sprite_frames.cpp:223'],
    ['texture', '5', 'sprite_frames.cpp:222'],
    ['texture', 'null', 'sprite_frames.cpp:222'],
  ])('errors on a frame without %s: %s (%s)', (key, frame, guard) => {
    const value = `[${animation(`[{ "duration": 1.0, "texture": null }, ${frame}]`)}]`;
    expectError(check('animations', value), 'frame 1 of animation 0', `"${key}"`, guard);
  });

  it('errors on an incomplete animation in an array typed as Variants', () => {
    expectError(check('animations', 'Array[Variant]([{ "name": &"a" }])'), 'animation 0', '"speed"');
  });

  it('errors on an element that is no Dictionary, which reads as an empty one', () => {
    expectError(check('animations', `[5, ${WALK}]`), 'animation 0', '"name"', 'sprite_frames.cpp:200');
  });

  it.each([
    ['no animation', '[]'],
    ['the value Godot writes', `[${WALK}]`],
    ['StringName keys, which look up as strings', `[${WALK.replaceAll(/"(\w+)":/g, '&"$1":')}]`],
    ['a bare resource as a frame (sprite_frames.cpp:212-216)', `[${animation('[ExtResource("1")]')}]`],
    ['frames that are no array, which read as none', `[${animation('5')}]`],
    ['an animation typed with a Variant side', `[Dictionary[String, Variant](${WALK})]`],
    ['frames typed as Variants', `Array[Variant]([${animation('Array[Variant]([])')}])`],
  ])('takes %s', (_case, value) => {
    expectAccepted(check('animations', value));
  });

  it('says nothing on a duration below 0.01, which the setter raises (sprite_frames.cpp:225)', () => {
    expectAccepted(check('animations', `[${animation('[{ "duration": 0.0, "texture": null }]')}]`));
  });

  it('errors on a value that is no array', () => {
    expectError(check('animations', '{}'), 'Array literal');
  });

  it('cites the guards', () => {
    expect(validatorRegistry.declarationFor('SpriteFrames', 'animations')!.grounding).toEqual({
      kind: 'enforced',
      cite: 'sprite_frames.cpp:200-203, sprite_frames.cpp:222-223',
    });
  });
});
