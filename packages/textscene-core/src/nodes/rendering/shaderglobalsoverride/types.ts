import type { NodeProperties } from '../../node/types.js';

export interface ShaderGlobalsOverrideProperties extends NodeProperties {
  /** Each `params/<name>` as written, by global name: the project's global gives its type. */
  readonly params: Readonly<Record<string, string>>;
}
