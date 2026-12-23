import { describe, expect, it, vi } from 'vitest';
import { FileEventBus } from '../resources/FileEventBus';
import { openScene } from '../scene/openScene';
import { runningGamesOf } from './runningGames';
import { followSceneSettings, UNREAD_SETTINGS, type SceneSettings } from './sceneSettings';

const PROJECT = 'res://project.godot';
const OVERRIDE = 'res://override.cfg';

/** A followed scene over `files`: each settings that landed, and each path the reads asked for. */
function follow(files: Record<string, string>, runningGames = 0) {
  const asked: string[] = [];
  const provider = {
    async loadResource(path: string) {
      asked.push(path);
      return files[path] ?? null;
    },
  };
  const scene = openScene({ source: null, provider });
  const games = runningGamesOf(scene);
  games.set(runningGames);
  const bus = new FileEventBus(provider);
  const landed: SceneSettings[] = [UNREAD_SETTINGS];
  const stop = followSceneSettings(scene, bus, (settings) => landed.push(settings));
  const lands = (value: string | null) =>
    vi.waitFor(() =>
      expect(landed.at(-1)).toMatchObject({ settings: value && { 't/a': value }, isReading: false })
    );
  return { asked, bus, games, landed, lands, stop };
}

const FILES = { [PROJECT]: '[t]\na=1\n', [OVERRIDE]: '[t]\na=2\n' };

describe('followSceneSettings', () => {
  it('is the project file alone without a running game, and asks for no override file', async () => {
    const { asked, landed, lands } = follow(FILES);
    await lands('1');
    expect(landed.at(-1)!.gameFiles).toBeNull();
    expect(asked).toEqual([PROJECT]);
  });

  it('is what the game loads while one runs, and the project file again once it ends', async () => {
    const { games, landed, lands } = follow(FILES);
    await lands('1');
    games.set(1);
    await lands('2');
    expect(landed.at(-1)!.gameFiles?.map(({ path }) => path)).toEqual([PROJECT, OVERRIDE]);
    games.set(0);
    await lands('1');
  });

  it('keeps the settings of the project, still reading, until those of the game land', async () => {
    const { games, landed, lands } = follow(FILES);
    await lands('1');
    games.set(1);
    expect(landed.at(-1)).toEqual({ settings: { 't/a': '1' }, gameFiles: null, isReading: true });
    await lands('2');
  });

  it('keeps the settings of the game while a second view of it comes and goes', async () => {
    const { games, landed, lands } = follow(FILES, 1);
    await lands('2');
    const count = landed.length;
    games.set(2);
    games.set(1);
    expect(landed).toHaveLength(count);
  });

  it('is the project file for a game with no override file, until one arrives', async () => {
    const files: Record<string, string> = { [PROJECT]: FILES[PROJECT] };
    const { bus, landed, lands } = follow(files, 1);
    await lands('1');
    expect(landed.at(-1)!.gameFiles).toBeNull();
    files[OVERRIDE] = FILES[OVERRIDE];
    bus.invalidate(OVERRIDE);
    await lands('2');
  });

  it('is null in a folder with no project file', async () => {
    await follow({}, 1).lands(null);
  });

  it('lands nothing after the stop', async () => {
    const { bus, games, landed, lands, stop } = follow(FILES);
    await lands('1');
    const count = landed.length;
    stop();
    games.set(1);
    bus.invalidate(PROJECT);
    await new Promise((resolve) => setTimeout(resolve));
    expect(landed).toHaveLength(count);
  });
});
