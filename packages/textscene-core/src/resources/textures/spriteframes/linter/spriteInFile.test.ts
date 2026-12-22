import { describe, expect, it } from 'vitest';
import type { TscnInternalResource } from '../../../../parser/types';
import { spriteInFile } from './spriteInFile';

const FRAMES: TscnInternalResource = {
  id: '1',
  type: 'SpriteFrames',
  data: { animations: '[{ "frames": [null], "loop": true, "name": &"walk", "speed": 5.0 }]' },
};

describe('spriteInFile', () => {
  it('replays the lines on the SpriteFrames of the file', () => {
    const sprite = spriteInFile([['sprite_frames', 'SubResource("1")']], [FRAMES]);
    expect(sprite?.animation).toBe('walk');
    expect(sprite?.clip()?.frames).toEqual([]);
  });

  it('reads the list of a SpriteFrames once for the sprites that share it', () => {
    const clip = () => spriteInFile([['sprite_frames', 'SubResource("1")']], [FRAMES])?.clip();
    expect(clip()).toBeDefined();
    expect(clip()).toBe(clip());
  });

  it('replays a sprite that holds no SpriteFrames', () => {
    expect(spriteInFile([['frame', '2']], [])?.frame).toBe(0);
  });

  it.each(['ExtResource("1")', 'SubResource("2")'])(
    'gives null for %s, which the file does not hold',
    (ref) => {
      expect(spriteInFile([['sprite_frames', ref]], [FRAMES])).toBeNull();
    }
  );

  it('gives null for a resource of another type, and for text it cannot read (error case)', () => {
    const lines = [['sprite_frames', 'SubResource("1")']] as const;
    expect(spriteInFile(lines, [{ ...FRAMES, type: 'Texture2D' }])).toBeNull();
    expect(spriteInFile(lines, [{ ...FRAMES, data: { animations: 'nonsense' } }])).toBeNull();
  });
});
