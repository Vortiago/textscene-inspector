import { describe, expect, it } from 'vitest';
import { missingFrameKey, storedAnimations } from './storedAnimations';
import { strToVar } from '../../../godot/variant/strToVar';

const FRAME = '{ "duration": 1.0, "texture": null }';
const animation = (frames: string, name = '&"walk"') =>
  `{ "frames": ${frames}, "loop": true, "name": ${name}, "speed": 5.0 }`;

const frameCounts = (text: string | undefined) => {
  const stored = storedAnimations(text);
  return stored && [...stored].map(([name, { frames }]) => [name, frames.length]);
};

// Godot 4.6.3 stores each list as it stands here, seen through the last frame it lets a sprite hold.
describe('storedAnimations', () => {
  it.each([
    ['dictionaries', `[${FRAME}, ${FRAME}]`, 2],
    ['a typed array', `Array[Dictionary]([${FRAME}, ${FRAME}])`, 2],
    ['resources', '[SubResource("1"), ExtResource("2")]', 2],
    ['a frame without duration', `[${FRAME}, { "texture": null }, ${FRAME}]`, 2],
    ['null frames', '[null, null]', 0],
    ['a number', '5', 0],
  ])('counts the frames of %s', (_case, frames, count) => {
    expect(frameCounts(`[${animation(frames)}]`)).toEqual([['walk', count]]);
  });

  it('reads a typed list of animations', () => {
    expect(frameCounts(`Array[Dictionary]([${animation('[]')}])`)).toEqual([['walk', 0]]);
  });

  it('stores a name that is no string as the empty name', () => {
    expect(frameCounts(`[${animation(`[${FRAME}]`, '5')}]`)).toEqual([['', 1]]);
    expect(frameCounts(`[${animation(`[${FRAME}]`, 'NodePath("walk")')}]`)).toEqual([['', 1]]);
  });

  it('keeps the last animation of a name', () => {
    const twice = `[${animation(`[${FRAME}, ${FRAME}]`)}, ${animation(`[${FRAME}]`, '"walk"')}]`;
    expect(frameCounts(twice)).toEqual([['walk', 1]]);
  });

  // resource_format_text.cpp:107
  it('keeps the reference text of a resource, its number id included', () => {
    const frames = '[SubResource("1"), ExtResource(2), Resource("res://a.tres")]';
    const stored = storedAnimations(`[${animation(frames)}]`)?.get('walk')?.frames;
    expect(stored?.map((frame) => 'resource' in frame && frame.resource?.path)).toEqual([
      'SubResource("1")',
      'ExtResource("2")',
      'res://a.tres',
    ]);
  });

  it('casts the speed and the loop of an animation', () => {
    const text = '[{ "frames": [], "loop": 0, "name": &"walk", "speed": "8.5" }]';
    expect(storedAnimations(text)?.get('walk')).toEqual({ frames: [], fps: 8.5, loop: false });
  });

  it('gives the default animation of the constructor where the property is absent', () => {
    expect(frameCounts(undefined)).toEqual([['default', 0]]);
  });

  it.each(['[]', 'null', '[1]', '[{ "name": &"walk" }]'])('stores no animation from %s', (text) => {
    expect(frameCounts(text)).toEqual([]);
  });

  it('gives null for text that Godot cannot read (error case)', () => {
    expect(storedAnimations('nonsense')).toBeNull();
  });
});

describe('missingFrameKey', () => {
  it('is undefined for a frame with each key', () => {
    expect(missingFrameKey(strToVar(FRAME))).toBeUndefined();
  });

  it('names the key that a frame lacks, and the first one for a value that is no Dictionary', () => {
    expect(missingFrameKey(strToVar('{ "texture": null }'))?.key).toBe('duration');
    expect(missingFrameKey(strToVar('null'))?.key).toBe('texture');
  });

  // sprite_frames.cpp:212-216
  it('takes a resource as a whole frame', () => {
    expect(missingFrameKey(strToVar('SubResource("1")'))).toBeUndefined();
  });
});
