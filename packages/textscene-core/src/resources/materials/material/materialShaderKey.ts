import { boolOr, intOr } from '../../../parser/valueParsers';
import { SHADER_KEY_BOOLS, SHADER_KEY_INTS } from '../../../godot/rendering/materials/shaderKey';

const CONTEXT = 'BaseMaterial3D';

/** The key under which Godot shares one shader between BaseMaterial3Ds (`material.h:421-463`). */
export function materialShaderKey(type: string, properties: Readonly<Record<string, string>>): string {
  const ints = Object.entries(SHADER_KEY_INTS).map(([name, fallback]) =>
    intOr(properties[name], fallback, CONTEXT)
  );
  const bools = Object.entries(SHADER_KEY_BOOLS).map(([name, fallback]) =>
    boolOr(properties[name], fallback, CONTEXT) ? 1 : 0
  );
  return `${type}:${ints.join(',')}:${bools.join('')}`;
}
