import { describe, expect, it } from 'vitest';
import { generatedMaterialProgram } from '../generatedShader.testkit.js';
import {
  MIN_SAMPLERS,
  MIN_UNIFORM_BLOCKS,
  samplersOf,
  uniformBlocksOf,
} from '../template/programLimits.testkit.js';
import { DEFAULT_CANVAS_SHADER } from './defaultCanvasShader.js';
import {
  CANVAS_VARIANTS,
  specialiseCanvasDraw,
  transpileCanvasItem,
  type CanvasVariant,
} from './transpileCanvas.js';

/** Both stages of each variant, from one item for each lighting: a draw keeps its specialisation. */
function programsOf(useLighting: boolean): ReadonlyMap<CanvasVariant, { vertex: string; fragment: string }> {
  const item = transpileCanvasItem(DEFAULT_CANVAS_SHADER);
  return new Map(
    CANVAS_VARIANTS.map((variant) => {
      const draw = item.draw(variant);
      specialiseCanvasDraw(draw, { useLighting });
      return [variant, generatedMaterialProgram(draw.material)];
    })
  );
}

const PROGRAMS = { unlit: programsOf(false), lit: programsOf(true) };

describe.each(CANVAS_VARIANTS.flatMap((variant) => [[variant, 'unlit'] as const, [variant, 'lit'] as const]))(
  'the %s variant of the canvas template, %s',
  (variant, lighting) => {
    const program = PROGRAMS[lighting].get(variant)!;

    it('reads at most the 16 samplers WebGL 2 promises in each stage', () => {
      expect(samplersOf(program.vertex)).toBeLessThanOrEqual(MIN_SAMPLERS);
      expect(samplersOf(program.fragment)).toBeLessThanOrEqual(MIN_SAMPLERS);
    });

    it('reads at most the 12 uniform blocks WebGL 2 promises in each stage', () => {
      expect(uniformBlocksOf(program.vertex)).toBeLessThanOrEqual(MIN_UNIFORM_BLOCKS);
      expect(uniformBlocksOf(program.fragment)).toBeLessThanOrEqual(MIN_UNIFORM_BLOCKS);
    });
  }
);

describe("the lit quad, which a user's canvas_item shader adds its textures to", () => {
  const program = PROGRAMS.lit.get('quad')!;

  it('leaves a material 11 of the 16 fragment units', () => {
    expect(MIN_SAMPLERS - samplersOf(program.fragment)).toBe(11);
  });

  it("leaves a material 7 of the 12 fragment uniform blocks: light_array and the item's lights take two", () => {
    expect(MIN_UNIFORM_BLOCKS - uniformBlocksOf(program.fragment)).toBe(7);
  });

  it('gathers the shadow atlas behind a constant flip, so SwiftShader compiles it in seconds, not minutes', () => {
    const atlas = /vec2\( textureSize\( (nodeUniform\d+), 0 \) \)/.exec(program.fragment)![1];
    const flipsOfLevelReads = program.fragment.matchAll(
      /if \( (\S+) \) \{[^}]*1\.0 - [^}]*\}\s*else\s*\{[^}]*\}\s*\w+ = textureLod\( (\w+),/g
    );
    const atlasFlips = [...flipsOfLevelReads].filter(([, , texture]) => texture === atlas);
    expect(new Set(atlasFlips.map(([, condition]) => condition))).toEqual(new Set(['false']));
  });
});

describe('the lit attributes variant, which reads the instance transforms in its vertex stage', () => {
  it('leaves a material 15 of the 16 vertex units', () => {
    expect(MIN_SAMPLERS - samplersOf(PROGRAMS.lit.get('attributes')!.vertex)).toBe(15);
  });
});
