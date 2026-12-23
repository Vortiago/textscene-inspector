/**
 * Parses Godot's `project.godot`, the configuration at a project's `res://` root, into settings
 * keyed by full name. A foreign-format parser outside the resource-slice registry (ADR-0031): no
 * scene names it, so it claims no type name and no bus slot.
 */
import { STRING_ARRAY_FORMS, packedArrayBody } from '../godot/variant/variantParser.js';
import { DEFAULT_MESH_LOD_THRESHOLD } from '../godot/rendering/meshLod.js';
import { OCCLUSION_RAYS_PER_THREAD_DEFAULT } from '../godot/rendering/occlusion/raycastBuffer.js';
import {
  STRING_LITERAL_RE,
  STRING_LITERAL_SOURCE,
  dropTrailingComma,
  splitTopLevel,
} from '../godot/string/string.js';
import { boolSlotValue } from '../godot/variant/variantBool.js';
import { DEFAULT_TIGHTER_SHADOW_CASTER_CULLING } from '../godot/rendering/lights/shadowCasterCull.js';
import {
  DEFAULT_FAST_FILTER_QUALITY,
  type FastFilterQuality,
} from '../godot/rendering/environment/skyReflection.js';
import { DEPTH_PREPASS_DISABLED_VENDORS } from '../godot/rendering/depthPrepassVendors.js';
import {
  DEFAULT_SDF_OVERSIZE,
  DEFAULT_SDF_SCALE,
  SDF_OVERSIZES,
  SDF_SCALES,
  type SdfSettings,
} from '../godot/rendering/canvasSdf.js';
import {
  DOF_PROJECT_DEFAULTS,
  DofBlurQuality,
  DofBokehShape,
  type DofBokeh,
} from '../godot/rendering/environment/depthOfField.js';
import type { ProjectSampling } from '../shaders/uniforms/samplerState.js';
import type { RenderingMethod } from '../shaders/preprocessor/renderingMethod.js';
import {
  dataDirectoryPath,
  extensionListPath,
  PROJECT_DEFAULT_VIEWPORT_WIDTH,
  PROJECT_DEFAULT_VIEWPORT_HEIGHT,
} from '../godot/project/project.js';
import { standardizeLocale } from '../godot/text/standardizeLocale.js';
import { isLocaleRightToLeft } from '../godot/text/textServer.js';
import { fontHintingOf, type FontHinting } from '../godot/text/textServerEnums.js';
import type { LayoutDirectionEnv } from '../godot/scene/control.js';
import {
  DEFAULT_CLEAR_COLOR,
  DEFAULT_DECAL_LIGHT_PROJECTOR_FILTER,
  DEFAULT_TEXTURE_MIPMAP_BIAS,
  DEFAULT_TIME_ROLLOVER_SECONDS,
} from '../godot/rendering/rendering.js';
import { DEFAULT_PHYSICS_CLOCK, type PhysicsClock } from '../godot/scene/physicsTicks.js';
import { INITIAL_SCAN_STATE, scanValueChunk, unquoteLiteral } from './utils.js';
import { ContentScaleAspect, ContentScaleMode, ContentScaleStretch } from '../godot/scene/window.js';
import type { ContentScale } from '../nodes/windows/window/contentScale.js';
import { colorOr } from '../utils/colorParser.js';
import { perObject } from '@textscene/utils/perObject';
import { enumOr, parseOptionalFloat, parseOptionalInt } from './valueParsers.js';
import { GODOT_ROUGHNESS_LIMITER, type RoughnessLimiter } from '../godot/rendering/roughnessLimiter.js';
import { GODOT_SCENE_SHADING, type SceneShading } from '../godot/rendering/sceneShading.js';
import {
  DEFAULT_GLOBAL_SHADER_BUFFER_SIZE,
  MIN_GLES3_GLOBAL_SHADER_BUFFER_SIZE,
  MIN_RD_GLOBAL_SHADER_BUFFER_SIZE,
} from '../godot/rendering/globalShaderBuffer.js';
import { DEFAULT_PRIMITIVE_MESH_TEXEL_SIZE, primitiveMeshTexelSize } from '../godot/scene/primitiveMesh.js';
import {
  VOLUMETRIC_FOG_DEFAULTS,
  type VolumetricFogProjectSettings,
} from '../godot/rendering/environment/volumetricFog.js';
import { canvasShadowAtlasSize } from '../godot/rendering/canvasShadowAtlas.js';
import type { PositionalShadowAtlasSettings } from '../godot/rendering/lights/positionalShadowAtlas.js';
import {
  DEFAULT_SHADOW_QUALITY_LEVEL,
  SHADOW_QUALITIES,
  SHADOW_QUALITY_LEVELS,
  type ShadowQuality,
} from '../godot/rendering/lights/softShadowKernel.js';
import { DIRECTIONAL_SHADOW_SIZE_DEFAULT } from '../godot/rendering/lights/directionalShadow.js';
import { nextPowerOfTwo } from '../godot/math/powerOfTwo.js';
import { MSAA_DISABLED } from '../godot/rendering/msaa.js';
import {
  SSAO_PROJECT_DEFAULTS,
  SSAO_QUALITIES,
  type SsaoProjectSettings,
  type SsaoQuality,
} from '../godot/rendering/environment/screenSpaceAmbientOcclusion.js';
import {
  SSIL_PROJECT_DEFAULTS,
  type SsilProjectSettings,
} from '../godot/rendering/environment/screenSpaceIndirectLighting.js';
import {
  SSS_PROJECT_DEFAULTS,
  SSS_QUALITIES,
  type SssProjectSettings,
} from '../godot/rendering/environment/subsurfaceScattering.js';
import type { Rgba } from '../godot/math/math.js';
import { GlowUpscaleMode } from '../godot/rendering/environment/glow.js';
import {
  LIGHTMAP_BICUBIC_FILTER_DEFAULT,
  PROBE_CAPTURE_UPDATE_SPEED_DEFAULT,
} from '../godot/scene/lightmapGi.js';
import {
  DEFAULT_ANISOTROPIC_FILTERING_LEVEL,
  VIEWPORT_DEFAULT_CANVAS_ITEM_TEXTURE_FILTER,
  VIEWPORT_DEFAULT_CANVAS_ITEM_TEXTURE_REPEAT,
  VIEWPORT_TEXTURE_FILTERS,
  VIEWPORT_TEXTURE_REPEATS,
  viewportCanvasItemTextureDefaults,
  ROOT_POSITIONAL_SHADOW_ATLAS,
  viewportPositionalShadowAtlas,
  ScreenSpaceAA,
  type CanvasItemTextureDefaults,
} from '../godot/scene/viewport.js';

/**
 * A `key=value` line as `parse_tag_assign_eof` reads it (`variant_parser.cpp:1932-1950`): blanks may precede the `=`,
 * and a key is quoted where the writer quotes it, as for a Unicode autoload name (`property_name_encode`,
 * `ustring.cpp:5056-5067`). A feature-tagged override like `renderer/rendering_method.mobile` is a real key.
 */
const KEY_VALUE = new RegExp(String.raw`^(${STRING_LITERAL_SOURCE}|[^\s="]+)\s*=(.*)$`);
/** A `[section]` heading, and any `;` comment after it. Godot's section names are bare identifiers. */
const SECTION = /^\[([A-Za-z_][A-Za-z0-9_]*)\]\s*(?:;.*)?$/;

/**
 * `project.godot` settings, keyed by full setting name: a string literal's decoded text, as
 * `VariantParser` reads the file back (`project_settings.cpp:964`), and any other value as
 * written. Typed readers exist only for settings this previewer honours, so the store does not
 * become a settings grab-bag.
 */
export type ProjectSettings = Readonly<Record<string, string>>;

/**
 * A `project.godot`'s settings, or null when the text is not one. Null, not a throw: absence and
 * malformedness are both ordinary, and the caller uses Godot's defaults either way. Not
 * `TscnParserCore`: bare `[section]` headings and plain `key=value` lines, the INI shape of
 * `importParser.ts`, leave nothing to diagnose.
 */
export function parseProjectSettings(content: string): ProjectSettings | null {
  const settings: Record<string, string> = {};
  let section: string | null = null;
  let sawSetting = false;

  const lines = content.split('\n');
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at]!.trim();
    if (line === '' || line.startsWith(';')) continue;

    const heading = SECTION.exec(line);
    if (heading) {
      section = heading[1]!;
      continue;
    }

    // A wrapped quoted value keeps its first line: no setting this previewer reads is a multi-line string.
    const pair = KEY_VALUE.exec(line);
    if (!pair) continue;
    const [, rawKey, firstLine] = pair;
    const valueLines = [firstLine!.trim()];
    for (
      let state = scanValueChunk(valueLines[0]!, INITIAL_SCAN_STATE);
      state.depth > 0 && at + 1 < lines.length;
    ) {
      const next = lines[++at]!.trim();
      valueLines.push(next);
      state = scanValueChunk(next, state);
    }
    const key = unquoteLiteral(rawKey!);
    // Godot splits a name across heading and key: `theme/default_theme_scale` under
    // `[gui]` is `gui/theme/default_theme_scale`, as `ProjectSettings.get_setting()`
    // takes it. `config_version` above the first heading keeps its bare name.
    settings[section ? `${section}/${key}` : key] = unquoteLiteral(valueLines.join('\n'));
    sawSetting = true;
  }

  return sawSetting ? settings : null;
}

/** Godot's default when the project does not set the scale. */
export const DEFAULT_THEME_SCALE = 1.0;

/**
 * `gui/theme/default_theme_scale`, the multiplier on every default-theme metric
 * (`ThemeDB::initialize_theme()` in `scene/theme/theme_db.cpp`, default 1.0). Clamped
 * here to 0.5-8 as Godot's `make_default_theme` does.
 * Each metric rounds after multiplying ({@link scaledGodotTheme}).
 */
export function projectThemeScale(settings: ProjectSettings | null): number {
  const raw = settings?.['gui/theme/default_theme_scale'];
  // An empty value says nothing, not zero: `Number('')` is 0, which would clamp to 0.5
  // and shrink the UI.
  if (raw === undefined || raw.trim() === '') return DEFAULT_THEME_SCALE;

  const scale = Number(raw);
  // An unparseable or non-finite value falls back, not a collapsed UI.
  if (!Number.isFinite(scale)) return DEFAULT_THEME_SCALE;
  return Math.min(Math.max(scale, 0.5), 8);
}

/** The project viewport rectangle, in pixels. */
export interface ProjectViewportSize {
  width: number;
  height: number;
}

/**
 * `display/window/size/viewport_*`: the rect a 2D scene is composed against and a root
 * Control anchors to. Per axis, as Godot falls back per setting. Both settings are INT
 * (`project_settings.cpp:1711-1712`), so a fraction truncates. An unreadable or
 * non-positive value takes the default: a zero-width viewport cannot be laid out.
 */
export function projectViewportSize(settings: ProjectSettings | null): ProjectViewportSize {
  return {
    width: windowSizeOr(settings, 'viewport_width', PROJECT_DEFAULT_VIEWPORT_WIDTH),
    height: windowSizeOr(settings, 'viewport_height', PROJECT_DEFAULT_VIEWPORT_HEIGHT),
  };
}

/** A `display/window/size/<key>` pixel count above 0, else `fallback`. */
function windowSizeOr(settings: ProjectSettings | null, key: string, fallback: number): number {
  return positiveOr(parseOptionalInt(settings?.[`display/window/size/${key}`]), fallback);
}

function positiveOr(value: number | undefined, fallback: number): number {
  return value === undefined || value <= 0 ? fallback : value;
}

/** Each axis its override above 0 (`main.cpp:2635-2644`), under every window mode (ADR-0087). */
export function projectWindowSize(settings: ProjectSettings | null): ProjectViewportSize {
  const viewport = projectViewportSize(settings);
  return {
    width: windowSizeOr(settings, 'window_width_override', viewport.width),
    height: windowSizeOr(settings, 'window_height_override', viewport.height),
  };
}

const CONTENT_SCALE_MODES = new Map<string, number>([
  ['canvas_items', ContentScaleMode.CANVAS_ITEMS],
  ['viewport', ContentScaleMode.VIEWPORT],
]);

const CONTENT_SCALE_ASPECTS = new Map<string, number>([
  ['keep', ContentScaleAspect.KEEP],
  ['keep_width', ContentScaleAspect.KEEP_WIDTH],
  ['keep_height', ContentScaleAspect.KEEP_HEIGHT],
  ['expand', ContentScaleAspect.EXPAND],
]);

/** `main.cpp:4528-4562`, defaults at `project_settings.cpp:1776-1779`, factor setter `window.cpp:1774`. */
export function projectContentScale(settings: ProjectSettings | null): ContentScale {
  const setting = (key: string) => settings?.[`display/window/stretch/${key}`];
  const { width, height } = projectViewportSize(settings);
  return {
    mode: CONTENT_SCALE_MODES.get(setting('mode') ?? 'disabled') ?? ContentScaleMode.DISABLED,
    aspect: CONTENT_SCALE_ASPECTS.get(setting('aspect') ?? 'keep') ?? ContentScaleAspect.IGNORE,
    stretch:
      setting('scale_mode') === 'integer' ? ContentScaleStretch.INTEGER : ContentScaleStretch.FRACTIONAL,
    size: { x: width, y: height },
    factor: positiveOr(parseOptionalFloat(setting('scale')), 1),
  };
}

/**
 * `rendering/environment/defaults/default_clear_color`, sRGB, which every opaque viewport clears to
 * (`renderer_viewport.cpp:371,751`), or Godot's default for an absent or malformed value.
 */
export function projectClearColor(settings: ProjectSettings | null): Rgba {
  return colorOr(settings?.['rendering/environment/defaults/default_clear_color'], DEFAULT_CLEAR_COLOR);
}

const CANVAS_TEXTURE_FILTER_SETTING = 'rendering/textures/canvas_textures/default_texture_filter';
const CANVAS_TEXTURE_REPEAT_SETTING = 'rendering/textures/canvas_textures/default_texture_repeat';

/** The viewport's own defaults, Linear and Disabled, for a project with no settings file. */
const VIEWPORT_CANVAS_TEXTURE_DEFAULTS = viewportCanvasItemTextureDefaults(
  VIEWPORT_DEFAULT_CANVAS_ITEM_TEXTURE_FILTER,
  VIEWPORT_DEFAULT_CANVAS_ITEM_TEXTURE_REPEAT
);

/**
 * Read once for each settings object: every CanvasItem asks, and a value the setter refuses warns
 * once, not once for each item.
 */
const canvasTextureDefaultsOf = perObject((settings: ProjectSettings): CanvasItemTextureDefaults =>
  viewportCanvasItemTextureDefaults(
    enumOr(
      settings[CANVAS_TEXTURE_FILTER_SETTING],
      VIEWPORT_DEFAULT_CANVAS_ITEM_TEXTURE_FILTER,
      VIEWPORT_TEXTURE_FILTERS,
      CANVAS_TEXTURE_FILTER_SETTING
    ),
    enumOr(
      settings[CANVAS_TEXTURE_REPEAT_SETTING],
      VIEWPORT_DEFAULT_CANVAS_ITEM_TEXTURE_REPEAT,
      VIEWPORT_TEXTURE_REPEATS,
      CANVAS_TEXTURE_REPEAT_SETTING
    )
  )
);

/**
 * `rendering/textures/canvas_textures/default_texture_filter` and `_repeat`, which the editor's scene root
 * takes as its viewport defaults (`editor_node.cpp:451-460`). Every CanvasItem at PARENT_NODE with no
 * ancestor to defer to resolves to them. A value the viewport setter refuses keeps Linear and Disabled.
 */
export function projectCanvasTextureDefaults(settings: ProjectSettings | null): CanvasItemTextureDefaults {
  return settings ? canvasTextureDefaultsOf(settings) : VIEWPORT_CANVAS_TEXTURE_DEFAULTS;
}

/** `rendering/2d/sdf/oversize` and `scale`, the scene root's SDF settings (`editor_node.cpp:516-519`). */
export function projectSdfSettings(settings: ProjectSettings | null): SdfSettings {
  const context = 'project setting rendering/2d/sdf';
  return {
    oversize: enumOr(settings?.['rendering/2d/sdf/oversize'], DEFAULT_SDF_OVERSIZE, SDF_OVERSIZES, context),
    scale: enumOr(settings?.['rendering/2d/sdf/scale'], DEFAULT_SDF_SCALE, SDF_SCALES, context),
  };
}

/**
 * `rendering/2d/shadow_atlas/size`, the texels in one 2D light's shadow map
 * (`renderer_canvas_render_rd.cpp:2060`).
 */
export function projectShadowAtlasSize(settings: ProjectSettings | null): number {
  return canvasShadowAtlasSize(parseOptionalInt(settings?.['rendering/2d/shadow_atlas/size']));
}

/** The camera and light test before the directional split tests (renderer_scene_cull.cpp:3136). */
export function projectTighterShadowCasterCulling(settings: ProjectSettings | null): boolean {
  return (
    boolSlotValue(settings?.['rendering/lights_and_shadows/tighter_shadow_caster_culling']) ??
    DEFAULT_TIGHTER_SHADOW_CASTER_CULLING
  );
}

const SHADOW_SETTING = 'rendering/lights_and_shadows/';
const POSITIONAL_SHADOW_SETTING = `${SHADOW_SETTING}positional_shadow/`;

/** The root viewport's positional shadow atlas (`scene_tree.cpp:2130-2141`). */
export function projectPositionalShadowAtlas(
  settings: ProjectSettings | null
): PositionalShadowAtlasSettings {
  const setting = (name: string) => parseOptionalInt(settings?.[POSITIONAL_SHADOW_SETTING + name]);
  return viewportPositionalShadowAtlas(
    setting('atlas_size'),
    [0, 1, 2, 3].map((quadrant) => setting(`atlas_quadrant_${quadrant}_subdiv`)),
    ROOT_POSITIONAL_SHADOW_ATLAS
  );
}

/** editor_node.cpp:488-495 */
export interface ShadowProjectSettings {
  /** In texels, rounded up to a power of two as the editor rounds it. */
  readonly directionalSize: number;
  readonly directionalQuality: ShadowQuality;
  readonly positionalQuality: ShadowQuality;
}

/** `directional_shadow/size` and both `soft_shadow_filter_quality` settings. */
export function projectShadowSettings(settings: ProjectSettings | null): ShadowProjectSettings {
  const quality = (kind: 'directional' | 'positional'): ShadowQuality => {
    const key = `${SHADOW_SETTING}${kind}_shadow/soft_shadow_filter_quality`;
    const level = enumOr(settings?.[key], DEFAULT_SHADOW_QUALITY_LEVEL, SHADOW_QUALITY_LEVELS, key);
    return SHADOW_QUALITIES[level]!;
  };
  // A size under 1 gives Godot no atlas, a rare case that keeps the default.
  const size = positiveOr(
    parseOptionalInt(settings?.[`${SHADOW_SETTING}directional_shadow/size`]),
    DIRECTIONAL_SHADOW_SIZE_DEFAULT
  );
  return {
    // editor_node.cpp:490, light_storage.cpp:2556
    directionalSize: nextPowerOfTwo(size),
    directionalQuality: quality('directional'),
    positionalQuality: quality('positional'),
  };
}

/** `rendering/lightmapping/primitive_meshes/texel_size`, the world size of a texel in a PrimitiveMesh's UV2. */
export function projectPrimitiveMeshTexelSize(settings: ProjectSettings | null): number {
  const setting = parseOptionalFloat(settings?.['rendering/lightmapping/primitive_meshes/texel_size']);
  return primitiveMeshTexelSize(setting ?? DEFAULT_PRIMITIVE_MESH_TEXEL_SIZE);
}

/** `rendering/limits/time/time_rollover_secs`, which wraps `TIME` (`renderer_compositor_rd.cpp:113`). */
export function projectTimeRolloverSeconds(settings: ProjectSettings | null): number {
  return (
    parseOptionalFloat(settings?.['rendering/limits/time/time_rollover_secs']) ??
    DEFAULT_TIME_ROLLOVER_SECONDS
  );
}

/** `rendering/lightmapping/probe_capture/update_speed`, how fast a dynamic instance's capture follows it. */
export function projectProbeCaptureUpdateSpeed(settings: ProjectSettings | null): number {
  return (
    parseOptionalFloat(settings?.['rendering/lightmapping/probe_capture/update_speed']) ??
    PROBE_CAPTURE_UPDATE_SPEED_DEFAULT
  );
}

/**
 * `rendering/lightmapping/lightmap_gi/use_bicubic_filter`, which every lightmap read takes
 * (`renderer_scene_render_rd.cpp:1732`), or Godot's default for an absent or malformed value.
 */
export function projectUsesLightmapBicubicFilter(settings: ProjectSettings | null): boolean {
  return (
    boolSlotValue(settings?.['rendering/lightmapping/lightmap_gi/use_bicubic_filter']) ??
    LIGHTMAP_BICUBIC_FILTER_DEFAULT
  );
}

// rendering_server.cpp:3702
export function projectUsesPhysicalLightUnits(settings: ProjectSettings | null): boolean {
  return boolSlotValue(settings?.['rendering/lights_and_shadows/use_physical_light_units']) ?? false;
}

const DOF_SETTING = 'rendering/camera/depth_of_field/depth_of_field_';

/** The project's bokeh for every depth of field, or Godot's default for an absent or malformed value. */
export function projectDofBokeh(settings: ProjectSettings | null): DofBokeh {
  const defaults = DOF_PROJECT_DEFAULTS;
  return {
    shape: enumOr(
      settings?.[`${DOF_SETTING}bokeh_shape`],
      defaults.shape,
      Object.values(DofBokehShape),
      'bokeh_shape'
    ),
    quality: enumOr(
      settings?.[`${DOF_SETTING}bokeh_quality`],
      defaults.quality,
      Object.values(DofBlurQuality),
      'bokeh_quality'
    ),
    usesJitter: boolSlotValue(settings?.[`${DOF_SETTING}use_jitter`]) ?? defaults.usesJitter,
  };
}

/**
 * `rendering/environment/glow/upscale_mode`, which every glow read takes
 * (`renderer_scene_render_rd.cpp:1717`): bicubic for any mode above Linear, and for an absent or
 * malformed value, as Godot's default is.
 */
export function projectGlowUsesBicubicUpscale(settings: ProjectSettings | null): boolean {
  const mode = parseOptionalInt(settings?.['rendering/environment/glow/upscale_mode']);
  return (mode ?? GlowUpscaleMode.BICUBIC) > GlowUpscaleMode.LINEAR;
}

/**
 * The `rendering/environment/volumetric_fog/*` settings and `fog/use_legacy_blending`, which Godot
 * reads once for every Environment (`renderer_scene_render_rd.cpp:1726-1728`). A volume side that
 * is not a positive integer keeps its default, since no volume has an empty side.
 */
export function projectVolumetricFogSettings(settings: ProjectSettings | null): VolumetricFogProjectSettings {
  const side = (key: string, fallback: number): number => {
    const value = parseOptionalInt(settings?.[key]);
    return value !== undefined && value > 0 ? value : fallback;
  };
  const flag = (key: string, fallback: boolean): boolean => boolSlotValue(settings?.[key]) ?? fallback;
  return {
    volumeSize: side('rendering/environment/volumetric_fog/volume_size', VOLUMETRIC_FOG_DEFAULTS.volumeSize),
    volumeDepth: side(
      'rendering/environment/volumetric_fog/volume_depth',
      VOLUMETRIC_FOG_DEFAULTS.volumeDepth
    ),
    useFilter: flag('rendering/environment/volumetric_fog/use_filter', VOLUMETRIC_FOG_DEFAULTS.useFilter),
    useLegacyBlending: flag(
      'rendering/environment/fog/use_legacy_blending',
      VOLUMETRIC_FOG_DEFAULTS.useLegacyBlending
    ),
  };
}

/**
 * The `rendering/environment/ssao/*` settings, and the `ssil/quality` and `ssil/half_size` that
 * shape the depth buffer SSAO reads (`ss_effects.cpp:151-180`, `:520-547`).
 */
export function projectAmbientOcclusionSettings(settings: ProjectSettings | null): SsaoProjectSettings {
  const defaults = SSAO_PROJECT_DEFAULTS;
  const quality = (key: string, fallback: SsaoQuality): SsaoQuality =>
    enumOr(settings?.[key], fallback, SSAO_QUALITIES, key);
  const flag = (key: string, fallback: boolean): boolean => boolSlotValue(settings?.[key]) ?? fallback;
  const real = (key: string, fallback: number): number => parseOptionalFloat(settings?.[key]) ?? fallback;
  return {
    quality: quality('rendering/environment/ssao/quality', defaults.quality),
    isHalfSize: flag('rendering/environment/ssao/half_size', defaults.isHalfSize),
    adaptiveTarget: real('rendering/environment/ssao/adaptive_target', defaults.adaptiveTarget),
    blurPasses: parseOptionalInt(settings?.['rendering/environment/ssao/blur_passes']) ?? defaults.blurPasses,
    fadeoutFrom: real('rendering/environment/ssao/fadeout_from', defaults.fadeoutFrom),
    fadeoutTo: real('rendering/environment/ssao/fadeout_to', defaults.fadeoutTo),
    ssilQuality: quality('rendering/environment/ssil/quality', defaults.ssilQuality),
    isSsilHalfSize: flag('rendering/environment/ssil/half_size', defaults.isSsilHalfSize),
  };
}

const SSIL_QUALITY_KEY = 'rendering/environment/ssil/quality';

/** The `rendering/environment/ssil/*` settings (`ss_effects.cpp:103`, `:630-637`). */
export function projectIndirectLightingSettings(settings: ProjectSettings | null): SsilProjectSettings {
  const defaults = SSIL_PROJECT_DEFAULTS;
  const real = (key: string, fallback: number): number => parseOptionalFloat(settings?.[key]) ?? fallback;
  return {
    quality: enumOr(settings?.[SSIL_QUALITY_KEY], defaults.quality, SSAO_QUALITIES, SSIL_QUALITY_KEY),
    isHalfSize: boolSlotValue(settings?.['rendering/environment/ssil/half_size']) ?? defaults.isHalfSize,
    adaptiveTarget: real('rendering/environment/ssil/adaptive_target', defaults.adaptiveTarget),
    blurPasses: parseOptionalInt(settings?.['rendering/environment/ssil/blur_passes']) ?? defaults.blurPasses,
    fadeoutFrom: real('rendering/environment/ssil/fadeout_from', defaults.fadeoutFrom),
    fadeoutTo: real('rendering/environment/ssil/fadeout_to', defaults.fadeoutTo),
  };
}

const SSS_KEY = 'rendering/environment/subsurface_scattering/subsurface_scattering';

/** The `rendering/environment/subsurface_scattering/*` settings (`ss_effects.cpp:346-348`). */
export function projectSubsurfaceScatteringSettings(settings: ProjectSettings | null): SssProjectSettings {
  const defaults = SSS_PROJECT_DEFAULTS;
  const real = (key: string, fallback: number): number => parseOptionalFloat(settings?.[key]) ?? fallback;
  return {
    quality: enumOr(settings?.[`${SSS_KEY}_quality`], defaults.quality, SSS_QUALITIES, `${SSS_KEY}_quality`),
    scale: real(`${SSS_KEY}_scale`, defaults.scale),
    depthScale: real(`${SSS_KEY}_depth_scale`, defaults.depthScale),
  };
}

/** The `Viewport.MSAA` modes of a viewport's 2D and 3D buffers. */
export interface MsaaModes {
  msaa2D: number;
  msaa3D: number;
}

/**
 * `rendering/anti_aliasing/quality/msaa_2d` and `msaa_3d`, which the root viewport takes
 * (`scene/main/scene_tree.cpp:2079-2083`) and the editor's 3D view too
 * (`node_3d_editor_plugin.cpp:3166-3167`). Both default to Disabled.
 */
export function projectMsaaModes(settings: ProjectSettings | null): MsaaModes {
  const mode = (key: string): number => parseOptionalInt(settings?.[key]) ?? MSAA_DISABLED;
  return {
    msaa2D: mode('rendering/anti_aliasing/quality/msaa_2d'),
    msaa3D: mode('rendering/anti_aliasing/quality/msaa_3d'),
  };
}

/** `screen_space_aa` for the root viewport (`scene_tree.cpp:2091-2092`). */
export function projectScreenSpaceAa(settings: ProjectSettings | null): number {
  return (
    parseOptionalInt(settings?.['rendering/anti_aliasing/quality/screen_space_aa']) ?? ScreenSpaceAA.DISABLED
  );
}

/** The `res://` path a project setting names, or null for no setting and an empty one. */
function projectFilePath(settings: ProjectSettings | null, key: string): string | null {
  return settings?.[key]?.trim() || null;
}

/** The root world's fallback Environment, `default_environment` (`scene/main/scene_tree.cpp:2151-2179`). */
export function projectDefaultEnvironmentPath(settings: ProjectSettings | null): string | null {
  return projectFilePath(settings, 'rendering/environment/defaults/default_environment');
}

/** `gui/theme/custom`, the project theme (`ThemeDB::initialize_theme`, `scene/theme/theme_db.cpp:52`). */
export function projectThemePath(settings: ProjectSettings | null): string | null {
  return projectFilePath(settings, 'gui/theme/custom');
}

/** `gui/theme/custom_font`, the project default font (`theme_db.cpp:53`). */
export function projectFontPath(settings: ProjectSettings | null): string | null {
  return projectFilePath(settings, 'gui/theme/custom_font');
}

/**
 * `gui/theme/default_font_generate_mipmaps`, which the default font takes (`theme_db.cpp:64`). Off
 * by default (`text_server.cpp:2387`), so its glyph pages carry no mip chain.
 */
export function projectDefaultFontGeneratesMipmaps(settings: ProjectSettings | null): boolean {
  return boolSlotValue(settings?.['gui/theme/default_font_generate_mipmaps']) ?? false;
}

/** `rendering/2d/snap/snap_2d_transforms_to_pixel`, the root viewport's (scene_tree.cpp:2106-2107). */
export function projectSnaps2DTransformsToPixel(settings: ProjectSettings | null): boolean {
  return boolSlotValue(settings?.['rendering/2d/snap/snap_2d_transforms_to_pixel']) ?? false;
}

/** `gui/theme/default_font_hinting`, which the default font takes (`theme_db.cpp:56`). Light by default (`text_server.cpp:2383`). */
export function projectDefaultFontHinting(settings: ProjectSettings | null): FontHinting {
  return fontHintingOf(parseOptionalInt(settings?.['gui/theme/default_font_hinting']));
}

/** `RS::VIEWPORT_ANISOTROPY_16X`, the last level `Viewport.AnisotropicFiltering` names. */
const MAX_ANISOTROPIC_FILTERING_LEVEL = 4;

/**
 * An authored `anisotropic_filtering_level` that names a `Viewport.AnisotropicFiltering` value, or
 * undefined. Godot shifts `1 << level` unchecked (`material_storage.cpp:2461`), so a level outside
 * the enum has no defined meaning to render.
 */
export function parseAnisotropicFilteringLevel(raw: string | undefined): number | undefined {
  const level = parseOptionalInt(raw);
  return level !== undefined && level >= 0 && level <= MAX_ANISOTROPIC_FILTERING_LEVEL ? level : undefined;
}

/**
 * `rendering/textures/default_filters/anisotropic_filtering_level`, which every viewport takes at
 * construction (`viewport.cpp:5384`). An anisotropic sampler reads `1 << level` taps at most.
 */
export function projectAnisotropicFilteringLevel(settings: ProjectSettings | null): number {
  return (
    parseAnisotropicFilteringLevel(
      settings?.['rendering/textures/default_filters/anisotropic_filtering_level']
    ) ?? DEFAULT_ANISOTROPIC_FILTERING_LEVEL
  );
}

/** The `default_filters` settings every material sampler reads (`material_storage.cpp:2455-2470`). */
export function projectSampling(settings: ProjectSettings | null): ProjectSampling {
  return {
    anisotropicFilteringLevel: projectAnisotropicFilteringLevel(settings),
    useNearestMipmapFilter:
      boolSlotValue(settings?.['rendering/textures/default_filters/use_nearest_mipmap_filter']) === true,
  };
}

const ROUGHNESS_LIMITER = 'rendering/anti_aliasing/screen_space_roughness_limiter';

/** The screen-space roughness limiter settings (`renderer_scene_render_rd.cpp:1714-1716`). */
export function projectRoughnessLimiter(settings: ProjectSettings | null): RoughnessLimiter {
  const setting = (key: string) => settings?.[`${ROUGHNESS_LIMITER}/${key}`];
  return {
    isEnabled: boolSlotValue(setting('enabled')) ?? GODOT_ROUGHNESS_LIMITER.isEnabled,
    amount: parseOptionalFloat(setting('amount')) ?? GODOT_ROUGHNESS_LIMITER.amount,
    limit: parseOptionalFloat(setting('limit')) ?? GODOT_ROUGHNESS_LIMITER.limit,
  };
}

/** The settings each scene shader builds with. No feature override is read. */
export function projectSceneShading(settings: ProjectSettings | null): SceneShading {
  return {
    isVertexShadingForced:
      boolSlotValue(settings?.['rendering/shading/overrides/force_vertex_shading']) ??
      GODOT_SCENE_SHADING.isVertexShadingForced,
    hasSpecularOcclusion:
      boolSlotValue(settings?.['rendering/reflections/specular_occlusion/enabled']) ??
      GODOT_SCENE_SHADING.hasSpecularOcclusion,
  };
}

/** The slots of the global uniform buffer, at least the smallest its renderer makes. */
export function projectGlobalShaderBufferSize(settings: ProjectSettings | null): number {
  const size = parseOptionalInt(settings?.['rendering/limits/global_shader_variables/buffer_size']);
  const isCompatibility = projectRenderingMethod(settings) === 'gl_compatibility';
  const least = isCompatibility ? MIN_GLES3_GLOBAL_SHADER_BUFFER_SIZE : MIN_RD_GLOBAL_SHADER_BUFFER_SIZE;
  return Math.max(least, size ?? DEFAULT_GLOBAL_SHADER_BUFFER_SIZE);
}

/** `rendering/renderer/rendering_method` as written, Forward+ with no key. No feature override is read. */
export function projectRenderingMethod(settings: ProjectSettings | null): RenderingMethod {
  return settings?.['rendering/renderer/rendering_method'] ?? 'forward_plus';
}

/** `LINEAR_MIPMAPS_ANISOTROPIC`, the last filter `RS::DecalFilter` and `RS::LightProjectorFilter` name. */
const MAX_ATLAS_FILTER = 5;

/** A value outside the enum keeps the default (`render_forward_clustered.cpp:3436-3480`). */
function projectAtlasFilter(settings: ProjectSettings | null, key: string): number {
  const filter = parseOptionalInt(settings?.[key]);
  return filter !== undefined && filter >= 0 && filter <= MAX_ATLAS_FILTER
    ? filter
    : DEFAULT_DECAL_LIGHT_PROJECTOR_FILTER;
}

/** `rendering/textures/decals/filter` (`renderer_scene_render_rd.cpp:1730`). */
export const projectDecalFilter = (settings: ProjectSettings | null): number =>
  projectAtlasFilter(settings, 'rendering/textures/decals/filter');

/** `rendering/textures/light_projectors/filter` (`renderer_scene_render_rd.cpp:1731`). */
export const projectLightProjectorFilter = (settings: ProjectSettings | null): number =>
  projectAtlasFilter(settings, 'rendering/textures/light_projectors/filter');

/** The root's `mesh_lod_threshold` (scene_tree.cpp:2103). */
export function projectMeshLodThreshold(settings: ProjectSettings | null): number {
  return (
    parseOptionalFloat(settings?.['rendering/mesh_lod/lod_change/threshold_pixels']) ??
    DEFAULT_MESH_LOD_THRESHOLD
  );
}

/** The root's switch, and the ray budget and jitter every viewport shares. */
export interface OcclusionCullingSettings {
  isEnabled: boolean;
  raysPerThread: number;
  isJittered: boolean;
}

/**
 * scene_tree.cpp:2100, rendering_server.cpp:3807, project_settings.cpp:1795
 * @canonical the project's occlusion culling settings
 */
export function projectOcclusionCulling(settings: ProjectSettings | null): OcclusionCullingSettings {
  return {
    isEnabled: boolSlotValue(settings?.['rendering/occlusion_culling/use_occlusion_culling']) === true,
    raysPerThread:
      parseOptionalInt(settings?.['rendering/occlusion_culling/occlusion_rays_per_thread']) ??
      OCCLUSION_RAYS_PER_THREAD_DEFAULT,
    isJittered: boolSlotValue(settings?.['rendering/occlusion_culling/jitter_projection']) ?? true,
  };
}

/** `rendering/scaling_3d/scale`, which divides the LOD multiplier (renderer_scene_render_rd.cpp:1372). */
export function projectLodScaling3dScale(settings: ProjectSettings | null): number {
  // The Compatibility pick reads the projection alone (rasterizer_scene_gles3.cpp:2345).
  if (projectRenderingMethod(settings) === 'gl_compatibility') return 1;
  return parseOptionalFloat(settings?.['rendering/scaling_3d/scale']) ?? 1;
}

/**
 * `rendering/textures/default_filters/texture_mipmap_bias`, which every viewport takes at
 * construction (`viewport.cpp:5383`). The setter does not clamp to the `-2..2` hint
 * (`viewport.cpp:4904-4911`), so a larger value passes through.
 */
export function projectTextureMipmapBias(settings: ProjectSettings | null): number {
  return (
    parseOptionalFloat(settings?.['rendering/textures/default_filters/texture_mipmap_bias']) ??
    DEFAULT_TEXTURE_MIPMAP_BIAS
  );
}

/**
 * `rendering/anti_aliasing/quality/use_debanding`, which the root viewport takes
 * (`scene/main/scene_tree.cpp:2097-2098`).
 */
export function projectUsesDebanding(settings: ProjectSettings | null): boolean {
  return boolSlotValue(settings?.['rendering/anti_aliasing/quality/use_debanding']) === true;
}

/**
 * `rendering/environment/screen_space_reflection/half_size`, true by default
 * (`servers/rendering/rendering_server.cpp:3812`): whether the reflection traces at half size.
 */
export function projectTracesHalfSizeReflections(settings: ProjectSettings | null): boolean {
  return boolSlotValue(settings?.['rendering/environment/screen_space_reflection/half_size']) ?? true;
}

/** `rendering/reflections/sky_reflections/fast_filter_high_quality` (`rendering_server.cpp:3732`). */
export function projectFastFilterQuality(settings: ProjectSettings | null): FastFilterQuality {
  const isHigh = boolSlotValue(settings?.['rendering/reflections/sky_reflections/fast_filter_high_quality']);
  return isHigh ? 'high' : DEFAULT_FAST_FILTER_QUALITY;
}

/**
 * `display/window/subwindows/embed_subwindows`, which `main/main.cpp` hands the root window: whether
 * it embeds its windows. It does by default (`project_settings.cpp:1756`).
 */
export function projectEmbedsSubwindows(settings: ProjectSettings | null): boolean {
  return boolSlotValue(settings?.['display/window/subwindows/embed_subwindows']) ?? true;
}

/**
 * `rendering/driver/depth_prepass/enable`. Without the prepass Godot runs no screen-space ambient
 * occlusion (`render_forward_clustered.cpp:2081-2086`).
 */
export function projectDrawsDepthPrepass(settings: ProjectSettings | null): boolean {
  return boolSlotValue(settings?.['rendering/driver/depth_prepass/enable']) ?? true;
}

/** `rendering/driver/depth_prepass/disable_for_vendors`, which only gl_compatibility reads. */
export function projectDepthPrepassDisabledVendors(settings: ProjectSettings | null): string {
  return settings?.['rendering/driver/depth_prepass/disable_for_vendors'] ?? DEPTH_PREPASS_DISABLED_VENDORS;
}

/**
 * `rendering/viewport/transparent_background`, which the root viewport takes
 * (`scene/main/scene_tree.cpp:2085-2086`). A transparent root clears to `Color(0, 0, 0, 0)`, not
 * the clear colour (`renderer_viewport.cpp:371`).
 */
export function projectTransparentBackground(settings: ProjectSettings | null): boolean {
  return boolSlotValue(settings?.['rendering/viewport/transparent_background']) === true;
}

/**
 * `rendering/viewport/hdr_2d`, which the root viewport takes (`scene/main/scene_tree.cpp:2088-2089`).
 * Off by default (`rendering_server.cpp:3771`).
 */
export function projectUsesHdr2D(settings: ProjectSettings | null): boolean {
  return boolSlotValue(settings?.['rendering/viewport/hdr_2d']) === true;
}

/**
 * The `internationalization/*` settings `Control::is_layout_rtl()` reads, as the four
 * booleans its branches produce ({@link LayoutDirectionEnv}). Two inputs are plain
 * settings (`core/config/project_settings.cpp:1797-1798`), and the RTL locale table is
 * a fixed seven-code list (`modules/text_server_adv/text_server_adv.cpp:534-541`).
 */
export function projectLayoutDirectionEnv(settings: ProjectSettings | null): LayoutDirectionEnv {
  // `GLOBAL_GET_CACHED(bool, …)` booleanizes whatever the ConfigFile holds, so
  // `1` reads as true exactly like `true` does.
  const forceRtl =
    boolSlotValue(settings?.['internationalization/rendering/force_right_to_left_layout_direction']) === true;
  // The locale comes from `internationalization/locale/test` when set, else the OS
  // (`core/string/translation_server.cpp:592-599`), standardised by `set_locale` (`:482`). The OS locale is in no file, so
  // those arms stay left-to-right.
  const testLocale = standardizeLocale(settings?.['internationalization/locale/test']?.trim() ?? '');
  const applicationLocaleRtl = testLocale !== '' && isLocaleRightToLeft(testLocale);
  // The host's locale, which no scene file states.
  const systemLocaleRtl = false;

  const rootDirection = parseOptionalInt(
    settings?.['internationalization/rendering/root_node_layout_direction']
  );
  const rootRtl =
    rootDirection === 1
      ? false
      : rootDirection === 2
        ? true
        : rootDirection === 3
          ? systemLocaleRtl
          : applicationLocaleRtl;

  return { forceRtl, rootRtl, applicationLocaleRtl, systemLocaleRtl, applicationLocale: testLocale };
}

/** The prefix of an `[autoload]` entry's full setting name. */
const AUTOLOAD_PREFIX = 'autoload/';

/**
 * The name of each `[autoload]` entry. The editor builds one node per entry with a name, and adds each whose script is
 * a tool script to its own tree (`editor/settings/editor_autoload_settings.cpp:859-869`, `:428-455`). Whether a
 * script is a tool script is in the script, so a caller that reads only this file counts every entry.
 */
export function declaredAutoloads(settings: ProjectSettings | null): string[] {
  return Object.keys(settings ?? {})
    .filter((key) => key.startsWith(AUTOLOAD_PREFIX))
    .map((key) => key.slice(AUTOLOAD_PREFIX.length))
    .filter((name) => name !== '');
}

/**
 * Each entry of `editor_plugins/enabled`, the `plugin.cfg` paths the editor enables at start (`init_plugins`,
 * `editor/editor_node.cpp:1166-1173`), as written. The conversion to `Vector<String>` stringifies each element
 * (`core/variant/variant.cpp:2082-2091`), so an element that is no string literal counts too. Empty for no array.
 */
export function enabledEditorPlugins(settings: ProjectSettings | null): string[] {
  const raw = settings?.['editor_plugins/enabled'];
  const body = raw === undefined ? undefined : packedArrayBody(STRING_ARRAY_FORMS, raw)?.body;
  if (body === undefined) return [];
  return dropTrailingComma(splitTopLevel(body)).map((entry) =>
    STRING_LITERAL_RE.test(entry) ? entry.slice(1, -1) : entry
  );
}

/**
 * Whether the project keeps its data in the hidden directory. A value a BOOL slot cannot read
 * keeps the default, true.
 */
function usesHiddenDataDirectory(settings: ProjectSettings | null): boolean {
  return boolSlotValue(settings?.['application/config/use_hidden_project_data_directory']) !== false;
}

/** The `res://` path of the data directory the project names. */
export function projectDataDirectoryPath(settings: ProjectSettings | null): string {
  return dataDirectoryPath(usesHiddenDataDirectory(settings));
}

/** The `res://` path of the project's GDExtension list, in the data directory the project names. */
export function projectExtensionListPath(settings: ProjectSettings | null): string {
  return extensionListPath(usesHiddenDataDirectory(settings));
}

/**
 * Written only by {@link physicsClockOf}: one clock for each pair of values, so a project edit that
 * leaves both settings alone keeps the clock, and every live tree keyed on it.
 */
const physicsClocks = new Map<string, PhysicsClock>([
  [clockKey(DEFAULT_PHYSICS_CLOCK), DEFAULT_PHYSICS_CLOCK],
]);

function clockKey({ ticksPerSecond, jitterFix }: PhysicsClock): string {
  return `${ticksPerSecond}/${jitterFix}`;
}

/** Read once for each settings object. */
const physicsClockOf = perObject((settings: ProjectSettings): PhysicsClock => {
  const rate = parseOptionalInt(settings['physics/common/physics_ticks_per_second']);
  // The setter refuses a rate of 0 or less and keeps the default (`engine.cpp:47-51`).
  const ticksPerSecond = rate !== undefined && rate > 0 ? rate : DEFAULT_PHYSICS_CLOCK.ticksPerSecond;
  // The setter raises a negative fix to 0 (`engine.cpp:75-80`).
  const jitterFix = Math.max(
    parseOptionalFloat(settings['physics/common/physics_jitter_fix']) ?? DEFAULT_PHYSICS_CLOCK.jitterFix,
    0
  );
  const clock = { ticksPerSecond, jitterFix };
  const known = physicsClocks.get(clockKey(clock));
  if (known) return known;
  physicsClocks.set(clockKey(clock), clock);
  return clock;
});

/**
 * `physics/common/physics_ticks_per_second` and `physics_jitter_fix`, which pace the physics ticks
 * and so the transform flushes a scene runs by a frame (`main.cpp:4801-4806`).
 */
function projectPhysicsClock(settings: ProjectSettings | null): PhysicsClock {
  return settings ? physicsClockOf(settings) : DEFAULT_PHYSICS_CLOCK;
}

/** What a scene tree reads of the project it runs in. */
export interface ProjectTreeSettings {
  /** The clock that paces the physics ticks, and so the transform flushes of a frame. */
  physicsClock: PhysicsClock;
  /**
   * Whether the root window embeds its windows. A window below an embedding root embeds only when
   * `force_native` (`window.cpp:1534-1537`), so every answer to "who embeds this window" reads it.
   */
  rootEmbedsSubwindows: boolean;
}

/**
 * Written only by {@link projectTreeSettings}: one object for each clock and each answer of the
 * root window, so a cache keyed on the tree settings holds while both stay as they are.
 */
const treeSettingsOfClock = perObject(
  (physicsClock: PhysicsClock): Record<'embedding' | 'native', ProjectTreeSettings> => ({
    embedding: { physicsClock, rootEmbedsSubwindows: true },
    native: { physicsClock, rootEmbedsSubwindows: false },
  })
);

/** The tree settings of a project, Godot's defaults with no project: one object for equal values. */
export function projectTreeSettings(settings: ProjectSettings | null): ProjectTreeSettings {
  const ofClock = treeSettingsOfClock(projectPhysicsClock(settings));
  return projectEmbedsSubwindows(settings) ? ofClock.embedding : ofClock.native;
}
