import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { stripComments } from '@textscene/dev-kit';
import { allSourceFiles, srcLabel } from '../linter/testing/ruleNameScrape.js';
import { boolSetting, projectSetting, realSetting } from './projectSetting';
import { parseProjectSettings } from './projectSettingsParser';

const settingOf = (lines: string, name = 'a') =>
  projectSetting(parseProjectSettings(`[test]\n${lines}\n`), `test/${name}`);

describe('projectSetting', () => {
  // Godot 4.6.3 printed each value under xvfb, through `get_setting_with_override`.
  it.each([
    ['the plain value with no override', 'a=1', '1'],
    ['the first override in the file whose feature is on', 'a=1\na.pc=2\na.linuxbsd=3', '2'],
    ['the same two overrides in the other order', 'a=1\na.linuxbsd=3\na.pc=2', '3'],
    ['no override for the web, a phone or another desktop', 'a=1\na.web=2\na.mobile=3\na.windows=4', '1'],
    ['no override for the editor itself or an exported game', 'a=1\na.editor_hint=2\na.template=3', '1'],
    ['an override for the game an editor runs', 'a=1\na.release=2\na.editor_runtime=3', '3'],
    ['an override written before its plain key', 'a.pc=1\na=2', '1'],
    ['an override with no plain key', 'a.pc=4', '4'],
    ['an override with several features, one of them on', 'a=1\na.web.pc=6', '6'],
    ['no override with several features, all of them off', 'a=1\na.web.mobile=7', '1'],
    ['no override whose feature differs in case', 'a=1\na.PC=8', '1'],
    ['an override whose feature has spaces around it', 'a=1\n"a. pc "=15', '15'],
    ['no override whose feature goes on past a slash', 'a=1\na.pc/x=17', '1'],
    ['the last value of an override written twice', 'a=1\na.pc=9\na.pc=10', '10'],
    ['the next override after one a null erases', 'a=1\na.pc=9\na.linuxbsd=11\na.pc=null', '11'],
    [
      'an override at its first place, erased and written again',
      'a=1\na.pc=7\na.linux=8\na.pc=null\na.pc=9',
      '9',
    ],
    ['no place for an override from a null before it', 'a=1\na.pc=null\na.linux=8\na.pc=9', '8'],
    ['a string', 'a="plain"\na.linux="lin"', 'lin'],
  ])('reads %s', (_case, lines, value) => {
    expect(settingOf(lines)).toBe(value);
  });

  it('reads an override as written under its own name', () => {
    expect(settingOf('a=1\na.web=2\na.pc=3', 'a.web')).toBe('2');
  });

  it('gives undefined for a setting the file does not name, and for no project', () => {
    expect(settingOf('a.web=2')).toBeUndefined();
    expect(projectSetting(null, 'test/a')).toBeUndefined();
  });

  it('reads an override for each feature that _custom_features names, untrimmed', () => {
    const settings = parseProjectSettings(
      '_custom_features="demo, late"\n[test]\na=1\na.demo=2\nb=1\nb.late=2\n'
    );
    expect(projectSetting(settings, 'test/a')).toBe('2');
    expect(projectSetting(settings, 'test/b')).toBe('1');
  });

  it.each([
    ['each write of _custom_features', '_custom_features="demo"\n_custom_features="late"'],
    ['_custom_features after a null', '_custom_features="demo,late"\n_custom_features=null'],
  ])('keeps the features of %s', (_case, lines) => {
    const settings = parseProjectSettings(`${lines}\n[test]\na=1\na.demo=2\nb=1\nb.late=3\n`);
    expect(projectSetting(settings, 'test/a')).toBe('2');
    expect(projectSetting(settings, 'test/b')).toBe('3');
  });

  it('reads no feature from custom_features, which Godot takes as a setting like any other', () => {
    const settings = parseProjectSettings('custom_features="demo"\n[test]\na=1\na.demo=2\n');
    expect(projectSetting(settings, 'test/a')).toBe('1');
  });
});

describe('boolSetting', () => {
  it('reads a flag through its feature overrides, whatever the default is', () => {
    expect(boolSetting({ 'a/b': 'false', 'a/b.pc': 'true' }, 'a/b', false)).toBe(true);
    expect(boolSetting({ 'a/b': 'false' }, 'a/b', true)).toBe(false);
  });

  it('reads a number as Godot converts it to a BOOL', () => {
    expect(boolSetting({ 'a/b': '0' }, 'a/b', true)).toBe(false);
    expect(boolSetting({ 'a/b': '2.5' }, 'a/b', false)).toBe(true);
  });

  it.each([true, false])('keeps the default %s with no project, no such setting and no BOOL', (fallback) => {
    expect(boolSetting(null, 'a/b', fallback)).toBe(fallback);
    expect(boolSetting({}, 'a/b', fallback)).toBe(fallback);
    expect(boolSetting({ 'a/b': 'Vector2(1, 1)' }, 'a/b', fallback)).toBe(fallback);
  });
});

describe('realSetting', () => {
  it('reads a number through its feature overrides', () => {
    expect(realSetting({ 'a/b': '1', 'a/b.pc': '0.25' }, 'a/b', 3)).toBe(0.25);
  });

  it('reads a zero and a BOOL, not the default', () => {
    expect(realSetting({ 'a/b': '0' }, 'a/b', 3)).toBe(0);
    expect(realSetting({ 'a/b': 'true' }, 'a/b', 3)).toBe(1);
  });

  it('keeps the default with no project, no such setting and no finite number', () => {
    expect(realSetting(null, 'a/b', 3)).toBe(3);
    expect(realSetting({}, 'a/b', 3)).toBe(3);
    expect(realSetting({ 'a/b': 'inf' }, 'a/b', 3)).toBe(3);
  });
});

describe('the readers of a project setting', () => {
  const files = allSourceFiles()
    .map((file) => ({ label: srcLabel(file), source: stripComments(readFileSync(file, 'utf8')) }))
    .filter(
      ({ label, source }) => /\bProjectSettings\b/.test(source) && !label.endsWith('/projectSetting.ts')
    );

  it('finds the files that hold settings, so an empty sweep cannot pass', () => {
    expect(files.map(({ label }) => label)).toContain('parser/projectBootSplash.ts');
  });

  it('go through projectSetting, as an indexed read misses the feature overrides', () => {
    const indexed = files.flatMap(({ label, source }) =>
      [...source.matchAll(/\b(?:\w*S|s)ettings(?:\?\.)?\[(?!\]).*/g)].map(([read]) => `${label}: ${read}`)
    );
    expect(indexed).toEqual([]);
  });
});
