import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const srcDir = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/** The folders whose passes read a world buffer, which holds Godot's rows (ADR-0117). */
const WORLD_READERS = [
  'shaders/effects',
  'r3f/screenSpaceEffects',
  'r3f/screenSpaceReflection',
  'r3f/screenSpaceIndirectLighting',
  'r3f/subsurfaceScattering',
  'r3f/refraction',
  'r3f/fog',
];

/** Row conversions a reader of Godot's rows never needs: a UV's y from 1, or a row from the height. */
const ROW_FLIPS = [
  /1\.0 - [\w.()]*\.y\b/,
  /\.y\.oneMinus\(\)/,
  /\b(height|size\.y|Size\.y|resolution\.y) - [\w.()]*\.y\b/,
];

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

function flipsIn(path: string): string[] {
  return readFileSync(path, 'utf8')
    .split('\n')
    .flatMap((line, index) =>
      ROW_FLIPS.some((flip) => flip.test(line)) ? [`${relative(srcDir, path)}:${index + 1}`] : []
    );
}

describe('the readers of a world buffer', () => {
  it('convert no rows, as the world stores the top row first', () => {
    const flips = WORLD_READERS.flatMap((dir) => sources(join(srcDir, dir))).flatMap(flipsIn);

    expect(flips).toEqual([]);
  });

  it('reverse rows only in the tone map, which writes the bottom-first drawing buffer', () => {
    const callers = sources(srcDir).filter((path) =>
      /\breadRowsReversed\(/.test(
        readFileSync(path, 'utf8').replace(/export function readRowsReversed\(/, '')
      )
    );

    expect(callers.map((path) => relative(srcDir, path))).toEqual(['shaders/effects/toneMapDraw.ts']);
  });
});
