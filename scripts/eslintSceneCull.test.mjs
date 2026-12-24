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
