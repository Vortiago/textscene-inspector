import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixturesDir } from '../../../../../parser/testing/parserKit';

/** @canonical Read a ribbon fixture with optional whole-line property replacements before parsing */
export function ribbonSource(scene: string, changes: Record<string, string> = {}) {
  const lines = readFileSync(join(fixturesDir(), scene), 'utf8').split('\n');
  for (const [key, replacement] of Object.entries(changes)) {
    const index = lines.findIndex((line) => line.startsWith(key + ' = '));
    if (index === -1) throw new Error(`${scene} lacks ${key}`);
    lines[index] = replacement;
  }
  return lines.join('\n');
}
