import { storedSettings, type SettingWrite } from '../godot/project/features.js';
import { underOverrideFiles } from '../godot/project/overrideFiles.js';
import { PROJECT_CONFIG_VERSION, PROJECT_FILE_PATH } from '../godot/project/project.js';
import { boolSlotValue } from '../godot/variant/variantBool.js';
import { projectSetting } from '../parser/projectSetting.js';
import {
  parseSettingsFile,
  settingsOfWrites,
  warnOfRefusedSettings,
  type ProjectSettings,
  type SettingsFile,
} from '../parser/projectSettingsParser.js';
import { perObject } from '@textscene/utils/perObject';
import { recentlyRead } from '../utils/recentlyRead.js';
import * as logger from '@textscene/utils/logger';
import type { FileEventBus } from './FileEventBus.js';
import { RES_SCHEME } from './resPath.js';
import { literalPathOf } from './SubResourceResolver.js';

/** Through `tryLoad`, since a project without one of the files is no failure (ADR-0028). */
export type SettingsFiles = Pick<FileEventBus, 'tryLoad'>;

/** A settings file that a game loads, and what it writes up to the text Godot refuses. */
export interface LoadedSettingsFile {
  readonly path: string;
  readonly writes: readonly SettingWrite[];
}

/** The settings of `res://project.godot`, or null where the project has none. */
export async function readProjectSettings(files: SettingsFiles): Promise<ProjectSettings | null> {
  const content = await readText(files, PROJECT_FILE_PATH);
  if (content === null) return null;
  const { writes } = sharedParse(PROJECT_FILE_PATH, content, parseSettingsFile);
  const settings = settingsOfWrites(writes);
  if (!settings) return null;
  logger.info(`[ProjectSettings] Loaded ${Object.keys(settings).length} settings from ${PROJECT_FILE_PATH}`);
  return settings;
}

/** The settings a game of the project runs with, or null where no override file is over the project's own. */
export async function readGameSettings(files: SettingsFiles): Promise<ProjectSettings | null> {
  const loaded = await readGameFiles(files);
  return loaded && settingsOver(loaded);
}

/** The files a game of the project loads, in load order, or null where {@link readGameSettings} is null. */
export async function readGameFiles(files: SettingsFiles): Promise<readonly LoadedSettingsFile[] | null> {
  const content = await readText(files, PROJECT_FILE_PATH);
  if (content === null) return null;
  const { writes, refusal } = asGameReads(sharedParse(PROJECT_FILE_PATH, content, parseSettingsFile));
  // No game starts from a project file that Godot refuses.
  if (refusal) return null; // project_settings.cpp:853
  const project: readonly LoadedSettingsFile[] = [{ path: PROJECT_FILE_PATH, writes }];
  const loaded = await underOverrideFiles(project, {
    read: writtenSetting,
    isOn: (earlier, name) => boolSlotValue(writtenSetting(earlier, name)) === true,
    loadOver: async (earlier, path) => {
      const override = await readOverrideFile(files, literalPathOf(path));
      return override ? [...earlier, override] : earlier;
    },
  });
  return loaded === project ? null : loaded;
}

/** The settings that `loaded`, in load order, leave. */
export function settingsOver(loaded: readonly LoadedSettingsFile[]): ProjectSettings {
  return storedSettings(loaded.flatMap(({ writes }) => writes));
}

/** The files a game of the project loads over its project file, held or not. */
export async function overrideFilePaths(files: SettingsFiles): Promise<string[]> {
  const { asked, files: recorded } = recordAsked(files);
  await readGameSettings(recorded);
  asked.delete(PROJECT_FILE_PATH);
  return [...asked];
}

/** `files`, and each path that a read through it asks for. */
function recordAsked(files: SettingsFiles): { asked: Set<string>; files: SettingsFiles } {
  const asked = new Set<string>();
  return {
    asked,
    files: {
      tryLoad(path, type) {
        asked.add(path);
        return files.tryLoad(path, type);
      },
    },
  };
}

/**
 * Only the latest read lands, and none after the returned stop.
 *
 * @canonical Read a project's settings again after a change to each file the read asked for
 */
export function followSettings<T>(
  bus: FileEventBus,
  read: (files: SettingsFiles) => Promise<T>,
  land: (settings: T) => void
): () => void {
  let latestRead = 0;
  const { asked, files } = recordAsked(bus);
  const readAgain = async (): Promise<void> => {
    const thisRead = ++latestRead;
    const settings = await read(files);
    if (thisRead === latestRead) land(settings);
  };
  const onInvalidated = (path: string) => {
    if (asked.has(path)) void readAgain();
  };
  void readAgain();
  bus.on('invalidated', onInvalidated);
  return () => {
    latestRead++;
    bus.off('invalidated', onInvalidated);
  };
}

function writtenSetting(loaded: readonly LoadedSettingsFile[], name: string): string | undefined {
  return projectSetting(settingsOver(loaded), name);
}

/** Null for no file in the project. */
async function readOverrideFile(files: SettingsFiles, path: string): Promise<LoadedSettingsFile | null> {
  if (!path.startsWith(RES_SCHEME)) return null;
  const content = await readText(files, path);
  if (content === null) return null;
  const { writes } = sharedParse(path, content, parseOverrideFile);
  logger.info(`[ProjectSettings] Loaded ${writes.length} settings from ${path}`);
  return { path, writes };
}

async function readText(files: SettingsFiles, path: string): Promise<string | null> {
  const content = await files.tryLoad(path, 'ProjectSettings');
  return typeof content === 'string' ? content : null;
}

/** Room for the files of two projects, each with its project file and the two override files a game loads. */
const SHARED_PARSES = 6;

const recentParse = recentlyRead<string, SettingsFile>(SHARED_PARSES);

/** One parse for all readers of a text: the view, its scene and a drop each read it, and a parse warns. */
function sharedParse(path: string, content: string, parse: (content: string) => SettingsFile): SettingsFile {
  return recentParse(`${path}\n${content}`, () => {
    const file = parse(content);
    if (file.refusal) warnOfRefusedSettings(path, file.refusal);
    return file;
  });
}

/** The project file up to a version the game refuses. One parse is one object, so the refusal warns once. */
const asGameReads = perObject((project: SettingsFile): SettingsFile => {
  const read = untilNewerVersion(project);
  if (read !== project && read.refusal) warnOfRefusedSettings(PROJECT_FILE_PATH, read.refusal);
  return read;
});

const parseOverrideFile = (content: string): SettingsFile => untilNewerVersion(parseSettingsFile(content));

/** project_settings.cpp:977 */
function untilNewerVersion(file: SettingsFile): SettingsFile {
  const at = file.writes.findIndex(
    ([name, version]) => name === 'config_version' && Number(version) > PROJECT_CONFIG_VERSION
  );
  if (at === -1) return file;
  const refusal = `config_version ${file.writes[at]![1]}, newer than ${PROJECT_CONFIG_VERSION}`;
  return { writes: file.writes.slice(0, at), refusal };
}
