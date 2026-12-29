import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { PNG } from 'pngjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderReference } from '../godot-ref/run.mjs';
import { renderReferenceImage } from './referenceImage.mjs';

vi.mock('../godot-ref/run.mjs', async (importOriginal) => ({
  ...(await importOriginal()),
  renderReference: vi.fn(),
}));

const greyPng = (value, options) => {
  const png = new PNG({ width: 4, height: 2 });
  png.data.fill(value);
  return PNG.sync.write(png, options);
};

describe('renderReferenceImage', () => {
  let images;
  let out;
  const committed = greyPng(76, { deflateLevel: 0 });

  beforeEach(() => {
    images = mkdtempSync(join(tmpdir(), 'reference-image-test-'));
    out = join(images, 'unit-godot.png');
    writeFileSync(out, committed);
  });
  afterEach(() => rmSync(images, { recursive: true, force: true }));

  const godotDraws = (buffer) =>
    renderReference.mockImplementation(async (options) => {
      writeFileSync(options.out, buffer);
      return { mode: '2d' };
    });

  it('leaves the file alone when Godot draws the same pixels in other bytes', async () => {
    godotDraws(greyPng(76));
    expect(await renderReferenceImage({ scene: 'a.tscn', out })).toEqual({ mode: '2d' });
    expect(readFileSync(out).equals(committed)).toBe(true);
  });

  it('draws in the mode its caller asks for', async () => {
    godotDraws(greyPng(76));
    await renderReferenceImage({ scene: 'a.tscn', out, mode: '3d' });
    expect(renderReference).toHaveBeenLastCalledWith(expect.objectContaining({ mode: '3d' }));
  });

  it('replaces the file when a pixel moved', async () => {
    godotDraws(greyPng(77));
    await renderReferenceImage({ scene: 'a.tscn', out });
    expect(readFileSync(out).equals(greyPng(77))).toBe(true);
  });

  it.each([
    ['an empty file', Buffer.alloc(0)],
    ['a cut file', committed.subarray(0, 40)],
  ])('replaces %s, which a stopped run left', async (_what, damaged) => {
    writeFileSync(out, damaged);
    godotDraws(greyPng(76));
    await renderReferenceImage({ scene: 'a.tscn', out });
    expect(readFileSync(out).equals(greyPng(76))).toBe(true);
  });

  it('draws as the root window a scene whose project setting the nested view cannot reach', async () => {
    renderReference.mockImplementation(async ({ mode, out: drawn }) => {
      if (mode !== '2d-root') throw Object.assign(new Error('cannot reach it'), { rootOnlyDrift: true });
      writeFileSync(drawn, greyPng(77));
      return { mode: '2d' };
    });
    await renderReferenceImage({ scene: 'a.tscn', out });
    expect(readFileSync(out).equals(greyPng(77))).toBe(true);
  });

  it('keeps the file and removes its scratch folder when the render fails', async () => {
    let scratch;
    renderReference.mockImplementation(async (options) => {
      scratch = dirname(options.out);
      throw new Error('no image');
    });
    await expect(renderReferenceImage({ scene: 'a.tscn', out })).rejects.toThrow('no image');
    expect(readFileSync(out).equals(committed)).toBe(true);
    expect(() => readdirSync(scratch)).toThrow(/ENOENT/);
  });
});
