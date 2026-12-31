import { describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import { CollisionPolygon2DBuildMode } from '../../../../godot/scene/collisionPolygon2d';
import { vector2Elements } from '../../../../resources/shapes/packedArray';
import { polygonParts } from './polygonParts';

const { BUILD_SOLIDS, BUILD_SEGMENTS } = CollisionPolygon2DBuildMode;
const TEAL = { r: 0, g: 0.6, b: 0.7, a: 0.42 };
const points = (...xy: number[]) => Float32Array.from(xy);
const L_SHAPE = points(-30, -20, 30, -20, 30, 0, 0, 0, 0, 25, -30, 25);
const REVERSED_L_SHAPE = points(-30, 25, 0, 25, 0, 0, 30, 0, 30, -20, -30, -20);

const solid = (polygon: Float32Array) =>
  polygonParts({ polygon, build_mode: BUILD_SOLIDS, one_way_collision: false }, {});
const kindsOf = (parts: ReturnType<typeof polygonParts>) =>
  parts.map(({ drawing }) => drawing.map(({ kind }) => kind));

describe('polygonParts', () => {
  // The pieces and colours are what Godot 4.6.3 printed for the same polygon.
  it('fills the convex pieces, each in the next hue, under the outline', () => {
    const parts = solid(L_SHAPE);

    expect(parts).toMatchObject([
      {
        colour: rgba(0.9, 0.1424, 0.1, 0.5),
        drawing: [{ kind: 'fill', points: vectors(-30, -20, 30, -20, 30, 0, 0, 0) }],
      },
      {
        colour: rgba(0.4848, 0.1, 0.9, 0.5),
        drawing: [{ kind: 'fill', points: vectors(-30, 25, -30, -20, 0, 0, 0, 25) }],
      },
      {
        colour: TEAL,
        drawing: [{ kind: 'hairline', points: [...vector2Elements(L_SHAPE), { x: -30, y: -20 }] }],
      },
    ]);
  });

  it('fills a polygon of the other winding too', () => {
    expect(kindsOf(solid(REVERSED_L_SHAPE))).toEqual([['fill'], ['fill'], ['hairline']]);
  });

  it('draws the outline alone in segments mode', () => {
    const parts = polygonParts(
      { polygon: L_SHAPE, build_mode: BUILD_SEGMENTS, one_way_collision: false },
      {}
    );

    expect(kindsOf(parts)).toEqual([['hairline']]);
  });

  it('fills the two pieces that Godot finds in a polygon that crosses itself', () => {
    const parts = solid(points(0, 0, 40, 40, 40, 0, 0, 40));
    const [first, second] = parts;

    expect(kindsOf(parts)).toEqual([['fill'], ['fill'], ['hairline']]);
    expect(first!.drawing[0]!.points).toEqual(vectors(0, 40, 0, 0, 40, 40));
    expect(second!.drawing[0]!.points).toEqual(vectors(0, 40, 40, 40, 40, 0));
  });

  it('draws the outline alone, and warns, for a polygon whose pieces take too long to find', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});

    expect(kindsOf(solid(comb(4000)))).toEqual([['hairline']]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('8002 points'));
    warn.mockRestore();
  });

  it.each([
    ['none', points()],
    ['two', points(-30, 0, 30, 0)],
  ])('draws nothing for %s of the three points it needs', (_count, polygon) => {
    expect(solid(polygon)).toEqual([]);
  });

  it('draws the opaque 3 px one-way arrow over the outline', () => {
    const parts = polygonParts({ polygon: L_SHAPE, build_mode: BUILD_SEGMENTS, one_way_collision: true }, {});

    expect(parts[1]).toMatchObject({
      colour: { ...TEAL, a: 1 },
      drawing: [{ kind: 'stroke', width: 3, points: vectors(0, 0, 0, 20) }, { kind: 'fill' }],
    });
  });

  it('draws the one-way arrow for a polygon of too few points', () => {
    const parts = polygonParts({ polygon: points(), build_mode: BUILD_SOLIDS, one_way_collision: true }, {});

    expect(kindsOf(parts)).toEqual([['stroke', 'fill']]);
  });
});

/** A polygon with a reflex corner beside each of its teeth. */
function comb(teeth: number) {
  const edge = Array.from({ length: teeth * 2 }, (_, i) => [i, i % 2 === 0 ? 0 : 10]).flat();
  return points(...edge, teeth * 2, 20, 0, 20);
}

function vectors(...components: number[]) {
  return vector2Elements(points(...components));
}

function rgba(...channels: [number, number, number, number]) {
  const [r, g, b, a] = channels.map((channel) => expect.closeTo(channel, 5));
  return { r, g, b, a };
}
