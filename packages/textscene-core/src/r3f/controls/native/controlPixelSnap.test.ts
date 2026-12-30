/**
 * `controlPixelSnap.ts` against Godot 4.6.3's
 * `Control::_update_canvas_item_transform`. Expected values come from the C++
 * and from pixels measured through real Godot, never from our own renderer.
 */
import { describe, expect, it } from 'vitest';
import type { Rect2 } from '../../../godot/math/rect2';
import { storedReal } from '../../../godot/math/real';
import {
  builtControlOrigin,
  controlDrawTransformOf,
  controlInternalTransform,
  controlItemOrigin,
  snapControlsToPixelsEnabled,
  snappedControlOrigin,
  type ControlDrawTransform,
} from './controlPixelSnap';

/** The key `parseProjectSettings` produces, section prefix and all (`main/main.cpp:4577`). */
const SNAP_CONTROLS_TO_PIXELS_SETTING = 'gui/common/snap_controls_to_pixels';

const IDENTITY: ControlDrawTransform = { rotation: 0, scale: { x: 1, y: 1 }, pivot: { x: 0, y: 0 } };

describe('snapControlsToPixelsEnabled', () => {
  it('is on when the project says nothing (GLOBAL_DEF_BASIC(…, true))', () => {
    expect(snapControlsToPixelsEnabled(null)).toBe(true);
    expect(snapControlsToPixelsEnabled({})).toBe(true);
  });

  it('is off for the literal `false` Godot writes', () => {
    expect(snapControlsToPixelsEnabled({ [SNAP_CONTROLS_TO_PIXELS_SETTING]: 'false' })).toBe(false);
    expect(snapControlsToPixelsEnabled({ [SNAP_CONTROLS_TO_PIXELS_SETTING]: '  false  ' })).toBe(false);
  });

  it('is off for a ZERO too — `bool snap_controls = GLOBAL_GET(…)` booleanizes (main.cpp:4577, variant_op.cpp:1114-1122)', () => {
    expect(snapControlsToPixelsEnabled({ [SNAP_CONTROLS_TO_PIXELS_SETTING]: '0' })).toBe(false);
    expect(snapControlsToPixelsEnabled({ [SNAP_CONTROLS_TO_PIXELS_SETTING]: '0.0' })).toBe(false);
  });

  it('is on for any non-zero number — `booleanize` is `!is_zero()`, not a test against 1', () => {
    expect(snapControlsToPixelsEnabled({ [SNAP_CONTROLS_TO_PIXELS_SETTING]: '1' })).toBe(true);
    expect(snapControlsToPixelsEnabled({ [SNAP_CONTROLS_TO_PIXELS_SETTING]: '2' })).toBe(true);
    expect(snapControlsToPixelsEnabled({ [SNAP_CONTROLS_TO_PIXELS_SETTING]: '-1' })).toBe(true);
  });

  it('keeps the default for `true`, an empty value, and anything unrecognised', () => {
    expect(snapControlsToPixelsEnabled({ [SNAP_CONTROLS_TO_PIXELS_SETTING]: 'true' })).toBe(true);
    expect(snapControlsToPixelsEnabled({ [SNAP_CONTROLS_TO_PIXELS_SETTING]: '' })).toBe(true);
    expect(snapControlsToPixelsEnabled({ [SNAP_CONTROLS_TO_PIXELS_SETTING]: 'maybe' })).toBe(true);
  });

  it('ignores the bare key without the `[gui]` section prefix', () => {
    expect(snapControlsToPixelsEnabled({ 'common/snap_controls_to_pixels': 'false' })).toBe(true);
  });
});

describe('snappedControlOrigin', () => {
  it('floors `position + 0.5` on each axis for an untransformed Control', () => {
    // Measured through Godot 4.6.3: a ColorRect at offset 400.5 draws its
    // first solid row/column at 401, with no half-pixel blend.
    const origin = snappedControlOrigin({ x: 400.5, y: 306.5 }, IDENTITY, true);

    expect(origin).toEqual({ x: 401, y: 307 });
  });

  it('floors rather than rounds toward zero on a negative axis', () => {
    expect(snappedControlOrigin({ x: -0.6, y: -0.5 }, IDENTITY, true)).toEqual({ x: -1, y: 0 });
    expect(snappedControlOrigin({ x: -1.5, y: -2.75 }, IDENTITY, true)).toEqual({ x: -1, y: -3 });
  });

  it('leaves a whole position untouched', () => {
    expect(snappedControlOrigin({ x: 100, y: -50 }, IDENTITY, true)).toEqual({ x: 100, y: -50 });
  });

  it('snaps at every multiple of 45°, where `sin(rotation * 4)` vanishes', () => {
    for (const eighth of [0, 1, 2, 3, 4, -1, -3]) {
      const rotation = (eighth * Math.PI) / 4;
      const origin = snappedControlOrigin({ x: 10.5, y: 20.5 }, { ...IDENTITY, rotation }, true);

      expect(origin, `rotation ${rotation}`).toEqual({ x: 11, y: 21 });
    }
  });

  it('leaves the position alone at any other angle', () => {
    for (const rotation of [0.3, Math.PI / 6, -1.2]) {
      const origin = snappedControlOrigin({ x: 10.5, y: 20.5 }, { ...IDENTITY, rotation }, true);

      expect(origin, `rotation ${rotation}`).toEqual({ x: 10.5, y: 20.5 });
    }
  });

  it('still snaps just inside the epsilon, and stops just outside it', () => {
    // |sin(4r)| < 0.00001 → r within ~2.5e-6 rad of a multiple of 45°.
    const inside = snappedControlOrigin({ x: 10.5, y: 10.5 }, { ...IDENTITY, rotation: 1e-6 }, true);
    const outside = snappedControlOrigin({ x: 10.5, y: 10.5 }, { ...IDENTITY, rotation: 1e-4 }, true);

    expect(inside).toEqual({ x: 11, y: 11 });
    expect(outside).toEqual({ x: 10.5, y: 10.5 });
  });

  it('snaps the SUM of the position and the internal translation, returning the outer half', () => {
    // Measured through Godot 4.6.3: a ColorRect at (100, 100) with
    // pivot_offset (10.25, 10.25) and scale (2, 2) draws its top-left at
    // exactly 90, floor(100 - 10.25 + 0.5), not at 89.75. The internal
    // translation is `pivot - basis * pivot` = -10.25 (control.cpp:720-725).
    const transform: ControlDrawTransform = {
      rotation: 0,
      scale: { x: 2, y: 2 },
      pivot: { x: 10.25, y: 10.25 },
    };
    const origin = snappedControlOrigin({ x: 100, y: 100 }, transform, true);

    expect(origin.x).toBeCloseTo(100.25);
    expect(origin.y).toBeCloseTo(100.25);
  });

  it('ignores the pivot of an identity basis, whose internal translation is zero', () => {
    const origin = snappedControlOrigin(
      { x: 400.5, y: 306.5 },
      { ...IDENTITY, pivot: { x: 37.5, y: -12.25 } },
      true
    );

    expect(origin.x).toBeCloseTo(401);
    expect(origin.y).toBeCloseTo(307);
  });

  it('rotates the pivot through the Transform2D basis (+90° maps (x, y) to (-y, x))', () => {
    // The internal translation is (10.25, 0) - (0, 10.25) = (10.25, -10.25):
    // floor(0.3 + 10.25 + 0.5) - 10.25 = 0.75 and floor(0.7 - 10.25 + 0.5) + 10.25 = 0.25.
    const transform: ControlDrawTransform = {
      rotation: Math.PI / 2,
      scale: { x: 1, y: 1 },
      pivot: { x: 10.25, y: 0 },
    };
    const origin = snappedControlOrigin({ x: 0.3, y: 0.7 }, transform, true);

    expect(origin.x).toBeCloseTo(0.75);
    expect(origin.y).toBeCloseTo(0.25);
  });

  it('snaps a zero pivot as an untransformed Control, however the basis is built', () => {
    const transform: ControlDrawTransform = {
      rotation: Math.PI / 4,
      scale: { x: 4, y: -2 },
      pivot: { x: 0, y: 0 },
    };

    expect(snappedControlOrigin({ x: 10.5, y: 20.5 }, transform, true)).toEqual({ x: 11, y: 21 });
  });

  it('returns the position verbatim when the project disabled the snap', () => {
    expect(snappedControlOrigin({ x: 400.5, y: 306.5 }, IDENTITY, false)).toEqual({ x: 400.5, y: 306.5 });
  });

  it('does not snap a non-finite rotation, matching the float comparison it ports', () => {
    const origin = snappedControlOrigin({ x: 10.5, y: 10.5 }, { ...IDENTITY, rotation: Number.NaN }, true);

    expect(origin).toEqual({ x: 10.5, y: 10.5 });
  });

  it('reads only x and y off the position, so a solved Rect2 passes straight in', () => {
    const rect: Rect2 = { x: 1.5, y: 2.5, w: 80, h: 40 };

    expect(snappedControlOrigin(rect, IDENTITY, true)).toEqual({ x: 2, y: 3 });
  });
});

describe('controlDrawTransformOf', () => {
  const control = {
    rotation: 1,
    scale: { x: 2, y: 3 },
    pivotOffset: { x: 4, y: 0 },
    pivotOffsetRatio: { x: 0.5, y: 0 },
  };

  it('reads the authored rotation and scale, and the pivot of the rect size', () => {
    expect(controlDrawTransformOf(control, { w: 10, h: 10 })).toEqual({
      rotation: 1,
      scale: { x: 2, y: 3 },
      pivot: { x: 9, y: 0 },
    });
  });

  it('draws a container child at rotation 0 and scale 1', () => {
    const { rotation, scale } = controlDrawTransformOf(control, { w: 10, h: 10 }, { resets: true });

    expect({ rotation, scale }).toEqual({ rotation: 0, scale: { x: 1, y: 1 } });
  });
});

describe('controlItemOrigin', () => {
  it('snaps the origin of a Control with no own transform to whole pixels', () => {
    expect(controlItemOrigin({ x: 7.7, y: 7.2 }, IDENTITY, true)).toEqual({ x: 8, y: 7 });
  });
});

describe('controlDrawTransformOf', () => {
  it('sums the pivot in float, as get_combined_pivot_offset does', () => {
    const { pivot } = controlDrawTransformOf(
      { pivotOffset: { x: 0.1, y: 0 }, pivotOffsetRatio: { x: 0.5, y: 0.3 } },
      { w: 100.3, h: 7.1 }
    );
    expect(pivot).toEqual({
      x: Math.fround(Math.fround(0.1) + Math.fround(Math.fround(0.5) * Math.fround(100.3))),
      y: Math.fround(Math.fround(0.3) * Math.fround(7.1)),
    });
  });
});

describe('builtControlOrigin', () => {
  it.each([
    [10.5, true, 11],
    [-10.5, true, -10],
    [10.4, false, 10.4],
  ])('puts a Control at %s, snap %s, at %s', (at, snapEnabled, origin) => {
    expect(builtControlOrigin({ x: at, y: at }, snapEnabled)).toEqual({ x: origin, y: origin });
  });
});

describe('controlInternalTransform', () => {
  it('turns and scales about the pivot in float, as Godot 4.6.3 gives get_transform()', () => {
    const internal = controlInternalTransform({
      rotation: 0.7,
      scale: { x: 1.5, y: 0.75 },
      pivot: { x: 10.3, y: 5.7 },
    });
    const { a, b, c, d, tx, ty } = internal;
    expect([a, b, c, d, tx, ty]).toEqual([
      storedReal(1.147263288498),
      storedReal(0.966326475143),
      storedReal(-0.483163237572),
      storedReal(0.573631644249),
      storedReal(1.237217903137),
      storedReal(-7.522863388062),
    ]);
  });

  it('is the identity with no turn and unit scale, whatever the pivot', () => {
    const { a, b, c, d, tx, ty } = controlInternalTransform({
      rotation: 0,
      scale: { x: 1, y: 1 },
      pivot: { x: 10.3, y: 5.7 },
    });
    expect([a, b, c, d, tx, ty]).toEqual([1, 0, -0, 1, 0, 0]);
  });

  it('carries a NaN rotation into the basis and the origin', () => {
    const { a, tx } = controlInternalTransform({
      rotation: NaN,
      scale: { x: 1, y: 1 },
      pivot: { x: 1, y: 1 },
    });
    expect([a, tx]).toEqual([NaN, NaN]);
  });
});
