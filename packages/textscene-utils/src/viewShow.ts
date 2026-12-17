/** The editor helpers a view draws, named after Godot's editor toggle where Godot has one. */
export interface ViewShow {
  /** View Grid (`node_3d_editor_plugin.cpp:6257`). */
  grid: boolean;
  /** View Gizmos (`node_3d_editor_plugin.cpp:6255`). Collision gizmos follow `collisions` alone. */
  gizmos: boolean;
  /** Visible Collision Shapes (`debugger_editor_plugin.cpp:71`). */
  collisions: boolean;
  labels: boolean;
  /** Visible Navigation (`debugger_editor_plugin.cpp:77`). */
  navigation: boolean;
  /** The preview sunlight button (`node_3d_editor_plugin.cpp:9905`). A scene's own light wins (ADR-0025). */
  previewSun: boolean;
  /** The preview environment button (`node_3d_editor_plugin.cpp:9916`). A scene's own environment wins. */
  previewEnvironment: boolean;
  /** The Environment's depth and volumetric fog. Off skips its passes. */
  fog: boolean;
  /** The frame time panel over the view, as View Frame Time (`node_3d_editor_plugin.cpp:6259`). */
  performance: boolean;
  /** Advances shader `TIME`. Godot's editor always does (`renderer_canvas_render_rd.cpp:913`), ADR-0083. */
  playShaders: boolean;
}

/** The grid is off, unlike Godot's (`node_3d_editor_plugin.cpp:6268`), or it lands in every golden. */
export const DEFAULT_SHOW: ViewShow = {
  grid: false,
  gizmos: true,
  collisions: false,
  labels: true,
  navigation: true,
  previewSun: true,
  previewEnvironment: true,
  fog: true,
  performance: false,
  playShaders: true,
};

/** The game draws no editor helper, each Label3D and fog (`scene_tree.h:142-144`), and moves `TIME`. */
export const RUNNING_GAME_SHOW = {
  grid: false,
  gizmos: false,
  collisions: false,
  labels: true,
  navigation: false,
  previewSun: false,
  previewEnvironment: false,
  fog: true,
  playShaders: true,
} as const satisfies Partial<ViewShow>;

/** `show` over `base`, key by key. A key set to `undefined` keeps its value, as if `show` left it out. */
export function withShown(base: ViewShow, show: Partial<ViewShow> | undefined): ViewShow {
  if (!show) return base;
  const shown = { ...base };
  for (const key of Object.keys(base) as (keyof ViewShow)[]) shown[key] = show[key] ?? base[key];
  return shown;
}

/** Throws for a key `ViewShow` does not have, or a value that is neither a boolean nor `undefined`. */
export function assertShow(show: Partial<ViewShow>): void {
  for (const [key, value] of Object.entries(show)) {
    if (!Object.hasOwn(DEFAULT_SHOW, key)) throw new Error(`expected a key of show, got "${key}"`);
    if (value !== undefined && typeof value !== 'boolean') {
      throw new Error(`expected show.${key} to be a boolean, got ${JSON.stringify(value)}`);
    }
  }
}

export interface ViewQuality {
  renderScale: number;
  shadows: boolean;
  fog: boolean;
  ssao: boolean;
  ssil: boolean;
  ssr: boolean;
  glow: boolean;
  dof: boolean;
  autoExposure: boolean;
  particles: boolean;
}

export const DEFAULT_QUALITY: ViewQuality = {
  renderScale: 1,
  shadows: true,
  fog: true,
  ssao: true,
  ssil: true,
  ssr: true,
  glow: true,
  dof: true,
  autoExposure: true,
  particles: true,
};

export function withQuality(base: ViewQuality, changes?: Partial<ViewQuality>): ViewQuality {
  if (!changes) return base;
  const result = { ...base };
  for (const [key, value] of Object.entries(changes)) {
    if (!Object.hasOwn(base, key)) throw new Error(`expected a key of quality, got "${key}"`);
    if (value === undefined) continue;
    if (key === 'renderScale') {
      if (typeof value !== 'number' || !(value > 0 && value <= 1)) {
        throw new Error('expected quality.renderScale in (0, 1]');
      }
      result.renderScale = value;
    } else {
      if (typeof value !== 'boolean') throw new Error(`expected quality.${key} to be a boolean`);
      result[key as Exclude<keyof ViewQuality, 'renderScale'>] = value;
    }
  }
  return result;
}
