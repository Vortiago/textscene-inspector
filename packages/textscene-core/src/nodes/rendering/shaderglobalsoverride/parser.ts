import type { ParsedHeading } from '../../../parser/utils.js';
import { parseNode } from '../../node/parser.js';
import type { ShaderGlobalsOverrideProperties } from './types.js';

const PARAMS = 'params/';

/** `params/` is cut once, so the rest of the key names the global (`shader_globals_override.cpp:42`). */
export function parseShaderGlobalsOverride(
  heading: ParsedHeading,
  properties: Record<string, string>
): ShaderGlobalsOverrideProperties {
  const params = Object.entries(properties).flatMap(([key, value]) =>
    key.startsWith(PARAMS) ? [[key.slice(PARAMS.length), value] as const] : []
  );
  return { ...parseNode(heading, properties), params: Object.fromEntries(params) };
}
