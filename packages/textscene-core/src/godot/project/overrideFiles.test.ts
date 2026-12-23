import { describe, expect, it } from 'vitest';
import { OVERRIDE_FILE_PATH, underOverrideFiles } from './overrideFiles';

type Settings = Readonly<Record<string, string>>;

const NAMED = 'application/config/project_settings_override';
const DISABLED = 'application/config/disable_project_settings_override';

const loaderOf = (files: Readonly<Record<string, Settings>>) => ({
  read: (loaded: Settings, name: string) => loaded[name],
  isOn: (loaded: Settings, name: string) => loaded[name] === 'on',
  loadOver: async (loaded: Settings, path: string) => (files[path] ? { ...loaded, ...files[path] } : loaded),
});

describe('underOverrideFiles', () => {
  it('loads override.cfg over the project, and the file it names over both', async () => {
    const files = { [OVERRIDE_FILE_PATH]: { a: '2', b: '2', [NAMED]: 'named.cfg' }, 'named.cfg': { b: '3' } };
    expect(await underOverrideFiles({ a: '1', b: '1' }, loaderOf(files))).toMatchObject({ a: '2', b: '3' });
  });

  it('gives the project itself where it has no override file', async () => {
    const project = { a: '1', [NAMED]: '' };
    expect(await underOverrideFiles(project, loaderOf({}))).toBe(project);
  });

  it('loads no file in a project that turns them off', async () => {
    const project = { [DISABLED]: 'on', [NAMED]: 'named.cfg' };
    expect(await underOverrideFiles(project, loaderOf({ [OVERRIDE_FILE_PATH]: { a: '2' } }))).toBe(project);
  });

  it('loads no named file under an override.cfg that turns them off', async () => {
    const files = { [OVERRIDE_FILE_PATH]: { a: '2', [DISABLED]: 'on' }, 'named.cfg': { a: '3' } };
    const loaded = await underOverrideFiles({ a: '1', [NAMED]: 'named.cfg' }, loaderOf(files));
    expect(loaded).toMatchObject({ a: '2' });
  });

  it('rejects with the failure of a load', async () => {
    const failing = {
      read: () => undefined,
      isOn: () => false,
      loadOver: () => Promise.reject(new Error('gone')),
    };
    await expect(underOverrideFiles({}, failing)).rejects.toThrow('gone');
  });
});
