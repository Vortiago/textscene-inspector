import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { gameWrites, projectWrites, readSetting, withoutSettings } from './projectSettings.mjs';

const none = () => false;

/** The `res://` root of the project under test, empty before each test. */
let root;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'project-settings-'));
});
afterEach(() => rm(root, { recursive: true }));

const place = (files) =>
  Promise.all(Object.entries(files).map(([name, text]) => writeFile(join(root, name), text)));

async function writesOf(ini) {
  await place({ 'project.godot': ini });
  return projectWrites(root);
}

const settingsOf = (writes, names) => names.map((name) => readSetting(writes, name));

describe('projectWrites', () => {
  it('reads each setting of a line, and one beside its heading', async () => {
    const writes = await writesOf('[t] a=1 b=2\nc="x\\"y" d=3');
    expect(settingsOf(writes, ['t/a', 't/b', 't/c', 't/d'])).toEqual(['1', '2', 'x"y', '3']);
  });

  it('reads no setting after the text that Godot refuses', async () => {
    const writes = await writesOf('[t]\na=1\nb=]\nc=2');
    expect(settingsOf(writes, ['t/a', 't/b', 't/c'])).toEqual(['1', undefined, undefined]);
  });

  it('reads no setting from a line inside a string or an array', async () => {
    const writes = await writesOf('[a]\nb="\nc=1\n"\nd=[\n"[e]", ; ]\n]\nf=2');
    expect(settingsOf(writes, ['a/c', 'a/f'])).toEqual([undefined, '2']);
  });

  it('is the project file alone, beside an override.cfg', async () => {
    await place({ 'override.cfg': '[a]\nb=2' });
    expect(readSetting(await writesOf('[a]\nb=1'), 'a/b')).toBe('1');
  });

  it('is empty in a folder with no project file', async () => {
    expect(await projectWrites(root)).toEqual([]);
  });
});

describe('gameWrites', () => {
  it('is what the project writes when it has no override file', async () => {
    const project = await writesOf('[a]\nb=1');
    expect(await gameWrites(root)).toEqual(project);
  });

  it('lets override.cfg win over the project, and the file the project names over both', async () => {
    await place({
      'project.godot':
        '[application]\nconfig/project_settings_override="res://named.cfg"\n[a]\nb=1\nc=1\nd=1',
      'override.cfg': '[a]\nc=2\nd=2',
      'named.cfg': '[a]\nd=3',
    });
    expect(settingsOf(await gameWrites(root), ['a/b', 'a/c', 'a/d'])).toEqual(['1', '2', '3']);
  });

  it('is empty in a folder with no project file, which no game starts from', async () => {
    await place({ 'override.cfg': '[a]\nb=2' });
    expect(await gameWrites(root)).toEqual([]);
  });
});

describe('readSetting', () => {
  it('is undefined for a setting no write gives', () => {
    expect(readSetting([['a/b', '1', '1']], 'a/c')).toBeUndefined();
    expect(readSetting([], 'a/b')).toBeUndefined();
  });

  it('reads the first override in the file whose feature is on', async () => {
    expect(readSetting(await writesOf('[a]\nb=1\nb.web=2\nb.pc=3\nb.linuxbsd=4'), 'a/b')).toBe('3');
  });

  it('reads no setting after a null', async () => {
    expect(readSetting(await writesOf('[a]\nb=1\nb=null'), 'a/b')).toBeUndefined();
  });
});

describe('withoutSettings', () => {
  it('drops a setting with each of its feature overrides, whichever is on', async () => {
    const writes = await writesOf('[a]\nb=1\nb.pc=2\n"b. web "=3\nc=4');
    expect(withoutSettings(writes, (name) => name === 'a/b')).toBe('a/c=4');
  });

  it('writes a name so that Godot reads it back', async () => {
    const writes = await writesOf('[a b]\n"c=d"=1\n"e\\"f"=2');
    const ini = withoutSettings(writes, none);
    expect(ini).toBe('"a b/c=d"=1\n"a b/e\\"f"=2');
    expect(await writesOf(ini)).toEqual(writes);
  });

  it('writes a value as the file writes it, less its comments', async () => {
    const writes = await writesOf('a="1" b=1 c=&"n;" ; note\nd=[1, ; one\n2] e=null');
    expect(withoutSettings(writes, none)).toBe('a="1"\nb=1\nc=&"n;"\nd=[1, \n2]\ne=null');
  });
});
