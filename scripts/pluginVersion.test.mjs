import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pluginVersion } from './pluginVersion.mjs';

describe('pluginVersion', () => {
  let folder;
  const ruleFile = (name, text) => {
    const path = join(folder, name);
    writeFileSync(path, text);
    return pathToFileURL(path);
  };

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'plugin-version-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true });
  });

  it('stays the same while no rule file changes', () => {
    const url = ruleFile('rule.mjs', 'one');

    expect(pluginVersion(url)).toBe(pluginVersion(url));
  });

  it('changes when the second of two rule files changes', () => {
    const first = ruleFile('first.mjs', 'one');
    const before = pluginVersion(first, ruleFile('second.mjs', 'one'));

    expect(pluginVersion(first, ruleFile('second.mjs', 'two'))).not.toBe(before);
  });

  it('refuses a rule file that does not exist', () => {
    expect(() => pluginVersion(pathToFileURL(join(folder, 'missing.mjs')))).toThrow(/ENOENT/);
  });
});
