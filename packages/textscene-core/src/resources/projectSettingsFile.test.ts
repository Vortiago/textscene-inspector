import { describe, expect, it, vi } from 'vitest';
import { projectSetting } from '../parser/projectSetting';
import { warningsWhile } from '../r3f/testing/logWarnings';
import { FileEventBus } from './FileEventBus';
import {
  followSettings,
  overrideFilePaths,
  readGameFiles,
  readGameSettings,
  readProjectSettings,
  settingsOver,
} from './projectSettingsFile';

const NAMED = 'config/project_settings_override';
const DISABLED = 'config/disable_project_settings_override';

/** The files of a project by path, and each path a read asks for. */
function projectOf(files: Record<string, string>) {
  const asked: string[] = [];
  const tryLoad = async (path: string) => {
    asked.push(path);
    return files[path] ?? null;
  };
  return { asked, tryLoad };
}

/** `project` and the files beside it, each under its name in the project's root. */
const filesOf = (project: string, beside: Record<string, string> = {}) =>
  projectOf(
    Object.fromEntries(
      Object.entries({ 'project.godot': project, ...beside }).map(([name, text]) => [`res://${name}`, text])
    )
  );

describe('readProjectSettings', () => {
  it('reads the project file alone, as the editor does', async () => {
    const files = filesOf('[t]\na=1\n', { 'override.cfg': '[t]\na=2\n' });
    expect(await readProjectSettings(files)).toEqual({ 't/a': '1' });
    expect(files.asked).toEqual(['res://project.godot']);
  });

  it('is null without a project file', async () => {
    expect(await readProjectSettings(projectOf({}))).toBeNull();
  });
});

interface Measured {
  readonly project: string;
  readonly beside: Record<string, string>;
  /** `ProjectSettings.get_setting_with_override` in a game of Godot 4.6.3, undefined for no setting. */
  readonly godot: Record<string, string | undefined>;
}

const MEASURED: Record<string, Measured> = {
  'override.cfg over the project': {
    project: '[t]\na=1\nb=1\n',
    beside: { 'override.cfg': '[t]\nb=2\nc=2\n' },
    godot: { 't/a': '1', 't/b': '2', 't/c': '2' },
  },
  'the named file over override.cfg': {
    project: `[application]\n${NAMED}="res://named.cfg"\n[t]\nb=1\nc=1\n`,
    beside: { 'override.cfg': '[t]\nb=2\nc=2\n', 'named.cfg': '[t]\nc=3\n' },
    godot: { 't/b': '2', 't/c': '3' },
  },
  'a file that override.cfg names': {
    project: '[t]\nc=1\n',
    beside: { 'override.cfg': `[application]\n${NAMED}="res://named.cfg"\n`, 'named.cfg': '[t]\nc=3\n' },
    godot: { 't/c': '3' },
  },
  'a named path from the root of the project': {
    project: `[application]\n${NAMED}="./sub/named.txt"\n[t]\nc=1\n`,
    beside: { 'sub/named.txt': '[t]\nc=3\n' },
    godot: { 't/c': '3' },
  },
  'a named file that is missing': {
    project: `[application]\n${NAMED}="res://gone.cfg"\n[t]\nc=1\n`,
    beside: { 'override.cfg': '[t]\nc=2\n' },
    godot: { 't/c': '2' },
  },
  'a name under a feature that is on': {
    project: `[application]\n${NAMED}.linux="res://named.cfg"\n[t]\nc=1\n`,
    beside: { 'named.cfg': '[t]\nc=3\n' },
    godot: { 't/c': '3' },
  },
  'a named file that names another': {
    project: `[application]\n${NAMED}="res://named.cfg"\n[t]\nc=1\n`,
    beside: {
      'named.cfg': `[application]\n${NAMED}="res://other.cfg"\n[t]\nc=3\n`,
      'other.cfg': '[t]\nc=4\n',
    },
    godot: { 't/c': '3' },
  },
  'a project that turns override files off': {
    project: `[application]\n${NAMED}="res://named.cfg"\n${DISABLED}=true\n[t]\nc=1\n`,
    beside: { 'override.cfg': '[t]\nc=2\n', 'named.cfg': '[t]\nc=3\n' },
    godot: { 't/c': '1' },
  },
  'a project that turns them off with a number, under a feature': {
    project: `[application]\n${DISABLED}.pc=1\n[t]\nc=1\n`,
    beside: { 'override.cfg': '[t]\nc=2\n' },
    godot: { 't/c': '1' },
  },
  'an override.cfg that turns the named file off': {
    project: `[application]\n${NAMED}="res://named.cfg"\n[t]\nc=1\n`,
    beside: {
      'override.cfg': `[application]\n${DISABLED}=true\n[t]\nc=2\n`,
      'named.cfg': '[t]\nc=3\n',
    },
    godot: { 't/c': '2' },
  },
  'a setting that a null erases': {
    project: '[t]\nc=1\nd=1\n',
    beside: { 'override.cfg': '[t]\nc=null\n' },
    godot: { 't/c': undefined, 't/d': '1' },
  },
  'the place of an override the project erased': {
    project: '[t]\nk=1\nk.linux=7\nk.pc=8\nk.linux=null\n',
    beside: { 'override.cfg': '[t]\nk.linux=9\n' },
    godot: { 't/k': '9' },
  },
  'a plain name under an override of the project': {
    project: '[t]\nk=1\nk.pc=8\n',
    beside: { 'override.cfg': '[t]\nk=2\nk.linux=9\n' },
    godot: { 't/k': '8' },
  },
  'a custom feature': {
    project: '[t]\nk=1\nk.demo=5\n',
    beside: { 'override.cfg': '_custom_features="demo"\n' },
    godot: { 't/k': '5' },
  },
  'a file that Godot refuses half way': {
    project: `[application]\n${NAMED}="res://named.cfg"\n[t]\na=1\nb=1\nc=1\n`,
    beside: { 'override.cfg': '[t]\na=2\nb=]\nc=2\n', 'named.cfg': '[t]\nc=3\n' },
    godot: { 't/a': '2', 't/b': '1', 't/c': '3' },
  },
  'a file from a newer version of Godot': {
    project: '[t]\na=1\nb=1\n',
    beside: { 'override.cfg': 't/a=2\nconfig_version=6\nt/b=2\n' },
    godot: { 't/a': '2', 't/b': '1' },
  },
  'a config_version under a heading': {
    project: '[t]\nb=1\n',
    beside: { 'override.cfg': '[t]\nconfig_version=6\nb=2\n' },
    godot: { 't/b': '2', 't/config_version': '6' },
  },
};

describe('readGameSettings', () => {
  it.each(Object.entries(MEASURED))('reads %s as a game does', async (_, { project, beside, godot }) => {
    const files = filesOf(project, beside);
    const settings = (await readGameSettings(files)) ?? (await readProjectSettings(files));
    const read = Object.keys(godot).map((name) => [name, projectSetting(settings, name)]);
    expect(Object.fromEntries(read)).toEqual(godot);
  });

  it.each(['false', '0', '0.0'])('reads the files of a project that turns them off with %s', async (off) => {
    const files = filesOf(`[application]\n${DISABLED}=${off}\n`, { 'override.cfg': '[t]\na=2\n' });
    expect(projectSetting(await readGameSettings(files), 't/a')).toBe('2');
  });

  it('is null where no override file changes the project', async () => {
    const files = filesOf('[t]\na=1\n');
    expect(await readGameSettings(files)).toBeNull();
    expect(files.asked).toEqual(['res://project.godot', 'res://override.cfg']);
  });

  it('is null without a project file, which no game starts from', async () => {
    const files = projectOf({ 'res://override.cfg': '[t]\na=2\n' });
    expect(await readGameSettings(files)).toBeNull();
    expect(files.asked).toEqual(['res://project.godot']);
  });

  it.each([
    ['a text it refuses', '[t]\na=1\nb=]\n'],
    ['a newer version', 'config_version=6\n[t]\na=1\n'],
  ])('is null for a project file with %s, which no game starts from', async (_, project) => {
    expect(await readGameSettings(filesOf(project, { 'override.cfg': '[t]\na=2\n' }))).toBeNull();
  });

  it.each(['user://settings.cfg', '/etc/settings.cfg', 'uid://abc'])(
    'asks the host for no file outside the project: %s',
    async (path) => {
      const files = filesOf(`[application]\n${NAMED}="${path}"\n`);
      expect(await readGameSettings(files)).toBeNull();
      expect(files.asked).toEqual(['res://project.godot', 'res://override.cfg']);
    }
  );
});

describe('a settings file that Godot refuses', () => {
  it('gives one warning for an override file, to the paths of the override files and to the game', async () => {
    const files = () => filesOf('[t]\na=1\n', { 'override.cfg': '[once]\na=]\n' });
    const warnings = await warningsWhile(async () => {
      await overrideFilePaths(files());
      await readGameSettings(files());
      await readGameFiles(files());
    });
    expect(warnings).toEqual([expect.stringContaining('res://override.cfg at line 2')]);
  });

  it('gives one warning for the project file, to the editor and to the game', async () => {
    const files = filesOf('[once]\na=]\n');
    const warnings = await warningsWhile(async () => {
      await readProjectSettings(files);
      await readGameSettings(files);
      await readProjectSettings(files);
    });
    expect(warnings).toEqual([expect.stringContaining('res://project.godot at line 2')]);
  });

  it('gives one warning for a newer project file, to the game alone', async () => {
    const files = filesOf('config_version=6\n[newer]\na=1\n');
    expect(await warningsWhile(() => readProjectSettings(files))).toEqual([]);
    const warnings = await warningsWhile(async () => {
      await readGameSettings(files);
      await readGameSettings(files);
    });
    expect(warnings).toEqual([expect.stringContaining('res://project.godot at config_version 6')]);
  });

  it('gives a warning for each content, and for each file that holds it', async () => {
    const refused = '[each]\na=]\n';
    const warnings = await warningsWhile(async () => {
      await readGameSettings(filesOf('[t]\na=1\n', { 'override.cfg': refused }));
      await readGameSettings(filesOf('[t]\na=1\n', { 'override.cfg': `; edited\n${refused}` }));
      await readProjectSettings(filesOf(refused));
    });
    expect(warnings).toEqual([
      expect.stringContaining('res://override.cfg at line 2'),
      expect.stringContaining('res://override.cfg at line 3'),
      expect.stringContaining('res://project.godot at line 2'),
    ]);
  });
});

describe('readGameFiles', () => {
  it('gives each file the game loads with its writes, in load order, and none that is missing', async () => {
    const files = filesOf('[t]\na="1"\n', {
      'override.cfg': `[application]\n${NAMED}="sub/game.cfg"\n`,
      'sub/game.cfg': '[t]\na=null\n',
    });
    expect(await readGameFiles(files)).toEqual([
      { path: 'res://project.godot', writes: [['t/a', '1', '"1"']] },
      {
        path: 'res://override.cfg',
        writes: [[`application/${NAMED}`, 'sub/game.cfg', '"sub/game.cfg"']],
      },
      { path: 'res://sub/game.cfg', writes: [['t/a', null, 'null']] },
    ]);
  });

  it('is null where no override file changes the project', async () => {
    expect(await readGameFiles(filesOf('[t]\na=1\n'))).toBeNull();
  });

  it('is null for a project file that Godot refuses, whatever the override files write', async () => {
    expect(await readGameFiles(filesOf('[t]\na=]\n', { 'override.cfg': '[t]\na=2\n' }))).toBeNull();
  });
});

describe('settingsOver', () => {
  it('lets a later file win, and erase', () => {
    const settings = settingsOver([
      {
        path: 'res://project.godot',
        writes: [
          ['a', '1'],
          ['b', '1'],
          ['c', '1'],
        ],
      },
      {
        path: 'res://override.cfg',
        writes: [
          ['b', '2'],
          ['c', null],
        ],
      },
    ]);
    expect(settings).toEqual({ a: '1', b: '2' });
  });

  it('is empty for no file', () => {
    expect(settingsOver([])).toEqual({});
  });

  it('erases nothing where no earlier file writes the setting', () => {
    expect(settingsOver([{ path: 'res://override.cfg', writes: [['a', null]] }])).toEqual({});
  });
});

describe('followSettings', () => {
  /** A bus over `files`, whose reads of the project land in `landed`. */
  function follow(files: Record<string, string>) {
    const bus = new FileEventBus({ loadResource: async (path) => files[path] ?? null });
    const landed: (Record<string, string> | null)[] = [];
    const stop = followSettings(bus, readGameSettings, (settings) => landed.push(settings));
    return { bus, landed, stop };
  }

  it('reads again once a file it asked for arrives', async () => {
    const files: Record<string, string> = { 'res://project.godot': '[t]\na=1\n' };
    const { bus, landed } = follow(files);
    await vi.waitFor(() => expect(landed).toEqual([null]));

    files['res://override.cfg'] = '[t]\na=2\n';
    bus.invalidate('res://override.cfg');
    await vi.waitFor(() => expect(landed).toEqual([null, { 't/a': '2' }]));
  });

  it('reads nothing again after a change to another file', async () => {
    const { bus, landed } = follow({ 'res://project.godot': '[t]\na=1\n' });
    await vi.waitFor(() => expect(landed).toEqual([null]));

    bus.invalidate('res://icon.png');
    await new Promise((resolve) => setTimeout(resolve));
    expect(landed).toEqual([null]);
  });

  it('lands only the latest of two reads', async () => {
    const files: Record<string, string> = { 'res://project.godot': '', 'res://override.cfg': '[t]\na=1\n' };
    const { bus, landed } = follow(files);
    files['res://override.cfg'] = '[t]\na=2\n';
    bus.invalidate('res://project.godot');
    await vi.waitFor(() => expect(landed).toEqual([{ 't/a': '2' }]));
  });

  it('lands no read after the stop', async () => {
    const { landed, stop } = follow({ 'res://project.godot': '', 'res://override.cfg': '[t]\na=1\n' });
    stop();
    await new Promise((resolve) => setTimeout(resolve));
    expect(landed).toEqual([]);
  });
});

describe('overrideFilePaths', () => {
  it('is override.cfg and the file the project names, held or not', async () => {
    const files = filesOf(`[application]\n${NAMED}="sub/game.txt"\n`);
    expect(await overrideFilePaths(files)).toEqual(['res://override.cfg', 'res://sub/game.txt']);
  });

  it('is the file that override.cfg names', async () => {
    const files = filesOf('', { 'override.cfg': `[application]\n${NAMED}="res://game.cfg"\n` });
    expect(await overrideFilePaths(files)).toEqual(['res://override.cfg', 'res://game.cfg']);
  });

  it.each([
    ['without a project file', projectOf({})],
    ['for a project that turns override files off', filesOf(`[application]\n${DISABLED}=true\n`)],
  ])('is empty %s', async (_, files) => {
    expect(await overrideFilePaths(files)).toEqual([]);
  });
});
