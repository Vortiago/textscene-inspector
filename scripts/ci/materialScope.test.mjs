import { describe, expect, it } from 'vitest';
import { isSweepInput } from './materialScope.mjs';

describe('isSweepInput', () => {
  it('is true for the generator', () => {
    for (const path of [
      'packages/textscene-core/src/shaders/material/renderModes.ts',
      'packages/textscene-core/src/godot/rendering/materials/materialFeatures.ts',
      'packages/textscene-core/src/godot/scene/baseMaterial3D.ts',
    ]) {
      expect(isSweepInput(path)).toBe(true);
    }
  });

  it('is true for the sweep or its digests', () => {
    for (const path of [
      'scripts/godot-probes/materialTexts.mjs',
      'scripts/godot-probes/answerDigest.mjs',
      'apps/textscene-three-godot-shaders/tests/materials/materialTexts.test.mjs',
      'apps/textscene-three-godot-shaders/tests/godotAnswers.mjs',
    ]) {
      expect(isSweepInput(path)).toBe(true);
    }
  });

  it('is true for the image that holds Godot', () => {
    expect(isSweepInput('.github/ci-image/Dockerfile')).toBe(true);
  });

  it('is false for the translator alone', () => {
    for (const path of [
      'packages/textscene-core/src/shaders/language/parser.ts',
      'apps/textscene-three-godot-shaders/tests/probes/probes.mjs',
      'apps/textscene-three-godot-shaders/tests/godot-answers.json',
      'scripts/godot-probes/record.mjs',
    ]) {
      expect(isSweepInput(path)).toBe(false);
    }
  });
});
