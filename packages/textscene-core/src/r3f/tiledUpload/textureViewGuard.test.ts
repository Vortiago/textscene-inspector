import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isProductionSource, offendingLines, repoPath, walkSources } from '../testing/sourceScan';

const SRC = path.resolve(import.meta.dirname, '../..');

/** The hook that makes views for a component. */
const VIEW_HOOK = 'packages/textscene-core/src/r3f/useTextureView.ts';
const SAMPLER_COPIES = 'packages/textscene-core/src/shaders/uniforms/textureCopies.ts';

/** A texture clone, or a direct call to the view module. */
const BY_HAND = /\b(?:\w*[Tt]exture|decoded)\??\.clone\s*\(|\b(?:textureView|ownedTextureView)\s*\(/;
const PROTOTYPE_CLONE = /\bTexture\.prototype\.clone\b/;
const CHOOSES_DRAW = /\buseCanvasMeshTexture\s*\(|<CanvasMeshBody\b/;
const UPLOADS_VIEW = /\buse(?:TiledUploads?|\w*Canvas2DTexture|\w*TextureView)\s*\(/;

describe('texture views a component draws', () => {
  const roots = ['nodes', 'r3f', 'resources/sky', 'shaders'].map((dir) => path.join(SRC, dir));
  const files = walkSources(roots, isProductionSource);
  const matching = (pattern: RegExp) => files.filter(({ source }) => offendingLines(source, pattern).length);

  it('keeps texture copies with the owners that upload and release each sampler view', () => {
    expect(matching(BY_HAND).map(({ file }) => repoPath(file))).toEqual([VIEW_HOOK]);
    expect(matching(PROTOTYPE_CLONE).map(({ file }) => repoPath(file))).toEqual([SAMPLER_COPIES]);
  });

  it('leaves uploads to the mounted draw so a canvas shader never pays for an unused mesh view', () => {
    const drawers = matching(CHOOSES_DRAW);
    expect(drawers.map(({ file }) => repoPath(file))).toContain(
      'packages/textscene-core/src/r3f/canvasMesh/useCanvasMeshTexture.ts'
    );
    expect(matching(UPLOADS_VIEW).map(({ file }) => repoPath(file))).toContain(
      'packages/textscene-core/src/r3f/canvasMesh/CanvasMeshBody.tsx'
    );
    const eager = drawers.filter(({ source }) => offendingLines(source, UPLOADS_VIEW).length);
    expect(eager.map(({ file }) => repoPath(file))).toEqual([]);
  });
});
