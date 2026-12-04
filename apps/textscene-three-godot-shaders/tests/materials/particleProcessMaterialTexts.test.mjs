import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { particleProcessMaterialShader } from '../../../../packages/textscene-core/src/shaders/particles/particleProcessMaterialShader.ts';
import { PARTICLE_PROCESS_MATERIALS_FILE } from '../../../../scripts/godot-probes/particleProcessMaterials.mjs';
import { verdictOfText } from '../../../../scripts/godot-probes/shaderVerdicts.mjs';
import { judge, parserVerdict } from '../verdicts/judge.mjs';

const record = JSON.parse(readFileSync(PARTICLE_PROCESS_MATERIALS_FILE, 'utf8'));

/** A text case as the file would spell it: each texture by its class, every other value in Variant text. */
function sourceOf(properties) {
  const values = {};
  const textureClasses = {};
  for (const [name, value] of Object.entries(properties)) {
    if (typeof value === 'string') textureClasses[name] = value;
    else values[name] = String(value);
  }
  return { properties: values, textureClasses };
}

const NO_TEXTURES = {};

describe("ParticleProcessMaterial's shader text", () => {
  it('comes from Godot 4.6.3', () => {
    expect(record.godot).toMatch(/^4\.6\.3-stable/);
  });

  it.each(record.texts.map((each) => [JSON.stringify(each.properties), each]))(
    'equals Godot for %s',
    (_properties, each) => {
      expect(particleProcessMaterialShader(sourceOf(each.properties)).code).toBe(each.code);
    }
  );

  it.each(record.texts.map((each) => [JSON.stringify(each.properties), each]))(
    'parses %s as Godot compiles it',
    (_properties, each) => {
      const { state, detail } = judge(verdictOfText(each.verdict), parserVerdict(each.code));
      expect({ state, detail }).toEqual({ state: 'transpiled', detail });
    }
  );

  it.each(record.parameters.map((each) => [each.name, each]))(
    'uploads the parameters Godot uploads for the %s case',
    (_name, each) => {
      const { parameters } = particleProcessMaterialShader({
        properties: each.properties,
        textureClasses: NO_TEXTURES,
      });
      expect(parameters).toEqual(each.values);
    }
  );
});
