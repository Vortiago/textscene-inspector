import { describe, expect, it } from 'vitest';
import { parseTresFile } from '../../../parser/parsedResource';
import { sceneTables } from '../../reading/reading.testkit';
import { decodeAnimatedTexture } from './decode';

describe('AnimatedTexture resource setters', () => {
  it('decodes default playback and retains a slot above the current count', () => {
    expect(decodeAnimatedTexture({ 'frame_6/texture': 'SubResource("later")' })).toMatchObject({
      frameCount: 1,
      startFrame: 0,
      speedScale: 1,
      pause: false,
      oneShot: false,
      durations: [],
    });
    expect(decodeAnimatedTexture({ 'frame_6/texture': 'SubResource("later")' }).textures[6]).toBe(
      'SubResource("later")'
    );
  });

  const section = '[sub_resource type="AnimatedTexture" id="Movie"]';
  const origins = {
    scene: (writes: string) => sceneTables(section + '\n' + writes).internalResources[0]!.data,
    resource: (writes: string) =>
      parseTresFile('[gd_resource type="AnimatedTexture" format=3]\n[resource]\n' + writes).properties,
    subresource: (writes: string) =>
      parseTresFile('[gd_resource type="Resource" format=3]\n' + section + '\n' + writes + '\n[resource]')
        .subResources[0]!.data,
  };
  for (const [origin, read] of Object.entries(origins)) {
    it('retains accepted frame count and index after a refused count in a ' + origin, () => {
      expect(decodeAnimatedTexture(read('frames = 3\ncurrent_frame = 2\nframes = 300'))).toMatchObject({
        frameCount: 3,
        startFrame: 2,
      });
    });

    it('stores the latest duration and retains speed after a refused write in a ' + origin, () => {
      const writes = 'speed_scale = -2\nspeed_scale = 1000\nframe_0/duration = 3\nframe_0/duration = -0.25';
      expect(decodeAnimatedTexture(read(writes))).toMatchObject({ speedScale: -2, durations: [-0.25] });
    });
  }

  it('keeps a start frame after the count shrinks and rejects an earlier out-of-range frame', () => {
    expect(decodeAnimatedTexture({ current_frame: '1', frames: '2' }).startFrame).toBe(0);
    const raw = sceneTables(
      '[sub_resource type="AnimatedTexture" id="Movie"]\nframes = 2\ncurrent_frame = 1\nframes = 1'
    ).internalResources[0]!;
    expect(decodeAnimatedTexture(raw.data)).toMatchObject({ frameCount: 1, startFrame: 1 });
  });

  it.each([
    ['-1001', 1],
    ['-1000', -1000],
    ['0', 0],
    ['999.99999', 1],
    ['1000', 1],
  ])('reads speed %s as %s', (raw, speed) => {
    expect(decodeAnimatedTexture({ speed_scale: String(raw) }).speedScale).toBe(speed);
  });

  it('stores only registered indexed properties and uses float32 durations', () => {
    const data = decodeAnimatedTexture({
      'frame_00/texture': 'SubResource("wrong")',
      'frame_256/duration': '12',
      'frame_255/duration': '-0.3',
      pause: 'true',
      one_shot: '1',
    });
    expect(data.textures).toHaveLength(0);
    expect(data.durations).toHaveLength(256);
    expect(data.durations[255]).toBe(Math.fround(-0.3));
    expect([data.pause, data.oneShot]).toEqual([true, true]);
  });
});
