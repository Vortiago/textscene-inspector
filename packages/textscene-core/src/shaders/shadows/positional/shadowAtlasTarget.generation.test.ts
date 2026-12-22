import { afterEach, describe, expect, it } from 'vitest';
import {
  holdPositionalShadowAtlas,
  positionalShadowAtlas,
  positionalShadowAtlasBuild,
  positionalShadowAtlasGeneration,
  releasePositionalShadowAtlas,
} from './shadowAtlasTarget';

describe('positionalShadowAtlasGeneration', () => {
  const first = {};
  const second = {};

  afterEach(() => {
    releasePositionalShadowAtlas(first);
    releasePositionalShadowAtlas(second);
  });

  it('changes the contents but keeps the framebuffer when full-size viewports take turns', () => {
    holdPositionalShadowAtlas(first, 4096);
    const atlas = positionalShadowAtlas();
    const build = positionalShadowAtlasBuild();
    const initial = positionalShadowAtlasGeneration();
    holdPositionalShadowAtlas(second, 4096);
    const next = positionalShadowAtlasGeneration();
    expect(next).not.toBe(initial);
    holdPositionalShadowAtlas(first, 4096);
    expect(positionalShadowAtlasGeneration()).not.toBe(next);
    expect(positionalShadowAtlasGeneration()).not.toBe(initial);
    expect(positionalShadowAtlas()).toBe(atlas);
    expect(positionalShadowAtlasBuild()).toBe(build);
  });

  it('keeps the writer’s maps when a former writer leaves and releases twice', () => {
    holdPositionalShadowAtlas(first, 4096);
    holdPositionalShadowAtlas(second, 4096);
    const contents = positionalShadowAtlasGeneration();
    releasePositionalShadowAtlas(first);
    releasePositionalShadowAtlas(first);
    holdPositionalShadowAtlas(second, 4096);
    expect(positionalShadowAtlasGeneration()).toBe(contents);
  });

  it('invalidates the remaining writer when the backing texture shrinks', () => {
    holdPositionalShadowAtlas(first, 8192);
    holdPositionalShadowAtlas(second, 1024);
    const contents = positionalShadowAtlasGeneration();
    releasePositionalShadowAtlas(first);
    holdPositionalShadowAtlas(second, 1024);
    expect(positionalShadowAtlas().width).toBe(1024);
    expect(positionalShadowAtlasGeneration()).not.toBe(contents);
  });
});
