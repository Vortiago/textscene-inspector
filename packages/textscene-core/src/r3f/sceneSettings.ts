import type { ProjectSettings } from '../parser/projectSettingsParser.js';
import type { FileEventBus } from '../resources/FileEventBus.js';
import {
  followSettings,
  readGameFiles,
  readProjectSettings,
  settingsOver,
  type LoadedSettingsFile,
} from '../resources/projectSettingsFile.js';
import type { Scene } from '../scene/openScene.js';
import { runningGamesOf } from './runningGames.js';

/** What a scene answers under: the settings of the game while one runs it, else those of the project file. */
export interface SceneSettings {
  readonly settings: ProjectSettings | null;
  /** What the game loads, in load order, or null where the project file alone counts. */
  readonly gameFiles: readonly LoadedSettingsFile[] | null;
  readonly isReading: boolean;
}

export const UNREAD_SETTINGS: SceneSettings = { settings: null, gameFiles: null, isReading: true };

/** Undefined while the read runs. */
type Read<T> = T | null | undefined;

/** Calls `land` with each change. Returns the stop. */
export function followSceneSettings(
  scene: Scene,
  bus: FileEventBus,
  land: (settings: SceneSettings) => void
): () => void {
  const games = runningGamesOf(scene);
  let project: Read<ProjectSettings>;
  let game: Read<Omit<SceneSettings, 'isReading'>> = null;
  let stopGame: (() => void) | null = null;

  const landReads = () =>
    land({
      ...(game ?? { settings: project ?? null, gameFiles: null }),
      isReading: project === undefined || game === undefined,
    });
  const startGame = () => {
    game = undefined;
    stopGame = followSettings(bus, readGameFiles, (gameFiles) => {
      game = gameFiles && { settings: settingsOver(gameFiles), gameFiles };
      landReads();
    });
  };
  const endGame = () => {
    stopGame?.();
    stopGame = null;
    game = null;
  };
  const followGames = () => {
    const isRunning = games.get() > 0;
    if (isRunning === (stopGame !== null)) return;
    if (isRunning) startGame();
    else endGame();
    landReads();
  };

  const stopProject = followSettings(bus, readProjectSettings, (read) => {
    project = read;
    landReads();
  });
  if (games.get() > 0) startGame();
  const stopGames = games.subscribe(followGames);
  return () => {
    stopProject();
    stopGames();
    endGame();
  };
}
