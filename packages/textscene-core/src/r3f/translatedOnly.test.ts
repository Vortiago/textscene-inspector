import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../parser/testing/parserKit';
import { RENDERER_ROOT } from './testing/sourceScan';

const rendererFolder = (name: string) => join(repoRoot(), RENDERER_ROOT, name);

describe('the translator draws every surface', () => {
  it('leaves no file under r3f/shaderPatch/', () => {
    const folder = rendererFolder('shaderPatch');

    expect(existsSync(folder) ? readdirSync(folder) : []).toEqual([]);
  });

  it.each(['litSurface/litSurfaceForm.ts', 'canvasShader/canvasItemForm.ts'])(
    'has no form switch in %s',
    (file) => {
      expect(existsSync(rendererFolder(file))).toBe(false);
    }
  );
});
