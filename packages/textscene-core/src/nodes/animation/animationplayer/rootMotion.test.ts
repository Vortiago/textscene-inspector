import { describe, expect, it } from 'vitest';
import type { GodotAnimation } from './animationResolver';
import { parseTracks } from './trackParser';
import { rootMotionTrackOf, withoutRootMotion } from './rootMotion';

const KEYS: Record<string, string> = {
  position_3d: 'PackedFloat32Array(0, 1, 1, 2, 3)',
  rotation_3d: 'PackedFloat32Array(0, 1, 0, 0, 0, 1)',
  scale_3d: 'PackedFloat32Array(0, 1, 2, 2, 2)',
  value: '{\n"times": PackedFloat32Array(0),\n"values": [Vector3(1, 2, 3)]\n}',
};

/** Each entry is `[type, path]`. */
function animationOf(...tracks: [type: string, path: string][]): GodotAnimation {
  const data = Object.fromEntries(
    tracks.flatMap(([type, path], i) => [
      [`tracks/${i}/type`, `"${type}"`],
      [`tracks/${i}/path`, `NodePath("${path}")`],
      [`tracks/${i}/keys`, KEYS[type]!],
    ])
  );
  return { name: 'walk', length: 2, loopMode: 1, step: 0.1, tracks: parseTracks(data) };
}

const playedTypes = (animation: GodotAnimation) => animation.tracks.map(({ type }) => type);

describe('withoutRootMotion', () => {
  it.each(['position_3d', 'rotation_3d', 'scale_3d'])('leaves out a %s track at the path', (type) => {
    expect(playedTypes(withoutRootMotion(animationOf([type, 'Box']), 'Box'))).toEqual([]);
  });

  it('leaves out every transform track at the path', () => {
    const animation = animationOf(['position_3d', 'Box'], ['rotation_3d', 'Box'], ['scale_3d', 'Box']);
    expect(playedTypes(withoutRootMotion(animation, 'Box'))).toEqual([]);
  });

  it.each([
    ['Box:position', 'Box'],
    ['Box:position', 'Box:position'],
  ])('keeps a value track at "%s" for the root motion track "%s"', (path, rootMotionTrack) => {
    expect(playedTypes(withoutRootMotion(animationOf(['value', path]), rootMotionTrack))).toEqual(['value']);
  });

  it.each([
    ['Box/', 'Box'],
    ['Skeleton3D:Hip', 'Skeleton3D:Hip'],
  ])('leaves out a track at "%s" for "%s"', (path, rootMotionTrack) => {
    expect(playedTypes(withoutRootMotion(animationOf(['position_3d', path]), rootMotionTrack))).toEqual([]);
  });

  it.each([
    ['Box', ''],
    ['Box', './Box'],
    ['./Box', 'Box'],
    ['Box/Lid', 'Box'],
    ['Skeleton3D:Leg', 'Skeleton3D:Hip'],
    ['Skeleton3D:Hip', 'Skeleton3D'],
    ['Skeleton3D', 'Skeleton3D:Hip'],
    ['Skeleton3D:Hip:x', 'Skeleton3D:Hip'],
  ])('keeps a track at "%s" for "%s"', (path, rootMotionTrack) => {
    expect(playedTypes(withoutRootMotion(animationOf(['position_3d', path]), rootMotionTrack))).toEqual([
      'position_3d',
    ]);
  });

  it('keeps the declared length', () => {
    expect(withoutRootMotion(animationOf(['position_3d', 'Box']), 'Box').length).toBe(2);
  });
});

describe('rootMotionTrackOf', () => {
  it.each([
    ['NodePath("Rig/Skeleton3D:Hip")', 'Rig/Skeleton3D:Hip'],
    ['"Box"', 'Box'],
    ['NodePath("Rig//Box/")', 'Rig/Box'],
    ['NodePath("Box::x")', ''],
    ['NodePath("")', ''],
    ['42', ''],
    [undefined, ''],
  ])('reads %s as "%s"', (written, path) => {
    expect(rootMotionTrackOf(written === undefined ? {} : { root_motion_track: written })).toBe(path);
  });
});
