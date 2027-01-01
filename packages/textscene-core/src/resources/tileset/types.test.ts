import { describe, expect, it } from 'vitest';
import { atlasFrameCoords } from './types';

describe('atlasFrameCoords', () => {
  const start = { x: 4, y: 2 };
  const sizeInAtlas = { x: 2, y: 3 };
  const animation = { columns: 2, separation: { x: 1, y: 2 } };

  it('leaves frame zero at the tile coordinates', () => {
    expect(atlasFrameCoords(start, { sizeInAtlas, animation }, 0)).toEqual(start);
  });

  it('wraps after the last column and counts separation in atlas cells', () => {
    expect(atlasFrameCoords(start, { sizeInAtlas, animation }, 3)).toEqual({ x: 7, y: 7 });
  });

  it('keeps all frames on one row for zero columns', () => {
    const tile = { sizeInAtlas, animation: { ...animation, columns: 0 } };
    expect(atlasFrameCoords(start, tile, 3)).toEqual({ x: 13, y: 2 });
  });

  it('leaves a static tile at its start even if asked for another frame', () => {
    expect(atlasFrameCoords(start, { sizeInAtlas, animation: null }, 1)).toEqual(start);
  });
});
