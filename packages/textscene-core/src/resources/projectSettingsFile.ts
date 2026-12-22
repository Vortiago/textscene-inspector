import { storedSettings, type SettingWrite } from '../godot/project/features.js';
import { underOverrideFiles } from '../godot/project/overrideFiles.js';
import { PROJECT_CONFIG_VERSION, PROJECT_FILE_PATH } from '../godot/project/project.js';
import { boolSlotValue } from '../godot/variant/variantBool.js';
import { projectSetting } from '../parser/projectSetting.js';
import {
  parseProjectSettings,
  parseSettingsFile,
  warnOfRefusedSettings,
  type ProjectSettings,
  type SettingsFile,
} from '../parser/projectSettingsParser.js';
import * as logger from '@textscene/utils/logger';
import type { FileEventBus } from './FileEventBus.js';
import { RES_SCHEME } from './resPath.js';
import { literalPathOf } from './SubResourceResolver.js';

/** Through `tryLoad`, since a project without one of the files is no failure (ADR-0028). */
export type SettingsFiles = Pick<FileEventBus, 'tryLoad'>;

/** The settings of `res://project.godot`, or null where the project has none. */
export async function readProjectSettings(files: SettingsFiles): Promise<ProjectSettings | null> {
  const content = await readText(files, PROJECT_FILE_PATH);
  if (content === null) return null;
  const parsed = parseProjectSettings(content);
  if (parsed) {
    logger.info(`[ProjectSettings] Loaded ${Object.keys(parsed).length} settings from ${PROJECT_FILE_PATH}`);
  }
  return parsed;
}

/** The settings a game of the project runs with, or null where no override file is over the project's own. */
export async function readGameSettings(files: SettingsFiles): Promise<ProjectSettings | null> {
  const writes = await readGameWrites(files);
  return writes && storedSettings(writes);
}

/** What a game of the project loads, in load order, or null where {@link readGameSettings} is null. */
export async function readGameWrites(files: SettingsFiles): Promise<readonly SettingWrite[] | null> {
  const content = await readText(files, PROJECT_FILE_PATH);
  if (content === null) return null;
  const { writes: project, refusal } = untilNewerVersion(parseSettingsFile(content));
  // No game starts from a project file that Godot refuses (project_settings.cpp:816).
  if (refusal) return null;
  const loaded = await underOverrideFiles(project, {
    read: writtenSetting,
    isOn: (writes, name) => boolSlotValue(writtenSetting(writes, name)) === true,
    loadOver: async (writes, path) => {
      const override = await readOverrideFile(files, literalPathOf(path));
      return override ? [...writes, ...override] : writes;
    },
  });
  return loaded === project ? null : loaded;
}

/** The files a game of the project loads over its project file, held or not. */
export async function overrideFilePaths(files: SettingsFiles): Promise<string[]> {
  const { asked, files: recorded } = recordAsked(files);
  await readGameSettings(recorded);
  asked.delete(PROJECT_FILE_PATH);
  return [...asked];
}

/** `files`, and each path that a read through it asks for. */
export function recordAsked(files: SettingsFiles): { asked: Set<string>; files: SettingsFiles } {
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

function writtenSetting(writes: readonly SettingWrite[], name: string): string | undefined {
  return projectSetting(storedSettings(writes), name);
}

/** What the file writes up to the text Godot refuses, or null for no file in the project. */
async function readOverrideFile(files: SettingsFiles, path: string): Promise<readonly SettingWrite[] | null> {
  if (!path.startsWith(RES_SCHEME)) return null;
  const content = await readText(files, path);
  if (content === null) return null;
  const { writes, refusal } = untilNewerVersion(parseSettingsFile(content));
  if (refusal) warnOfRefusedSettings(path, refusal);
  logger.info(`[ProjectSettings] Loaded ${writes.length} settings from ${path}`);
  return writes;
}

async function readText(files: SettingsFiles, path: string): Promise<string | null> {
  const content = await files.tryLoad(path, 'ProjectSettings');
  return typeof content === 'string' ? content : null;
}

/** Godot stops at the version of a file from a newer Godot (project_settings.cpp:977). */
function untilNewerVersion(file: SettingsFile): SettingsFile {
  const at = file.writes.findIndex(
    ([name, version]) => name === 'config_version' && Number(version) > PROJECT_CONFIG_VERSION
  );
  if (at === -1) return file;
  const refusal = `config_version ${file.writes[at]![1]}, newer than ${PROJECT_CONFIG_VERSION}`;
  return { writes: file.writes.slice(0, at), refusal };
}
