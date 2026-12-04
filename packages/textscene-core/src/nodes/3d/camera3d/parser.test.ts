/**
 * Camera3D parser tests
 */

import { describe, it, expect } from 'vitest';
import { parseCamera3D } from './parser';

import { heading } from '../../../parser/testing/parserKit';
import { Camera3DProjectionType, Camera3DKeepAspect } from '../../../godot/scene/camera3d';

describe('Camera3D Parser', () => {
  describe('parseCamera3D', () => {
    it('should parse perspective camera with defaults', () => {
      const props = parseCamera3D(heading('Camera3D', { name: 'Camera' }), {});

      expect(props.projection).toBe(Camera3DProjectionType.PERSPECTIVE);
      expect(props.fov).toBe(75.0);
      expect(props.near).toBe(0.05);
      expect(props.far).toBe(4000.0);
      expect(props.keep_aspect).toBe(Camera3DKeepAspect.KEEP_HEIGHT);
      expect(props.current).toBe(false);
    });

    it('should parse perspective camera with custom values', () => {
      const props = parseCamera3D(heading('Camera3D', { name: 'Camera' }), {
        projection: '0',
        fov: '60.0',
        near: '0.1',
        far: '1000.0',
        keep_aspect: '1',
        current: 'true',
      });

      expect(props.projection).toBe(Camera3DProjectionType.PERSPECTIVE);
      expect(props.fov).toBe(60.0);
      expect(props.near).toBe(0.1);
      expect(props.far).toBe(1000.0);
      expect(props.keep_aspect).toBe(Camera3DKeepAspect.KEEP_HEIGHT);
      expect(props.current).toBe(true);
    });

    it('should parse orthographic camera', () => {
      const props = parseCamera3D(heading('Camera3D', { name: 'OrthoCamera' }), {
        projection: '1',
        size: '10.0',
        near: '0.1',
        far: '100.0',
        keep_aspect: '0',
      });

      expect(props.projection).toBe(Camera3DProjectionType.ORTHOGONAL);
      expect(props.size).toBe(10.0);
      expect(props.near).toBe(0.1);
      expect(props.far).toBe(100.0);
      expect(props.keep_aspect).toBe(Camera3DKeepAspect.KEEP_WIDTH);
    });

    it('should parse frustum offset', () => {
      const props = parseCamera3D(heading('Camera3D', { name: 'Camera' }), {
        frustum_offset: 'Vector2(1.5, -2.0)',
      });

      expect(props.frustum_offset.x).toBe(1.5);
      expect(props.frustum_offset.y).toBe(-2.0);
    });

    it('should parse frustum offset with scientific notation', () => {
      const props = parseCamera3D(heading('Camera3D', { name: 'Camera' }), {
        frustum_offset: 'Vector2(1.5e-3, -2.0E+2)',
      });

      expect(props.frustum_offset.x).toBe(0.0015);
      expect(props.frustum_offset.y).toBe(-200.0);
    });

    it('should parse h_offset and v_offset', () => {
      const props = parseCamera3D(heading('Camera3D', { name: 'Camera' }), {
        h_offset: '5.0',
        v_offset: '-3.0',
      });

      expect(props.h_offset).toBe(5.0);
      expect(props.v_offset).toBe(-3.0);
    });

    it('should parse cull_mask and doppler_tracking', () => {
      const props = parseCamera3D(heading('Camera3D', { name: 'Camera' }), {
        cull_mask: '1023',
        doppler_tracking: '2',
      });

      expect(props.cull_mask).toBe(1023);
      expect(props.doppler_tracking).toBe(2);
    });

    it('should parse PROJECTION_FRUSTUM mode', () => {
      const props = parseCamera3D(heading('Camera3D', { name: 'Camera' }), {
        projection: '2',
      });

      expect(props.projection).toBe(Camera3DProjectionType.FRUSTUM);
    });

    it('reads an out-of-range keep_aspect as KEEP_HEIGHT, as Godot does', () => {
      const props = parseCamera3D(heading('Camera3D', { name: 'Camera' }), {
        keep_aspect: '2',
      });

      expect(props.keep_aspect).toBe(Camera3DKeepAspect.KEEP_HEIGHT);
    });
  });
});

describe('a projection value the tokenizer cannot read', () => {
  it('keeps the default rather than reading a prefix of it', () => {
    // `parseInt('1abc', 10)` is 1, so a prefix read selects the orthogonal projection for a
    // token Godot cannot load.
    const props = parseCamera3D(heading('Camera3D', { name: 'Camera' }), {
      projection: '1abc',
    });

    expect(props.projection).toBe(Camera3DProjectionType.PERSPECTIVE);
  });

  it('reads the keep-aspect mode the same way', () => {
    const props = parseCamera3D(heading('Camera3D', { name: 'Camera' }), {
      keep_aspect: '0abc',
    });

    expect(props.keep_aspect).toBe(Camera3DKeepAspect.KEEP_HEIGHT);
  });
});

it('keeps which lens keys follow attributes, including across an override', () => {
  const h = heading('Camera3D');
  const raw = { fov: '60', attributes: 'SubResource("Lens")', near: '3' };
  const base = parseCamera3D(h, raw);
  expect(base.writtenAfterAttributes).toEqual({ fov: false, near: true, far: false });
  const write = { fov: '45' };
  const changed = parseCamera3D(h, { ...raw, ...write }, { held: base, written: write });
  expect(changed.writtenAfterAttributes).toEqual({ fov: true, near: true, far: false });
  const replacement = { attributes: 'SubResource("Other")', far: '20' };
  const replaced = parseCamera3D(h, { ...raw, ...replacement }, { held: changed, written: replacement });
  expect(replaced.writtenAfterAttributes).toEqual({ fov: false, near: false, far: true });
});

it.each(['garbage', 'inf', '-inf', 'inf_neg', '1e999', '-1e999'])(
  'refuses a node FOV of %s after physical attributes',
  (fov) => {
    const properties = parseCamera3D(heading('Camera3D'), { attributes: 'SubResource("Lens")', fov });
    expect(properties.writtenAfterAttributes?.fov).toBe(false);
  }
);

it.each(['null', '"not a number"', 'Vector2(1, 2)', '&"63"', 'false'])(
  'keeps the preceding FOV when the setter receives %s as zero',
  (fov) => {
    const properties = parseCamera3D(heading('Camera3D'), { attributes: 'SubResource("Lens")', fov });
    expect(properties.writtenAfterAttributes?.fov).toBe(false);
  }
);

it.each([
  ['"60"', 60],
  ['"61suffix"', 61],
  [String.raw`"\u0036\u0032"`, 62],
  ['true', 1],
  ['179', 179],
] as const)('applies the converted FOV %s after physical attributes', (fov, expected) => {
  const properties = parseCamera3D(heading('Camera3D'), { attributes: 'SubResource("Lens")', fov });
  expect(properties.fov).toBe(expected);
  expect(properties.writtenAfterAttributes?.fov).toBe(true);
});

it.each([undefined, 'SubResource("Lens")'])(
  'uses the drawable default for NaN with attributes %s',
  (attributes) => {
    const properties = parseCamera3D(heading('Camera3D'), { ...(attributes && { attributes }), fov: 'nan' });
    expect(properties.fov).toBe(75);
    expect(properties.writtenAfterAttributes?.fov).toBe(attributes !== undefined);
  }
);

it.each(['nan', 'inf', '1e39', '"1e400"'])(
  'keeps drawable defaults for camera planes that store %s outside the finite range',
  (raw) => {
    const camera = parseCamera3D(heading('Camera3D'), { near: raw, far: raw });
    expect(camera).toMatchObject({ near: 0.05, far: 4000 });
  }
);

it('stores a file plane at zero when it underflows real_t', () => {
  expect(parseCamera3D(heading('Camera3D'), { near: '1e-50' }).near).toBe(0);
});
