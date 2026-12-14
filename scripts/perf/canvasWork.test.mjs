import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { canvasCommands, canvasMotion, canvasOptions, canvasReadback, canvasRebind } from './canvasWork.mjs';
import { reverseRowsInPlace } from '../../packages/textscene-core/src/utils/reversedRows.ts';

it('checks row order for each readback, including reused image storage', () => {
  const spec = { width: 3, height: 5 };
  const hash = createHash('sha256');
  const rows = canvasReadback(reverseRowsInPlace, spec);
  for (const index of [0, 255, 256, 7]) {
    rows.step(index);
    expect(rows.snapshot(hash)).toBe(index & 255);
  }
  const skipped = canvasReadback(() => {}, spec);
  skipped.step(2);
  expect(() => skipped.snapshot(hash)).toThrow('reversed canvas rows');
});

it('changes the image and commands without changing texture identity', () => {
  const frames = [{ width: 2 }, { width: 8 }];
  const texture = {};
  const bound = [];
  const draw = {
    setSource(source, commands) {
      expect(source).toBe(texture);
      expect(source.needsUpdate).toBe(true);
      bound.push([source.image.width, commands]);
    },
  };
  const step = canvasRebind(draw, texture, frames, ['a', 'b', 'c', 'd'], 2);
  step(3);
  step(2);
  expect(bound).toEqual([
    [8, 'd'],
    [2, 'a'],
    [2, 'c'],
    [8, 'd'],
  ]);
});

it.each(['heldBatch', 'movingBatch', 'movingItem'])('checks the pose on every write of %s', (name) => {
  const [spec] = canvasOptions(['--case', name]).workloads;
  const written = [];
  const pose = {
    scale: {},
    position: {
      set(x, y) {
        this.x = x;
        this.y = y;
      },
    },
  };
  const draw = {
    object: pose,
    writeRecords: () => written.push([pose.position.x, pose.position.y, pose.scale.x]),
  };
  const step = canvasMotion(draw, spec);
  step(7);
  step(0);
  expect(written).toHaveLength(2 * spec.updates);
  expect(written[0]).toEqual([7.25, 20.5, -1]);
  expect(written[spec.updates]).toEqual([0.25, -0.5, 1]);
  if (name === 'heldBatch') {
    expect(written.slice(0, spec.updates).every((row) => row[0] === 7.25)).toBe(true);
  } else {
    expect(written[1]).toEqual([0.25, -0.5, 1]);
    expect(written.at(-1)).toEqual([7.25, 20.5, -1]);
  }
});

describe('canvasOptions', () => {
  it('keeps output, source and sampling separate', () => {
    expect(canvasOptions([])).toEqual({ samples: 80, allocations: false });
    expect(
      canvasOptions(['--allocations', '--source', '../old', '--out', 'sample.json', '--samples', '8'])
    ).toEqual({
      samples: 8,
      allocations: true,
      source: '../old',
      out: 'sample.json',
    });
  });
  it('keeps selected workloads in the same order for timing and comparison', () => {
    const selected = canvasOptions(['--case', 'atlas', '--case', 'group', '--case', 'atlas']);
    expect(selected.workloads.map((row) => row.name)).toEqual(['refit a canvas group', 'animated atlas']);
    expect(canvasOptions(['--case', 'resize']).workloads[0]).toMatchObject({ rebind: true });
    expect(() => canvasOptions(['--case', 'missing'])).toThrow(/Unknown canvas case/);
    expect(() => canvasOptions(['--case', 'constructor'])).toThrow(/Unknown canvas case/);
  });

  it('rejects incomplete phases, invalid counts and unused arguments', () => {
    for (const n of ['0', '7', '9.25', 'NaN', 'Infinity'])
      expect(() => canvasOptions(['--samples', n])).toThrow(/samples/);
    expect(() => canvasOptions(['extra'])).toThrow();
    expect(() => canvasOptions(['--sample', '16'])).toThrow();
  });
});

describe('canvasCommands', () => {
  it('preserves the layout while moving every kind of input on a phase change', () => {
    const params = { rects: 2, groups: 2 };
    const instances = (rows) => ({ count: rows.length, rows });
    const a = canvasCommands(params, 0, instances);
    const b = canvasCommands(params, 7, instances);
    expect(a.map((c) => c.kind)).toEqual([
      'rect',
      'rect',
      'multimesh',
      'mesh',
      'rect',
      'rect',
      'multimesh',
      'mesh',
    ]);
    expect(a[0].region).toMatchObject({ clipUv: false, transpose: false, rect: { x: 0, w: 8, h: 4 } });
    expect(b[0].region).toMatchObject({
      clipUv: true,
      transpose: true,
      rect: { x: 7, w: -8, h: -4 },
      source: { x: 56, w: -8, h: -4 },
    });
    expect(b[0].modulate).not.toEqual(a[0].modulate);
    expect(b[2].arrays).toBe(a[2].arrays);
    expect(b[3].arrays).toBe(a[3].arrays);
    expect(b[2].instances.count).toBe(a[2].instances.count);
    expect(b[2].instances.rows[0].transform).toEqual([1, 0, 0, 0, 0, 1, 0, 7]);
    expect(a[2].instances.rows[0].transform).toEqual([1, 0, 0, 0, 0, 1, 0, 0]);
    expect(b[6].instances.rows[0].transform[3]).toBe(3);
  });
  it('draws a continuous quad batch when there are no meshes', () => {
    const atlas = canvasCommands({ rects: 1024, groups: 0 }, 2);
    expect(atlas).toHaveLength(1024);
    expect(atlas.every((command) => command.kind === 'rect')).toBe(true);
    expect(atlas.at(-1).region.rect.x).toBe(281);
  });
});
