import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  projectUsesPhysicalLightUnits,
  projectThemeScale,
  projectViewportSize,
  projectDefaultFontHinting,
  DEFAULT_THEME_SCALE,
  type ProjectSettings,
  type ProjectViewportSize,
} from '../../parser/projectSettingsParser.js';
import type { FontHinting } from '../../godot/text/textServerEnums.js';
import {
  PROJECT_DEFAULT_VIEWPORT_WIDTH,
  PROJECT_DEFAULT_VIEWPORT_HEIGHT,
} from '../../godot/project/project.js';
import type { FileEventBus } from '../../resources/FileEventBus.js';
import { useResourceLoader } from '../../resources/ResourceLoaderContext.js';
import {
  readGameSettings,
  readProjectSettings,
  recordAsked,
  type SettingsFiles,
} from '../../resources/projectSettingsFile.js';
import { usePendingWhile } from '../../resources/usePendingWhile.js';
import { useOptionalHierarchy } from './HierarchyContext.js';

export interface ProjectSettingsValue {
  /** Raw settings by full name, such as `gui/theme/default_theme_scale`, or null. */
  settings: ProjectSettings | null;
  /** `gui/theme/default_theme_scale`, clamped, or 1.0 without a project. */
  themeScale: number;
  /** `display/window/size/viewport_*`, or Godot's 1152x648 without a project. */
  viewportSize: ProjectViewportSize;
  /** `gui/theme/default_font_hinting`, which the default font takes once (`theme_db.cpp:56`). */
  defaultFontHinting: FontHinting;
  /** False for a new scene until its files are read: a value may still be Godot's default. */
  isSettled: boolean;
}

const DEFAULT_VALUE: ProjectSettingsValue = {
  settings: null,
  themeScale: DEFAULT_THEME_SCALE,
  viewportSize: {
    width: PROJECT_DEFAULT_VIEWPORT_WIDTH,
    height: PROJECT_DEFAULT_VIEWPORT_HEIGHT,
  },
  defaultFontHinting: projectDefaultFontHinting(null),
  isSettled: true,
};

const ProjectSettingsContext = createContext<ProjectSettingsValue>(DEFAULT_VALUE);
ProjectSettingsContext.displayName = 'ProjectSettingsContext';

export interface ProjectSettingsProviderProps {
  children: ReactNode;
}

/** Null settings when the file is absent or is not a `project.godot`. */
export function ProjectSettingsProvider({ children }: ProjectSettingsProviderProps) {
  const value = useSettingsValue(useSettingsRead(readProjectSettings));
  return <ProjectSettingsContext.Provider value={value}>{children}</ProjectSettingsContext.Provider>;
}

/** A running game loads the project's override files, and the editor does not (main.cpp:2056). */
export function GameSettingsProvider({ children }: ProjectSettingsProviderProps) {
  const project = useProjectSettings();
  const game = useSettingsRead(readGameSettings);
  const isSettled = project.isSettled && game.isSettled;
  // Counted, so the first frame shows no window that only the project file sets.
  usePendingWhile(!isSettled);
  const value = useSettingsValue({ settings: game.settings ?? project.settings, isSettled });
  return <ProjectSettingsContext.Provider value={value}>{children}</ProjectSettingsContext.Provider>;
}

type SettingsRead = Pick<ProjectSettingsValue, 'settings' | 'isSettled'>;

/** What `read` gives for the scene's project, and again after a change to a file it asked for. */
function useSettingsRead(read: (files: SettingsFiles) => Promise<ProjectSettings | null>): SettingsRead {
  const loader = useResourceLoader();
  // A new scene reads the files again: a host may move one provider to another project (`setResourceRoot`).
  const scene = useOptionalHierarchy()?.scene;
  const [settings, setSettings] = useState<ProjectSettings | null>(null);
  const [isSettled, setIsSettled] = useState(false);

  useEffect(() => {
    const bus = loader?.fileEventBus;
    // Cleared before the read, or one frame renders the scene with the settings of the previous project.
    setSettings(null);
    setIsSettled(!bus);
    if (!bus) return undefined;
    return followSettings(bus, read, (landed) => {
      setSettings(landed);
      setIsSettled(true);
    });
  }, [loader, scene, read]);

  return { settings, isSettled };
}

/** Only the latest read lands, and none after the returned stop. The old settings stay until it does. */
function followSettings(
  bus: FileEventBus,
  read: (files: SettingsFiles) => Promise<ProjectSettings | null>,
  land: (settings: ProjectSettings | null) => void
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

function useSettingsValue({ settings, isSettled }: SettingsRead): ProjectSettingsValue {
  return useMemo(
    () => ({
      settings,
      themeScale: projectThemeScale(settings),
      viewportSize: projectViewportSize(settings),
      defaultFontHinting: projectDefaultFontHinting(settings),
      isSettled,
    }),
    [settings, isSettled]
  );
}

/** The active scene's project settings. Safe without a provider. */
export function useProjectSettings(): ProjectSettingsValue {
  return useContext(ProjectSettingsContext);
}

export function usePhysicalLightUnits(): boolean {
  return projectUsesPhysicalLightUnits(useProjectSettings().settings);
}
