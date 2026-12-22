import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

/** @canonical The version of a lint plugin: ESLint's cache lints again when a rule file or a tree helper changes */
export function pluginVersion(...urls) {
  const hash = createHash('sha256');
  for (const url of [...urls, new URL('eslintAst.mjs', import.meta.url)])
    hash.update(readFileSync(new URL(url)));
  return hash.digest('hex').slice(0, 12);
}
