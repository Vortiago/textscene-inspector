import { describe, expect, it } from 'vitest';
import { gameSettings, readSetting, withoutSettings } from './projectSettings.mjs';

const none = () => false;

describe('readSetting', () => {
  it('is undefined for a setting the file does not write, and for no file', () => {
    expect(readSetting('[a]\nb=1', 'a/c')).toBeUndefined();
    expect(readSetting(null, 'a/b')).toBeUndefined();
  });

  it('joins the heading and the key, and a key above the first heading keeps its name', () => {
    expect(readSetting('top="1"\n[a/b]\nc=2', 'top')).toBe('1');
    expect(readSetting('top="1"\n[a/b]\nc=2', 'a/b/c')).toBe('2');
  });

  it('reads the first override in the file whose feature is on', () => {
    expect(readSetting('[a]\nb=1\nb.web=2\nb.pc=3\nb.linuxbsd=4', 'a/b')).toBe('3');
  });

  it('reads no setting after a null', () => {
    expect(readSetting('[a]\nb=1\nb=null', 'a/b')).toBeUndefined();
  });

  it('keeps the place of an override that a null erases and a later line writes again', () => {
    expect(readSetting('[a]\nb=1\nb.pc=7\nb.linux=8\nb.pc=null\nb.pc=9', 'a/b')).toBe('9');
  });

  it('reads no setting from a line inside a string or an array', () => {
    expect(readSetting('[a]\nb="\nc=1\n"\nd=[\n"[e]", ; ]\n]\nf=2', 'a/c')).toBeUndefined();
    expect(readSetting('[a]\nb="\nc=1\n"\nd=[\n"[e]", ; ]\n]\nf=2', 'a/f')).toBe('2');
  });
});

describe('withoutSettings', () => {
  it('drops a setting with each of its feature overrides, whichever is on', () => {
    expect(withoutSettings('[a]\nb=1\nb.pc=2\n"b. web "=3\nc=4', (name) => name === 'a/b')).toBe('a/c=4');
  });

  it('quotes a name that the engine cannot read bare', () => {
    expect(withoutSettings('[a b]\n"c=d"=1\ne=2', none)).toBe('"a b/c=d"=1\n"a b/e"=2');
  });
});

describe('gameSettings', () => {
  const projectWith = (files) => async (path) => files[path] ?? null;

  it('is the project as written when it has no override file', async () => {
    expect(await gameSettings('[a]\nb=1', projectWith({}))).toBe('[a]\nb=1');
  });

  it('lets override.cfg win over the project, and the file the project names over both', async () => {
    const ini = '[application]\nconfig/project_settings_override="res://named.cfg"\n[a]\nb=1\nc=1\nd=1';
    const settings = await gameSettings(
      ini,
      projectWith({ 'res://override.cfg': '[a]\nc=2\nd=2', 'res://named.cfg': '[a]\nd=3' })
    );
    expect(['a/b', 'a/c', 'a/d'].map((name) => readSetting(settings, name))).toEqual(['1', '2', '3']);
  });

  it.each(['true', '1'])('reads no override file when the project turns them off with %s', async (off) => {
    const ini = `[application]\nconfig/disable_project_settings_override=${off}\n[a]\nb=1`;
    expect(await gameSettings(ini, projectWith({ 'res://override.cfg': '[a]\nb=2' }))).toBe(ini);
  });

  it.each(['false', '0', '0.0'])('reads the override files of a project that sets %s', async (off) => {
    const ini = `[application]\nconfig/disable_project_settings_override=${off}\n[a]\nb=1`;
    const settings = await gameSettings(ini, projectWith({ 'res://override.cfg': '[a]\nb=2' }));
    expect(readSetting(settings, 'a/b')).toBe('2');
  });
});
