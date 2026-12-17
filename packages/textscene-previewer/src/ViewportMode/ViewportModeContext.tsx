import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { isBoolean, readPersisted } from '@textscene/utils/usePersistedState';
import { DEFAULT_SHOW, withShown, type ViewShow } from '@textscene/utils/viewShow';
import {
  QUALITY_STORAGE_KEY,
  isQualityPreference,
  legacyQuality,
  viewQuality,
  type QualityPreference,
} from './quality.js';
import type { ViewportMode } from '@textscene/renderer';

/**
 * The localStorage keys of the persisted viewport preferences. The shell
 * reads them once. `<ViewportToolbar>` writes them on a user choice, and a
 * programmatic change, a per-scene derivation, never persists.
 */
export const VIEWPORT_MODE_STORAGE_KEY = 'tsi.viewportMode';
/**
 * Whether to frame the scene on load. Off by default, as Godot's editor opens
 * at a fixed orbit. A framed scene also puts every object in the frustum, so
 * nothing is culled.
 */
export const FRAME_ON_OPEN_STORAGE_KEY = 'tsi.frameOnOpen';
/** Off opens 2D at zoom 1 on the frame's origin, as a Godot render: captureContext.mjs seeds it. */
export const FIT_ON_OPEN_2D_STORAGE_KEY = 'tsi.fitOnOpen2D';
/** The previewer opens with shaders held, so a scene holds still to inspect (ADR-0083). */
export const PREVIEWER_SHOW: ViewShow = { ...DEFAULT_SHOW, playShaders: false };

/** The helpers a session keeps. A user who hides the fog for speed keeps it hidden on the next open. */
export const SHOW_STORAGE_KEYS = {
  gizmos: 'tsi.showGizmos',
  grid: 'tsi.showGrid',
  fog: 'tsi.showFog',
  performance: 'tsi.showPerformance',
  playShaders: 'tsi.playShaders',
} as const satisfies Partial<Record<keyof ViewShow, string>>;

export type PersistedShowKey = keyof typeof SHOW_STORAGE_KEYS;

export function isPersistedShowKey(key: string): key is PersistedShowKey {
  return Object.hasOwn(SHOW_STORAGE_KEYS, key);
}

/** The viewport preferences a session persists, read once to seed the provider. */
export interface PersistedViewport {
  mode: ViewportMode;
  show: Partial<ViewShow>;
  quality?: QualityPreference;
  frameOnOpen: boolean;
  fitOnOpen2D: boolean;
}

function isViewportMode(value: unknown): value is ViewportMode {
  return value === '2D' || value === '3D' || value === 'in-game';
}

/** The preferences of a session that persisted none: 3D, the default helpers, Godot's fixed orbit. */
const DEFAULT_VIEWPORT: PersistedViewport = {
  mode: '3D',
  show: PREVIEWER_SHOW,
  frameOnOpen: false,
  fitOnOpen2D: true,
};

/** The preferences of the last session. A persisted value of an unexpected shape takes its default. */
export function readPersistedViewport(): PersistedViewport {
  return {
    mode: readPersisted(VIEWPORT_MODE_STORAGE_KEY, DEFAULT_VIEWPORT.mode, isViewportMode),
    quality: readPersisted<QualityPreference | undefined>(
      QUALITY_STORAGE_KEY,
      undefined,
      isQualityPreference
    ),
    show: Object.fromEntries(
      Object.entries(SHOW_STORAGE_KEYS).map(([key, storageKey]) => [
        key,
        readPersisted(storageKey, PREVIEWER_SHOW[key as PersistedShowKey], isBoolean),
      ])
    ),
    frameOnOpen: readPersisted(FRAME_ON_OPEN_STORAGE_KEY, DEFAULT_VIEWPORT.frameOnOpen, isBoolean),
    fitOnOpen2D: readPersisted(FIT_ON_OPEN_2D_STORAGE_KEY, DEFAULT_VIEWPORT.fitOnOpen2D, isBoolean),
  };
}

/** The toolbar's state: the shell hands `mode` and `show` to the view. */
interface ViewportModeValue {
  mode: ViewportMode;
  setMode: (mode: ViewportMode) => void;
  show: ViewShow;
  quality: QualityPreference;
  setQuality: (choice: QualityPreference) => void;
  /** Changes only the keys given. */
  setShow: (show: Partial<Omit<ViewShow, 'fog'>>) => void;
  /** Frame the scene to the viewport on load, instead of Godot's fixed orbit. */
  frameOnOpen: boolean;
  setFrameOnOpen: (frame: boolean) => void;
}

const DEFAULT_VALUE: ViewportModeValue = {
  mode: DEFAULT_VIEWPORT.mode,
  show: PREVIEWER_SHOW,
  frameOnOpen: DEFAULT_VIEWPORT.frameOnOpen,
  quality: legacyQuality(PREVIEWER_SHOW.fog),
  setQuality: () => {},
  setMode: () => {},
  setShow: () => {},
  setFrameOnOpen: () => {},
};

const ViewportModeContext = createContext<ViewportModeValue>(DEFAULT_VALUE);
ViewportModeContext.displayName = 'ViewportModeContext';

export interface ViewportModeProviderProps {
  children: ReactNode;
  initialMode?: ViewportMode;
  /** A key left out has its default. */
  initialShow?: Partial<ViewShow>;
  initialQuality?: QualityPreference;
  initialFrameOnOpen?: boolean;
}

export function ViewportModeProvider({
  children,
  initialMode = DEFAULT_VIEWPORT.mode,
  initialShow,
  initialQuality,
  initialFrameOnOpen = DEFAULT_VIEWPORT.frameOnOpen,
}: ViewportModeProviderProps) {
  const [mode, setMode] = useState<ViewportMode>(initialMode);
  const [show, setWholeShow] = useState(() => withShown(PREVIEWER_SHOW, initialShow));
  const [choice, setQuality] = useState(initialQuality);
  // The old Display preference hid fog in the editor alone, until the first explicit quality choice.
  const quality = choice ?? legacyQuality(mode === 'in-game' || show.fog);
  const [frameOnOpen, setFrameOnOpen] = useState(initialFrameOnOpen);
  const value = useMemo<ViewportModeValue>(
    () => ({
      mode,
      setMode,
      show: { ...show, fog: viewQuality(quality).fog },
      quality,
      setQuality,
      setShow: (given) => setWholeShow((current) => withShown(current, given)),
      frameOnOpen,
      setFrameOnOpen,
    }),
    [mode, show, quality, frameOnOpen]
  );
  return <ViewportModeContext.Provider value={value}>{children}</ViewportModeContext.Provider>;
}

/** Safe without a provider. */
export function useViewportMode(): ViewportModeValue {
  return useContext(ViewportModeContext);
}
