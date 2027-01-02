import { describe, expect, it } from 'vitest';
import { reportedByRule } from './eslintGuardHarness.mjs';

const rule = 'no-restricted-imports';
const folder = 'packages/textscene-core/src/r3f';
const raw = "import { renderInGodotRows } from '../../shaders/pipeline/godotRows';";

describe('3D scene cull guard', () => {
  const pass = `${folder}/environment/toneMapPass.ts`;

  it('catches the old viewport entry and a renamed import', async () => {
    expect(await reportedByRule(rule, raw, pass)).toEqual([rule]);
    const renamed = "import { renderInGodotRows as draw } from '../../shaders/pipeline/godotRows.js';";
    expect(await reportedByRule(rule, renamed, pass)).toEqual([rule]);
    expect(await reportedByRule(rule, "import fs from 'node:fs';", pass)).toEqual([rule]);
  });

  it.each(['../../shaders', '../../shaders/index', '../../shaders/index.js'])(
    'checks the public shader entry %s too',
    async (entry) => {
      const draw = `import { renderInGodotRows as draw } from '${entry}';`;
      const safe = `import { createDepthPrepass } from '${entry}';`;
      expect(await reportedByRule(rule, draw, pass)).toEqual([rule]);
      expect(await reportedByRule(rule, safe, pass)).toEqual([]);
    }
  );

  it('allows the owning function and other projection helpers', async () => {
    expect(await reportedByRule(rule, raw, `${folder}/sceneCull/renderScene3D.ts`)).toEqual([]);
    const draw = "import { renderScene3D } from '../sceneCull/renderScene3D';";
    const projection = "import { uprightCamera } from '../../shaders/pipeline/godotRows';";
    expect(await reportedByRule(rule, draw + projection, pass)).toEqual([]);
  });
});

describe('one normal-roughness prepass per view', () => {
  const shaders = 'packages/textscene-core/src/shaders';

  it.each([
    [`${folder}/screenSpaceEffects/normalRoughnessPrepass.ts`, '../../shaders/pipeline/normalRoughnessDraws'],
    [`${shaders}/spatial/normalRoughnessBuffer.ts`, '../pipeline/normalRoughnessDraws.js'],
  ])('catches a separate draw in %s', async (source, path) => {
    const old = `import { normalRoughnessDrawOf } from '${path}';`;
    const renamed = `import { normalRoughnessDrawOf as normal } from '${path}';`;
    expect(await reportedByRule(rule, old, source)).toEqual([rule]);
    expect(await reportedByRule(rule, renamed, source)).toEqual([rule]);
  });

  it('allows a material to register its draw and the pipeline to read it', async () => {
    const register = "import { setNormalRoughnessDraw } from '../pipeline/normalRoughnessDraws.js';";
    const read = "import { normalRoughnessDrawOf } from './normalRoughnessDraws.js';";
    expect(await reportedByRule(rule, register, `${shaders}/spatial/spatialPrepass.ts`)).toEqual([]);
    expect(await reportedByRule(rule, read, `${shaders}/pipeline/depthPrepass.ts`)).toEqual([]);
  });

  it('keeps the pass in the pipeline and lets a reader consume its result', async () => {
    const pass = `${folder}/screenSpaceEffects/sceneScreenSpaceEffects.ts`;
    const draw = "import { NormalRoughnessPrepass } from '../../shaders/pipeline/normalRoughnessPrepass.js';";
    const read = "import { prepassView } from '../../shaders/pipeline/prepassView.js';";
    expect(await reportedByRule(rule, draw, pass)).toEqual([rule]);
    expect(await reportedByRule(rule, read, pass)).toEqual([]);
  });
});
