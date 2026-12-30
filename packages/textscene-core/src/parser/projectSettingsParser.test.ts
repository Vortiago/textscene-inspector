/**
 * `project.godot` parsing, pinned against `scenes/demos/viewport/gui_in_3d/project.godot`
 * and Godot's declaration of `gui/theme/default_theme_scale`: default 1.0
 * (`ThemeDB::initialize_theme()` in `scene/theme/theme_db.cpp`), clamped to 0.5-8 by
 * `make_default_theme` (`scene/theme/default_theme.cpp:1369`).
 */
import { describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import { PROJECT_FILE_PATH } from '../godot/project/project';
import { warningsOf } from '../r3f/testing/logWarnings';
import { PositionalShadowAtlas } from '../godot/rendering/lights/positionalShadowAtlas';
import { ContentScaleAspect, ContentScaleMode, ContentScaleStretch } from '../godot/scene/window';
import {
  projectSnaps2DTransformsToPixel,
  projectSnaps2DVerticesToPixel,
  projectPrimitiveMeshTexelSize,
  projectTimeRolloverSeconds,
  projectSdfSettings,
  projectShadowAtlasSize,
  projectTighterShadowCasterCulling,
  DEFAULT_THEME_SCALE,
  declaredAutoloads,
  enabledEditorPlugins,
  parseProjectSettings,
  parseSettingsFile,
  settingsOfWrites,
  warnOfRefusedSettings,
  type ProjectSettings,
  projectExtensionListPath,
  projectLayoutDirectionEnv,
  projectThemeScale,
  projectCanvasTextureDefaults,
  projectClearColor,
  projectTransparentBackground,
  projectUsesHdr2D,
  projectDrawsDepthPrepass,
  projectTracesHalfSizeReflections,
  projectGlowUsesBicubicUpscale,
  projectDofBokeh,
  projectUsesPhysicalLightUnits,
  projectUsesLightmapBicubicFilter,
  projectProbeCaptureUpdateSpeed,
  projectMsaaModes,
  projectAnisotropicFilteringLevel,
  projectRenderingMethod,
  projectSampling,
  projectRoughnessLimiter,
  projectSceneShading,
  projectGlobalShaderBufferSize,
  projectDecalFilter,
  projectLightProjectorFilter,
  projectDefaultFontGeneratesMipmaps,
  projectDefaultFontHinting,
  projectTextureMipmapBias,
  projectPositionalShadowAtlas,
  projectShadowSettings,
  projectViewportSize,
  projectWindowSize,
  projectContentScale,
  projectVolumetricFogSettings,
  projectAmbientOcclusionSettings,
  projectIndirectLightingSettings,
  projectSubsurfaceScatteringSettings,
  projectTreeSettings,
  projectFastFilterQuality,
} from './projectSettingsParser';
import { DEFAULT_PHYSICS_CLOCK } from '../godot/scene/physicsTicks';
import { Hinting } from '../godot/text/textServerEnums';
import { VOLUMETRIC_FOG_DEFAULTS } from '../godot/rendering/environment/volumetricFog';
import {
  SSAO_PROJECT_DEFAULTS,
  SSAO_QUALITY,
} from '../godot/rendering/environment/screenSpaceAmbientOcclusion';
import { PROJECT_DEFAULT_VIEWPORT_WIDTH, PROJECT_DEFAULT_VIEWPORT_HEIGHT } from '../godot/project/project.js';

/** The head of the real demo project, verbatim, comments and wrap included. */
const GUI_IN_3D = `; Engine configuration file.
; It's best edited using the editor UI and not directly,
; since the parameters that go here are not all obvious.

config_version=5

[application]

config/name="GUI in 3D"
config/description="A demo showing a GUI instanced within a 3D scene using viewports,
as well as forwarding mouse and keyboard input to the GUI."
run/main_scene="res://gui_in_3d.tscn"

[gui]

theme/default_theme_scale=2.0

[rendering]

renderer/rendering_method="gl_compatibility"
renderer/rendering_method.mobile="gl_compatibility"
anti_aliasing/quality/use_debanding=true
`;

describe('parseProjectSettings', () => {
  it('joins the section heading to the key, as ProjectSettings names it', () => {
    const settings = parseProjectSettings(GUI_IN_3D);
    // Godot stores `gui/theme/default_theme_scale` as `theme/default_theme_scale`
    // under `[gui]`; callers address it by the full name.
    expect(settings?.['gui/theme/default_theme_scale']).toBe('2.0');
    expect(settings?.['application/run/main_scene']).toBe('res://gui_in_3d.tscn');
  });

  it.each([
    ['[my-plugin]', 'my-plugin/x'],
    ['[ spaced name ]', 'spaced name/x'],
    ['[a\\]b] ; note', 'a\\]b/x'],
    ['[]', 'before/x'],
  ])('reads the section %s to its closing bracket, as Godot does', (heading, name) => {
    expect(parseProjectSettings(`[before]\n${heading}\nx=5\n`)).toEqual({ [name]: '5' });
  });

  it('keeps a key above the first heading under its bare name', () => {
    expect(parseProjectSettings(GUI_IN_3D)?.['config_version']).toBe('5');
  });

  it('stores a feature-tagged key, whose name contains a dot', () => {
    const settings = parseProjectSettings(GUI_IN_3D);
    expect(settings?.['rendering/renderer/rendering_method']).toBe('gl_compatibility');
    expect(settings?.['rendering/renderer/rendering_method.mobile']).toBe('gl_compatibility');
  });

  it('drops a setting a later null erases, and keeps the string "null"', () => {
    const settings = parseProjectSettings('[test]\na=1\na=null\nb="null"\n');
    expect(settings).toEqual({ 'test/b': 'null' });
  });

  it('unquotes strings and leaves every other value form verbatim', () => {
    const settings = parseProjectSettings(GUI_IN_3D);
    expect(settings?.['application/config/name']).toBe('GUI in 3D');
    expect(settings?.['rendering/anti_aliasing/quality/use_debanding']).toBe('true');
  });

  it('decodes the escapes Godot writes into a string', () => {
    // `c_escape_multiline` (`ustring.cpp:4493-4499`) escapes `\` and `"`, and
    // `VariantParser` decodes them when ProjectSettings loads the file.
    const settings = parseProjectSettings(
      '[application]\n\nconfig/name="Say \\"hi\\""\nconfig/icon="res://a\\\\b.svg"\n'
    );
    expect(settings?.['application/config/name']).toBe('Say "hi"');
    expect(settings?.['application/config/icon']).toBe('res://a\\b.svg');
  });

  it('reads a StringName as its text', () => {
    const settings = parseProjectSettings('[input]\n\nui_default=&"ui_accept"\n');
    expect(settings?.['input/ui_default']).toBe('ui_accept');
  });

  it('reads a string that wraps over lines whole, whatever each line looks like', () => {
    const settings = parseProjectSettings(
      '[application]\nconfig/description="A demo.\n\n[Press F1 for help]\nEnjoy."\nrun/main_scene="res://main.tscn"\n'
    );
    expect(settings).toEqual({
      'application/config/description': 'A demo.\n\n[Press F1 for help]\nEnjoy.',
      'application/run/main_scene': 'res://main.tscn',
    });
  });

  // Godot 4.6.3 printed each value through `get_setting_with_override`.
  it.each([
    ['an escaped quote', 'a="say \\"\n[x]\nb=1\n\\" end"', 'say "\n[x]\nb=1\n" end'],
    ['a StringName', 'a=&"one\n[x]\ntwo"', 'one\n[x]\ntwo'],
    ['a constructor', 'a=NodePath("x\n[y]\n")', 'NodePath("x\n[y]\n")'],
    ['a comment sign', 'a="x ; y\n; [z]\nb=5"', 'x ; y\n; [z]\nb=5'],
    ['an open bracket', 'a="x { [ ("', 'x { [ ('],
    ['an array', 'a=["]\n[q]\n"]', '["]\n[q]\n"]'],
    ['an indented line', 'a=["x\n  y ; z", ; note ]\n 2]', '["x\n  y ; z", \n 2]'],
  ])('reads a string to its end: %s', (_case, assignment, a) => {
    expect(parseProjectSettings(`[t]\n${assignment}\nc=2\n`)).toEqual({ 't/a': a, 't/c': '2' });
  });

  it.each([
    ['two settings and a heading on one line', '[t] a=1 b=2 [u] c=3', { 't/a': '1', 't/b': '2', 'u/c': '3' }],
    ['a key, its = and its value on lines of their own', '[t]\na\n=\n5', { 't/a': '5' }],
    ['a heading over two lines', '[a\nb]\nc=2', { 'a\nb/c': '2' }],
    ['a value with no key', '[t]\na=1\n=5\nb=2', { 't/a': '1', 't/b': '2' }],
    ['a heading after a word with no =', '[t]\njunk\n[u]\nb=2', { 't/junk[u]b': '2' }],
  ])('reads %s as Godot does', (_case, content, settings) => {
    expect(parseProjectSettings(content)).toEqual(settings);
  });

  it.each([
    ['a value Godot refuses', 'b=foo', "line 3: Unexpected identifier 'foo'"],
    ['a string that never closes', 'b="foo\\"', "line 5: Expected value, got 'ERROR'"],
    ['a quoted key that never closes', '"b=1', 'line 5: Unterminated string'],
    ['a heading that never closes', '[u', 'line 3: Unexpected EOF while parsing simple tag'],
  ])('keeps the settings before %s, none after it, and warns', (_case, refused, warning) => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    expect(parseProjectSettings(`[t]\na=1\n${refused}\nc=2\n`)).toEqual({ 't/a': '1' });
    expect(warn.mock.calls).toEqual([
      [`[ProjectSettings] Godot stops reading res://project.godot at ${warning}`],
    ]);
    warn.mockRestore();
  });

  it('reads a value whose brackets stay open at the end of a line on to the line that closes them', () => {
    const settings = parseProjectSettings(
      '[shader_globals]\n\ntint={\n"type": "color",\n"value": Color(1, 0, 0, 1)\n}\nafter=2\n'
    );
    expect(settings).toEqual({
      'shader_globals/tint': '{\n"type": "color",\n"value": Color(1, 0, 0, 1)\n}',
      'shader_globals/after': '2',
    });
  });

  it('reads a string that wraps inside open brackets as a string, so the brackets close after it', () => {
    const settings = parseProjectSettings('[application]\n\nconfig/tags=["a\nb]"]\nconfig/name="after"\n');
    expect(settings).toEqual({
      'application/config/tags': '["a\nb]"]',
      'application/config/name': 'after',
    });
  });

  it('opens no bracket inside a string, so the next line stays a setting of its own', () => {
    const settings = parseProjectSettings(
      '[application]\n\nconfig/name="a { b"\nconfig/tags=PackedStringArray()\n'
    );
    expect(settings).toEqual({
      'application/config/name': 'a { b',
      'application/config/tags': 'PackedStringArray()',
    });
  });

  it('reads a quoted key, which Godot writes for a name with a character outside printable ASCII', () => {
    const settings = parseProjectSettings(
      '[autoload]\n\n"Données"="*res://donnees.gd"\n"a\\"b"="*res://ab.gd"\n'
    );
    expect(settings).toEqual({ 'autoload/Données': '*res://donnees.gd', 'autoload/a"b': '*res://ab.gd' });
  });

  it('reads a key with blanks before its =, and a heading with a comment after it', () => {
    const settings = parseProjectSettings('[autoload] ; the game singletons\n\nGame = "*res://game.gd"\n');
    expect(settings).toEqual({ 'autoload/Game': '*res://game.gd' });
  });

  it('ignores comments and blank lines', () => {
    const settings = parseProjectSettings('; a comment\n\n[gui]\n\n; another\nfoo=1\n');
    expect(settings).toEqual({ 'gui/foo': '1' });
  });

  it('reads a value without the comment after it', () => {
    const settings = parseProjectSettings('[a]\nb=500 ; the booth\nc="x;y";z\nd=[ ; ]\n1]\ne=2');
    expect(settings).toEqual({ 'a/b': '500', 'a/c': 'x;y', 'a/d': '[ \n1]', 'a/e': '2' });
  });

  it('returns null for text that carries no setting at all', () => {
    expect(parseProjectSettings('')).toBeNull();
    expect(parseProjectSettings('not an ini file at all')).toBeNull();
    // Headings alone are not settings.
    expect(parseProjectSettings('[gui]\n[rendering]\n')).toBeNull();
  });
});

describe('parseSettingsFile', () => {
  it('keeps each write in file order, an erasure and a second write of a name included', () => {
    expect(parseSettingsFile('v=5\n[t]\na=1\na=null\na="x"\n')).toEqual({
      writes: [
        ['v', '5', '5'],
        ['t/a', '1', '1'],
        ['t/a', null, 'null'],
        ['t/a', 'x', '"x"'],
      ],
    });
  });

  it('gives the writes before the text Godot refuses, and where that is', () => {
    expect(parseSettingsFile('[t]\na=1\nb=]\nc=2\n')).toEqual({
      writes: [['t/a', '1', '1']],
      refusal: expect.stringMatching(/^line 3: /),
    });
  });

  it('writes nothing for an empty file', () => {
    expect(parseSettingsFile('')).toEqual({ writes: [] });
  });
});

describe('settingsOfWrites', () => {
  it('is null for no writes, as for a project with no settings', () => {
    expect(settingsOfWrites([])).toBeNull();
  });

  it('holds the last value of a name written twice', () => {
    expect(
      settingsOfWrites([
        ['t/a', '1'],
        ['t/b', '2'],
        ['t/a', '3'],
      ])
    ).toEqual({ 't/a': '3', 't/b': '2' });
  });

  it('is empty, not null, where the last write erases the one setting', () => {
    expect(
      settingsOfWrites([
        ['t/a', '1'],
        ['t/a', null],
      ])
    ).toEqual({});
  });
});

describe('warnOfRefusedSettings', () => {
  it('names the file and where Godot stops', () => {
    expect(warningsOf(() => warnOfRefusedSettings('res://override.cfg', 'line 2: x'))).toEqual([
      '[ProjectSettings] Godot stops reading res://override.cfg at line 2: x',
    ]);
  });

  it('warns of a file whose version is refused, and not a line of it (error case)', () => {
    expect(warningsOf(() => warnOfRefusedSettings(PROJECT_FILE_PATH, 'config_version 6'))).toEqual([
      '[ProjectSettings] Godot stops reading res://project.godot at config_version 6',
    ]);
  });

  it('prints nothing while a caller drops the warnings of a parse (edge case)', () => {
    const warn = () => warnOfRefusedSettings('res://override.cfg', 'line 2: x');
    expect(warningsOf(() => logger.withoutWarnings(warn))).toEqual([]);
  });
});

describe('projectThemeScale', () => {
  it('reads gui/theme/default_theme_scale from the demo project', () => {
    expect(projectThemeScale(parseProjectSettings(GUI_IN_3D))).toBe(2);
  });

  it('defaults to 1.0 without a project, and without the key', () => {
    expect(DEFAULT_THEME_SCALE).toBe(1);
    expect(projectThemeScale(null)).toBe(1);
    expect(projectThemeScale({})).toBe(1);
    expect(projectThemeScale({ 'application/config/name': 'X' })).toBe(1);
  });

  it('clamps to Godot’s CLAMP(p_scale, 0.5, 8.0)', () => {
    expect(projectThemeScale({ 'gui/theme/default_theme_scale': '0.1' })).toBe(0.5);
    expect(projectThemeScale({ 'gui/theme/default_theme_scale': '99' })).toBe(8);
    expect(projectThemeScale({ 'gui/theme/default_theme_scale': '-3' })).toBe(0.5);
  });

  it('falls back to 1.0 on a value that is not a finite number', () => {
    expect(projectThemeScale({ 'gui/theme/default_theme_scale': 'big' })).toBe(1);
    expect(projectThemeScale({ 'gui/theme/default_theme_scale': '' })).toBe(1);
    expect(projectThemeScale({ 'gui/theme/default_theme_scale': 'NaN' })).toBe(1);
  });
});

describe('projectClearColor', () => {
  it('reads the default_clear_color override', () => {
    const settings = { 'rendering/environment/defaults/default_clear_color': 'Color(0.1, 0.2, 0.3, 1)' };
    expect(projectClearColor(settings)).toEqual({ r: 0.1, g: 0.2, b: 0.3, a: 1 });
  });

  it("falls back to Godot's 0.3 grey for a malformed value", () => {
    const settings = { 'rendering/environment/defaults/default_clear_color': 'grey' };
    expect(projectClearColor(settings)).toEqual({ r: 0.3, g: 0.3, b: 0.3, a: 1 });
  });

  it("gives Godot's 0.3 grey with no project", () => {
    expect(projectClearColor(null)).toEqual({ r: 0.3, g: 0.3, b: 0.3, a: 1 });
  });
});

describe('projectVolumetricFogSettings', () => {
  it("gives Godot's defaults with no project", () => {
    expect(projectVolumetricFogSettings(null)).toEqual(VOLUMETRIC_FOG_DEFAULTS);
  });

  it('reads the volume size, depth, filter and legacy blending', () => {
    const settings = {
      'rendering/environment/volumetric_fog/volume_size': '128',
      'rendering/environment/volumetric_fog/volume_depth': '32',
      'rendering/environment/volumetric_fog/use_filter': '0',
      'rendering/environment/fog/use_legacy_blending': 'true',
    };
    expect(projectVolumetricFogSettings(settings)).toEqual({
      volumeSize: 128,
      volumeDepth: 32,
      useFilter: false,
      useLegacyBlending: true,
    });
  });

  it('keeps the default for a volume side that is not a positive integer', () => {
    const settings = {
      'rendering/environment/volumetric_fog/volume_size': '0',
      'rendering/environment/volumetric_fog/volume_depth': 'deep',
    };
    expect(projectVolumetricFogSettings(settings)).toEqual(VOLUMETRIC_FOG_DEFAULTS);
  });
});

describe('projectIndirectLightingSettings', () => {
  it("gives Godot's defaults with no project (rendering_server.cpp:3763-3768)", () => {
    expect(projectIndirectLightingSettings(null)).toEqual({
      quality: SSAO_QUALITY.MEDIUM,
      isHalfSize: true,
      adaptiveTarget: 0.5,
      blurPasses: 4,
      fadeoutFrom: 50,
      fadeoutTo: 300,
    });
  });

  it('reads every SSIL setting', () => {
    const settings = {
      'rendering/environment/ssil/quality': '4',
      'rendering/environment/ssil/half_size': 'false',
      'rendering/environment/ssil/adaptive_target': '0.25',
      'rendering/environment/ssil/blur_passes': '1',
      'rendering/environment/ssil/fadeout_from': '5.0',
      'rendering/environment/ssil/fadeout_to': '70.0',
    };
    expect(projectIndirectLightingSettings(settings)).toEqual({
      quality: SSAO_QUALITY.ULTRA,
      isHalfSize: false,
      adaptiveTarget: 0.25,
      blurPasses: 1,
      fadeoutFrom: 5,
      fadeoutTo: 70,
    });
  });
});

describe('projectAmbientOcclusionSettings', () => {
  it("gives Godot's defaults with no project (rendering_server.cpp:3756-3764)", () => {
    expect(projectAmbientOcclusionSettings(null)).toEqual({
      quality: SSAO_QUALITY.MEDIUM,
      isHalfSize: true,
      adaptiveTarget: 0.5,
      blurPasses: 2,
      fadeoutFrom: 50,
      fadeoutTo: 300,
      ssilQuality: SSAO_QUALITY.MEDIUM,
      isSsilHalfSize: true,
    });
    expect(projectAmbientOcclusionSettings({})).toEqual(SSAO_PROJECT_DEFAULTS);
  });

  it('reads every SSAO setting, and the SSIL settings that shape its depth buffer', () => {
    const settings = {
      'rendering/environment/ssao/quality': '4',
      'rendering/environment/ssao/half_size': 'false',
      'rendering/environment/ssao/adaptive_target': '0.8',
      'rendering/environment/ssao/blur_passes': '5',
      'rendering/environment/ssao/fadeout_from': '10.0',
      'rendering/environment/ssao/fadeout_to': '80.0',
      'rendering/environment/ssil/quality': '0',
      'rendering/environment/ssil/half_size': 'false',
    };
    expect(projectAmbientOcclusionSettings(settings)).toEqual({
      quality: SSAO_QUALITY.ULTRA,
      isHalfSize: false,
      adaptiveTarget: 0.8,
      blurPasses: 5,
      fadeoutFrom: 10,
      fadeoutTo: 80,
      ssilQuality: SSAO_QUALITY.VERY_LOW,
      isSsilHalfSize: false,
    });
  });

  it('keeps the default for a malformed value or a quality outside the enum (error path)', () => {
    const settings = {
      'rendering/environment/ssao/quality': '9',
      'rendering/environment/ssao/half_size': 'maybe',
      'rendering/environment/ssao/adaptive_target': 'x',
      'rendering/environment/ssao/blur_passes': 'two',
      'rendering/environment/ssil/quality': '-1',
    };
    expect(projectAmbientOcclusionSettings(settings)).toEqual(SSAO_PROJECT_DEFAULTS);
  });
});

describe('projectTransparentBackground', () => {
  it('reads a transparent root', () => {
    expect(projectTransparentBackground({ 'rendering/viewport/transparent_background': 'true' })).toBe(true);
  });

  it('reads 1 as true, as the bool slot booleanizes it', () => {
    expect(projectTransparentBackground({ 'rendering/viewport/transparent_background': '1' })).toBe(true);
  });

  it('is opaque with no project or a malformed value', () => {
    expect(projectTransparentBackground(null)).toBe(false);
    expect(projectTransparentBackground({ 'rendering/viewport/transparent_background': 'yes' })).toBe(false);
  });
});

describe('projectUsesHdr2D', () => {
  const KEY = 'rendering/viewport/hdr_2d';

  it('reads an HDR root', () => {
    expect(projectUsesHdr2D({ [KEY]: 'true' })).toBe(true);
  });

  it('reads 1 as true, as the bool slot booleanizes it', () => {
    expect(projectUsesHdr2D({ [KEY]: '1' })).toBe(true);
  });

  it('is off by default, with no project and for a malformed value', () => {
    expect(projectUsesHdr2D({})).toBe(false);
    expect(projectUsesHdr2D(null)).toBe(false);
    expect(projectUsesHdr2D({ [KEY]: 'yes' })).toBe(false);
  });
});

describe('projectTracesHalfSizeReflections', () => {
  const KEY = 'rendering/environment/screen_space_reflection/half_size';

  it('traces at half size by default, as rendering_server.cpp:3812 registers it', () => {
    expect(projectTracesHalfSizeReflections(null)).toBe(true);
    expect(projectTracesHalfSizeReflections({})).toBe(true);
  });

  it('traces at full size when the project turns half_size off', () => {
    expect(projectTracesHalfSizeReflections({ [KEY]: 'false' })).toBe(false);
  });

  it('keeps the default for a malformed value (error path)', () => {
    expect(projectTracesHalfSizeReflections({ [KEY]: 'nope' })).toBe(true);
  });
});

describe('projectFastFilterQuality', () => {
  const KEY = 'rendering/reflections/sky_reflections/fast_filter_high_quality';

  it('filters with the low-quality taps by default, as rendering_server.cpp:3732 registers it', () => {
    expect(projectFastFilterQuality(null)).toBe('low');
    expect(projectFastFilterQuality({})).toBe('low');
  });

  it('filters with the high-quality taps when the project turns the setting on', () => {
    expect(projectFastFilterQuality({ [KEY]: 'true' })).toBe('high');
  });

  it('keeps the default for a malformed value (error path)', () => {
    expect(projectFastFilterQuality({ [KEY]: 'nope' })).toBe('low');
  });
});

describe('projectTreeSettings: whether the root window embeds its windows', () => {
  const KEY = 'display/window/subwindows/embed_subwindows';

  it('embeds by default (`project_settings.cpp:1756`)', () => {
    expect(projectTreeSettings(null).rootEmbedsSubwindows).toBe(true);
    expect(projectTreeSettings({}).rootEmbedsSubwindows).toBe(true);
  });

  it('leaves the windows native when the project turns it off', () => {
    expect(projectTreeSettings({ [KEY]: 'false' }).rootEmbedsSubwindows).toBe(false);
  });

  it('hands back one object for equal values, so an edit to another setting keeps every tree keyed on it', () => {
    expect(projectTreeSettings({ [KEY]: 'false' })).toBe(
      projectTreeSettings({ [KEY]: 'false', 'other/key': '1' })
    );
    expect(projectTreeSettings({ [KEY]: 'false' })).not.toBe(projectTreeSettings(null));
  });
});

describe('projectDrawsDepthPrepass', () => {
  const KEY = 'rendering/driver/depth_prepass/enable';

  it('draws the depth prepass by default, as rendering_server.cpp:3746 registers it', () => {
    expect(projectDrawsDepthPrepass(null)).toBe(true);
    expect(projectDrawsDepthPrepass({})).toBe(true);
  });

  it('draws none when the project turns the prepass off', () => {
    expect(projectDrawsDepthPrepass({ [KEY]: 'false' })).toBe(false);
  });

  it('keeps the default for a malformed value (error path)', () => {
    expect(projectDrawsDepthPrepass({ [KEY]: 'nope' })).toBe(true);
  });
});

describe('projectProbeCaptureUpdateSpeed', () => {
  const KEY = 'rendering/lightmapping/probe_capture/update_speed';

  it('reads the speed a project sets', () => {
    expect(projectProbeCaptureUpdateSpeed({ [KEY]: '2.5' })).toBe(2.5);
  });

  it("takes Godot's default with no project (rendering_server.cpp:3820)", () => {
    expect(projectProbeCaptureUpdateSpeed(null)).toBe(15);
  });
});

describe('projectUsesLightmapBicubicFilter', () => {
  const KEY = 'rendering/lightmapping/lightmap_gi/use_bicubic_filter';

  it('reads a project that turns the filter off', () => {
    expect(projectUsesLightmapBicubicFilter({ [KEY]: 'false' })).toBe(false);
  });

  it("filters with no project, Godot's default (rendering_server.cpp:3822)", () => {
    expect(projectUsesLightmapBicubicFilter(null)).toBe(true);
  });

  it('keeps the default for a malformed value (edge case)', () => {
    expect(projectUsesLightmapBicubicFilter({ [KEY]: 'sometimes' })).toBe(true);
  });
});

describe('projectPrimitiveMeshTexelSize', () => {
  const KEY = 'rendering/lightmapping/primitive_meshes/texel_size';

  it('reads the texel size the project sets', () => {
    expect(projectPrimitiveMeshTexelSize({ [KEY]: '0.5' })).toBe(0.5);
  });

  it('is 0.2 with no project or a malformed value', () => {
    expect(projectPrimitiveMeshTexelSize(null)).toBe(0.2);
    expect(projectPrimitiveMeshTexelSize({ [KEY]: 'big' })).toBe(0.2);
  });

  it('takes a size at or below zero as 0.2, as every PrimitiveMesh does (edge case)', () => {
    expect(projectPrimitiveMeshTexelSize({ [KEY]: '0' })).toBe(0.2);
    expect(projectPrimitiveMeshTexelSize({ [KEY]: '-1' })).toBe(0.2);
  });
});

describe('projectTighterShadowCasterCulling', () => {
  const key = 'rendering/lights_and_shadows/tighter_shadow_caster_culling';
  it('uses the project flag and keeps the engine default without one', () => {
    expect(projectTighterShadowCasterCulling(null)).toBe(true);
    expect(projectTighterShadowCasterCulling({})).toBe(true);
    expect(projectTighterShadowCasterCulling({ [key]: 'true' })).toBe(true);
    expect(projectTighterShadowCasterCulling({ [key]: 'false' })).toBe(false);
  });
});

describe('projectShadowAtlasSize', () => {
  const KEY = 'rendering/2d/shadow_atlas/size';

  it('reads the size the project sets', () => {
    expect(projectShadowAtlasSize({ [KEY]: '512' })).toBe(512);
  });

  it('is 2048 with no project, no setting or a malformed value', () => {
    expect(projectShadowAtlasSize(null)).toBe(2048);
    expect(projectShadowAtlasSize({})).toBe(2048);
    expect(projectShadowAtlasSize({ [KEY]: 'big' })).toBe(2048);
  });

  it('is 2048 for a size at or below zero (edge case)', () => {
    expect(projectShadowAtlasSize({ [KEY]: '0' })).toBe(2048);
    expect(projectShadowAtlasSize({ [KEY]: '-512' })).toBe(2048);
  });
});

describe('projectMsaaModes', () => {
  it("reads the root viewport's 2D and 3D modes", () => {
    // `demos/2d/particles` sets msaa_2d=2, and most 3D demos set msaa_3d=2: 4X.
    expect(
      projectMsaaModes({
        'rendering/anti_aliasing/quality/msaa_2d': '1',
        'rendering/anti_aliasing/quality/msaa_3d': '2',
      })
    ).toEqual({ msaa2D: 1, msaa3D: 2 });
  });

  it('keeps Disabled with no project', () => {
    expect(projectMsaaModes(null)).toEqual({ msaa2D: 0, msaa3D: 0 });
  });

  it('keeps Disabled for a value that is no integer (error path)', () => {
    expect(projectMsaaModes({ 'rendering/anti_aliasing/quality/msaa_3d': 'high' })).toEqual({
      msaa2D: 0,
      msaa3D: 0,
    });
  });

  it('reads an override for a desktop feature, and none for the web', () => {
    expect(
      projectMsaaModes({
        'rendering/anti_aliasing/quality/msaa_2d.web': '2',
        'rendering/anti_aliasing/quality/msaa_3d.pc': '2',
      })
    ).toEqual({ msaa2D: 0, msaa3D: 2 });
  });
});

/**
 * `display/window/size/viewport_*`: the rect a 2D scene is composed against and a root
 * Control anchors to. `demos/2d/platformer` sets 800x480 and `demos/2d/pong` 640x400.
 */
describe('projectViewportSize', () => {
  it('reads both axes', () => {
    expect(
      projectViewportSize({
        'display/window/size/viewport_width': '800',
        'display/window/size/viewport_height': '480',
      })
    ).toEqual({ width: 800, height: 480 });
  });

  it('defaults to Godot’s 1152x648 without a project, and without the keys', () => {
    expect([PROJECT_DEFAULT_VIEWPORT_WIDTH, PROJECT_DEFAULT_VIEWPORT_HEIGHT]).toEqual([1152, 648]);
    expect(projectViewportSize(null)).toEqual({ width: 1152, height: 648 });
    expect(projectViewportSize({})).toEqual({ width: 1152, height: 648 });
  });

  /** Godot falls back per SETTING, so one axis set must not drag the other. */
  it('falls back per axis', () => {
    expect(projectViewportSize({ 'display/window/size/viewport_width': '640' })).toEqual({
      width: 640,
      height: 648,
    });
    expect(projectViewportSize({ 'display/window/size/viewport_height': '400' })).toEqual({
      width: 1152,
      height: 400,
    });
  });

  /**
   * A zero-width viewport cannot be laid out, and it divides by zero in the stage's fit.
   */
  it('rejects a non-positive or non-finite value', () => {
    const width = (raw: string) => projectViewportSize({ 'display/window/size/viewport_width': raw }).width;
    expect(width('0')).toBe(1152);
    expect(width('-800')).toBe(1152);
    expect(width('wide')).toBe(1152);
    expect(width('')).toBe(1152);
    expect(width('NaN')).toBe(1152);
  });

  it('truncates a fractional override, as the INT setting stores it', () => {
    expect(projectViewportSize({ 'display/window/size/viewport_width': '800.6' }).width).toBe(800);
  });

  // Godot 4.6.3 printed each as the `content_scale_size` of the root window.
  it.each([
    ['the low 32 bits of a larger integer', '4294967616', 320],
    ['a BOOL', 'true', 1],
    ['the digits of a hexadecimal string', '"0x140"', 140],
    ['the digits of a string with a unit', '"320 px"', 320],
  ])('reads %s, as an INT slot converts it', (_case, written, width) => {
    const settings = parseProjectSettings(`[display]\nwindow/size/viewport_width=${written}\n`);
    expect(projectViewportSize(settings).width).toBe(width);
  });

  it.each(['0x140', '1e10', 'inf'])('takes the default for %s, which gives no size above 0', (written) => {
    const settings = parseProjectSettings(`[display]\nwindow/size/viewport_width=${written}\n`);
    expect(projectViewportSize(settings).width).toBe(1152);
  });

  it('reads the keys as `parseProjectSettings` names them, section prefix and all', () => {
    const settings = parseProjectSettings(
      '[display]\n\nwindow/size/viewport_width=640\nwindow/size/viewport_height=400\n'
    );
    expect(projectViewportSize(settings)).toEqual({ width: 640, height: 400 });
  });
});

describe('projectLayoutDirectionEnv', () => {
  it("answers Godot's own defaults without a project file", () => {
    // Both default off and 0 (`core/config/project_settings.cpp:1797-1798`). Arm 0 is
    // "Based on Application Locale", and with no `internationalization/locale/test`
    // that is the OS locale, which this previewer cannot read.
    expect(projectLayoutDirectionEnv(null)).toEqual({
      forceRtl: false,
      rootRtl: false,
      applicationLocaleRtl: false,
      systemLocaleRtl: false,
      applicationLocale: '',
    });
  });

  it('reads the force flag, which the two locale arms honour', () => {
    expect(
      projectLayoutDirectionEnv({
        'internationalization/rendering/force_right_to_left_layout_direction': 'true',
      }).forceRtl
    ).toBe(true);
  });

  it('resolves the root direction from `root_node_layout_direction`', () => {
    // `control.cpp:3600-3608`: 1 => LTR, 2 => RTL, 3 => system locale,
    // anything else => the application locale.
    const root = (value: string) =>
      projectLayoutDirectionEnv({
        'internationalization/rendering/root_node_layout_direction': value,
      }).rootRtl;
    expect(root('1')).toBe(false);
    expect(root('2')).toBe(true);
    expect(root('3')).toBe(false);
    expect(root('0')).toBe(false);
  });

  it('reads the application locale from `internationalization/locale/test`', () => {
    // `Object::_get_locale()` (`core/object/object.cpp:1793-1804`) ends at
    // `TranslationServer::get_locale()`, which `setup()` seeds from the test
    // locale when one is set (`core/string/translation_server.cpp:592-599`).
    const settings = { 'internationalization/locale/test': 'he_IL' };
    expect(projectLayoutDirectionEnv(settings).applicationLocaleRtl).toBe(true);
    // The root's own arm 0 goes through the same locale.
    expect(
      projectLayoutDirectionEnv({
        ...settings,
        'internationalization/rendering/root_node_layout_direction': '0',
      }).rootRtl
    ).toBe(true);
    // Arm 3 is the SYSTEM locale, which the test locale never stands in for.
    expect(
      projectLayoutDirectionEnv({
        ...settings,
        'internationalization/rendering/root_node_layout_direction': '3',
      }).rootRtl
    ).toBe(false);
  });

  it('keeps the trimmed test locale, which Label shapes its casing and neutral text with', () => {
    expect(
      projectLayoutDirectionEnv({ 'internationalization/locale/test': ' tr_TR ' }).applicationLocale
    ).toBe('tr_TR');
  });

  it('standardises the test locale as `set_locale` does, so a hyphenated locale matches a numeral system', () => {
    // `String new_locale = standardize_locale(p_locale);` (`translation_server.cpp:482`).
    expect(projectLayoutDirectionEnv({ 'internationalization/locale/test': 'ar-EG' }).applicationLocale).toBe(
      'ar_EG'
    );
  });

  it('leaves the system-locale answer false — the host locale is not in the scene', () => {
    expect(projectLayoutDirectionEnv({ 'internationalization/locale/test': 'ar' }).systemLocaleRtl).toBe(
      false
    );
  });

  it('ignores a blank test locale, which `setup()` strips before testing it', () => {
    // `test = test.strip_edges(); if (!test.is_empty())`
    // (`translation_server.cpp:593-595`).
    expect(
      projectLayoutDirectionEnv({ 'internationalization/locale/test': '   ' }).applicationLocaleRtl
    ).toBe(false);
  });
});

describe('projectLayoutDirectionEnv — the settings are engine slots, not text', () => {
  it('booleanizes the force flag, so an int spelling reads like `true`', () => {
    // `GLOBAL_GET_CACHED(bool, …)` converts whatever the ConfigFile parsed
    // (`variant.cpp:550-558`), so `1` is true and `0` is false.
    const force = (value: string) =>
      projectLayoutDirectionEnv({
        'internationalization/rendering/force_right_to_left_layout_direction': value,
      }).forceRtl;
    expect(force('1')).toBe(true);
    expect(force('0')).toBe(false);
    expect(force('false')).toBe(false);
  });

  it('truncates the root direction the way the INT slot does', () => {
    // `_to_int` (`core/variant/variant.h:360-377`) runs before the comparison.
    expect(
      projectLayoutDirectionEnv({
        'internationalization/rendering/root_node_layout_direction': '2.9',
      }).rootRtl
    ).toBe(true);
    // An unreadable value stores 0, which is the application-locale arm.
    expect(
      projectLayoutDirectionEnv({
        'internationalization/rendering/root_node_layout_direction': 'nonsense',
      }).rootRtl
    ).toBe(false);
  });
});

describe('declaredAutoloads', () => {
  it('names each entry of the [autoload] section, a singleton or not', () => {
    const settings = parseProjectSettings(
      '[autoload]\n\nGlobals="*res://globals.gd"\nImporter="res://importer.tscn"\n'
    );
    expect(declaredAutoloads(settings)).toEqual(['Globals', 'Importer']);
  });

  it('names each override of an entry as an entry of its own, as Godot adds one node for each', () => {
    const settings = parseProjectSettings(
      '[autoload]\nGame="*res://a.gd"\nGame.pc="*res://b.gd"\nOnly.pc="*res://c.gd"\nWebby.web="*res://d.gd"\n'
    );
    expect(declaredAutoloads(settings)).toEqual(['Game', 'Game.pc', 'Only.pc', 'Webby.web']);
  });

  it('is empty for a project without an [autoload] section, and for none at all', () => {
    expect(declaredAutoloads(parseProjectSettings('[application]\nconfig/name="A"\n'))).toEqual([]);
    expect(declaredAutoloads(null)).toEqual([]);
  });

  it('names an entry whose name Godot writes as a quoted key', () => {
    expect(declaredAutoloads(parseProjectSettings('[autoload]\n\n"Größe"="*res://groesse.gd"\n'))).toEqual([
      'Größe',
    ]);
  });

  it('ignores a key that only starts like the section, such as one in [autoload_prepend]', () => {
    expect(declaredAutoloads(parseProjectSettings('[autoload_prepend]\nFirst="*res://first.gd"\n'))).toEqual(
      []
    );
  });
});

describe('enabledEditorPlugins', () => {
  it('lists each plugin the [editor_plugins] section enables', () => {
    const settings = parseProjectSettings(
      '[editor_plugins]\n\nenabled=PackedStringArray("res://addons/a/plugin.cfg", "res://addons/b/plugin.cfg")\n'
    );
    expect(enabledEditorPlugins(settings)).toEqual([
      'res://addons/a/plugin.cfg',
      'res://addons/b/plugin.cfg',
    ]);
  });

  it('reads a bare array, which the setting converts to its PackedStringArray', () => {
    const settings = parseProjectSettings('[editor_plugins]\nenabled=["res://addons/a/plugin.cfg"]\n');
    expect(enabledEditorPlugins(settings)).toEqual(['res://addons/a/plugin.cfg']);
  });

  it('is empty for an empty list', () => {
    expect(
      enabledEditorPlugins(parseProjectSettings('[editor_plugins]\nenabled=PackedStringArray()\n'))
    ).toEqual([]);
  });

  it('is empty for a project that enables none, and for no project file', () => {
    expect(enabledEditorPlugins(parseProjectSettings('config_version=5\n'))).toEqual([]);
    expect(enabledEditorPlugins(null)).toEqual([]);
  });

  it('is empty for a value that is not an array, which converts to no entry', () => {
    expect(enabledEditorPlugins(parseProjectSettings('[editor_plugins]\nenabled=42\n'))).toEqual([]);
  });

  it('keeps an element that is no string literal, since the conversion stringifies each element', () => {
    const settings = parseProjectSettings('[editor_plugins]\nenabled=[&"res://addons/a/plugin.cfg", 0]\n');
    expect(enabledEditorPlugins(settings)).toEqual(['&"res://addons/a/plugin.cfg"', '0']);
  });
});

describe('projectExtensionListPath', () => {
  it('is under res://.godot by default', () => {
    expect(projectExtensionListPath(null)).toBe('res://.godot/extension_list.cfg');
    expect(projectExtensionListPath(parseProjectSettings('config_version=5\n'))).toBe(
      'res://.godot/extension_list.cfg'
    );
  });

  it('is under res://godot when the project turns the hidden data directory off', () => {
    const settings = parseProjectSettings('[application]\nconfig/use_hidden_project_data_directory=false\n');
    expect(projectExtensionListPath(settings)).toBe('res://godot/extension_list.cfg');
  });
});

describe('projectTextureMipmapBias', () => {
  const KEY = 'rendering/textures/default_filters/texture_mipmap_bias';

  it('reads the bias from a project.godot line', () => {
    const settings = parseProjectSettings(
      `[rendering]\n\ntextures/default_filters/texture_mipmap_bias=-0.5\n`
    );

    expect(projectTextureMipmapBias(settings)).toBe(-0.5);
  });

  it("is 0 with no project or no key, Godot's default (rendering_server.cpp:3803)", () => {
    expect(projectTextureMipmapBias(null)).toBe(0);
    expect(projectTextureMipmapBias({ 'rendering/other': '1' })).toBe(0);
  });

  it('passes a value past the -2..2 hint through, as the setter does not clamp (viewport.cpp:4904-4911)', () => {
    expect(projectTextureMipmapBias({ [KEY]: '3' })).toBe(3);
    expect(projectTextureMipmapBias({ [KEY]: '-4.25' })).toBe(-4.25);
  });

  it('keeps the default for a malformed value (edge case)', () => {
    expect(projectTextureMipmapBias({ [KEY]: 'sharp' })).toBe(0);
  });
});

describe('projectDofBokeh', () => {
  const SHAPE = 'rendering/camera/depth_of_field/depth_of_field_bokeh_shape';
  const QUALITY = 'rendering/camera/depth_of_field/depth_of_field_bokeh_quality';
  const JITTER = 'rendering/camera/depth_of_field/depth_of_field_use_jitter';

  it("reads a hexagon at low quality without jitter with no project, Godot's defaults", () => {
    expect(projectDofBokeh(null)).toEqual({ shape: 1, quality: 1, usesJitter: false });
  });

  it('reads each authored setting', () => {
    expect(projectDofBokeh({ [SHAPE]: '2', [QUALITY]: '3', [JITTER]: 'true' })).toEqual({
      shape: 2,
      quality: 3,
      usesJitter: true,
    });
  });

  it('keeps the default for a shape outside the enum (error case)', () => {
    expect(projectDofBokeh({ [SHAPE]: '7' }).shape).toBe(1);
  });
});

describe('projectGlowUsesBicubicUpscale', () => {
  const KEY = 'rendering/environment/glow/upscale_mode';

  it('reads Linear (0) as a bilinear read and Bicubic (1) as a bicubic one', () => {
    expect(projectGlowUsesBicubicUpscale({ [KEY]: '0' })).toBe(false);
    expect(projectGlowUsesBicubicUpscale({ [KEY]: '1' })).toBe(true);
  });

  it("reads bicubic with no project, Godot's default (rendering_server.cpp:3809)", () => {
    expect(projectGlowUsesBicubicUpscale(null)).toBe(true);
  });

  it('keeps the default for a malformed value (edge case)', () => {
    expect(projectGlowUsesBicubicUpscale({ [KEY]: 'sharp' })).toBe(true);
  });
});

describe('projectCanvasTextureDefaults', () => {
  const FILTER = 'rendering/textures/canvas_textures/default_texture_filter';
  const REPEAT = 'rendering/textures/canvas_textures/default_texture_repeat';

  it('reads Linear and Disabled with no project, the settings defaults (project_settings.cpp:1833-1834)', () => {
    expect(projectCanvasTextureDefaults(null)).toEqual({ filter: 2, repeat: 1 });
  });

  it('reads a Nearest filter and an Enabled repeat as the canvas item values they set', () => {
    expect(projectCanvasTextureDefaults({ [FILTER]: '0', [REPEAT]: '1' })).toEqual({ filter: 1, repeat: 2 });
  });

  it('keeps the defaults for a malformed value (edge case)', () => {
    expect(projectCanvasTextureDefaults({ [FILTER]: 'crisp', [REPEAT]: '' })).toEqual({
      filter: 2,
      repeat: 1,
    });
  });

  it("keeps the defaults for 4.7's PARENT_NODE and a negative value, which 4.6.3's setters refuse (edge case)", () => {
    // `ERR_FAIL_INDEX` against `_MAX` (`viewport.cpp:3968`, `:3999`), so the initialiser stays.
    expect(projectCanvasTextureDefaults({ [FILTER]: '4', [REPEAT]: '3' })).toEqual({ filter: 2, repeat: 1 });
    expect(projectCanvasTextureDefaults({ [FILTER]: '-1', [REPEAT]: '-1' })).toEqual({
      filter: 2,
      repeat: 1,
    });
  });
});

describe('projectSampling', () => {
  it('reads the nearest mipmap filter and the anisotropic level', () => {
    const settings = parseProjectSettings(
      '[rendering]\n\ntextures/default_filters/use_nearest_mipmap_filter=true\ntextures/default_filters/anisotropic_filtering_level=3\n'
    );
    expect(projectSampling(settings)).toEqual({ anisotropicFilteringLevel: 3, useNearestMipmapFilter: true });
  });

  it("takes Godot's defaults with no project", () => {
    expect(projectSampling(null)).toEqual({ anisotropicFilteringLevel: 2, useNearestMipmapFilter: false });
  });
});

describe('projectRoughnessLimiter', () => {
  it('reads whether the limiter is on, its amount and its limit', () => {
    const settings = parseProjectSettings(
      '[rendering]\n\nanti_aliasing/screen_space_roughness_limiter/enabled=false\nanti_aliasing/screen_space_roughness_limiter/amount=1.5\nanti_aliasing/screen_space_roughness_limiter/limit=0.5\n'
    );
    expect(projectRoughnessLimiter(settings)).toEqual({ isEnabled: false, amount: 1.5, limit: 0.5 });
  });

  it("takes Godot's defaults with no project", () => {
    expect(projectRoughnessLimiter(null)).toEqual({ isEnabled: true, amount: 0.25, limit: 0.18 });
  });
});

describe('projectSceneShading', () => {
  it('reads the forced vertex shading and the specular occlusion', () => {
    const settings = parseProjectSettings(
      '[rendering]\n\nshading/overrides/force_vertex_shading=true\nreflections/specular_occlusion/enabled=false\n'
    );
    expect(projectSceneShading(settings)).toEqual({
      isVertexShadingForced: true,
      hasSpecularOcclusion: false,
    });
  });

  it("takes Godot's defaults with no project", () => {
    expect(projectSceneShading(null)).toEqual({ isVertexShadingForced: false, hasSpecularOcclusion: true });
  });

  it("takes Godot's default for a value that is not a bool", () => {
    const settings = parseProjectSettings('[rendering]\n\nshading/overrides/force_vertex_shading="yes"\n');
    expect(projectSceneShading(settings).isVertexShadingForced).toBe(false);
  });
});

describe('projectGlobalShaderBufferSize', () => {
  it('reads the slots of the global uniform buffer', () => {
    const settings = parseProjectSettings('[rendering]\n\nlimits/global_shader_variables/buffer_size=8192\n');
    expect(projectGlobalShaderBufferSize(settings)).toBe(8192);
  });

  it('raises a size below 4096 to 4096, as a RenderingDevice renderer does (material_storage.cpp:1318)', () => {
    const settings = parseProjectSettings('[rendering]\n\nlimits/global_shader_variables/buffer_size=16\n');
    expect(projectGlobalShaderBufferSize(settings)).toBe(4096);
  });

  it("keeps a size under 4096 above gl_compatibility's minimum of 16 (gles3 material_storage.cpp:1150)", () => {
    const settings = parseProjectSettings(
      '[rendering]\n\nrenderer/rendering_method="gl_compatibility"\nlimits/global_shader_variables/buffer_size=20\n'
    );
    expect(projectGlobalShaderBufferSize(settings)).toBe(20);
  });

  it("takes Godot's default of 65536 with no project", () => {
    expect(projectGlobalShaderBufferSize(null)).toBe(65536);
  });
});

describe('projectRenderingMethod', () => {
  it('reads each of the three methods from a project.godot line', () => {
    const methods = ['forward_plus', 'mobile', 'gl_compatibility'].map((method) =>
      projectRenderingMethod(parseProjectSettings(`[rendering]\n\nrenderer/rendering_method="${method}"\n`))
    );
    expect(methods).toEqual(['forward_plus', 'mobile', 'gl_compatibility']);
  });

  it('takes Forward+ with no project', () => {
    expect(projectRenderingMethod(null)).toBe('forward_plus');
  });

  it('keeps a method as written, as Godot reports a name of no renderer and an empty one unchanged', () => {
    const methods = ['vulkan', '', 'Forward_Plus'].map((method) =>
      projectRenderingMethod({ 'rendering/renderer/rendering_method': method })
    );
    expect(methods).toEqual(['vulkan', '', 'Forward_Plus']);
  });

  it.each([
    ['keeps the plain method beside a mobile override', '.mobile="mobile"', 'forward_plus'],
    ['keeps the plain method beside a web override', '.web="gl_compatibility"', 'forward_plus'],
    ['takes a desktop override', '.pc="mobile"', 'mobile'],
  ])('%s', (_case, override, method) => {
    const settings = parseProjectSettings(
      `[rendering]\n\nrenderer/rendering_method="forward_plus"\nrenderer/rendering_method${override}\n`
    );
    expect(projectRenderingMethod(settings)).toBe(method);
  });
});

describe('projectAnisotropicFilteringLevel', () => {
  const KEY = 'rendering/textures/default_filters/anisotropic_filtering_level';

  it('reads the level from a project.godot line', () => {
    const settings = parseProjectSettings(
      '[rendering]\n\ntextures/default_filters/anisotropic_filtering_level=4\n'
    );

    expect(projectAnisotropicFilteringLevel(settings)).toBe(4);
  });

  it("is 2 (4x) with no project or no key, Godot's default (rendering_server.cpp:3750)", () => {
    expect(projectAnisotropicFilteringLevel(null)).toBe(2);
    expect(projectAnisotropicFilteringLevel({ 'rendering/other': '1' })).toBe(2);
  });

  it('reads 0 as disabled, not as the default', () => {
    expect(projectAnisotropicFilteringLevel({ [KEY]: '0' })).toBe(0);
  });

  it('keeps the default for a malformed value (edge case)', () => {
    expect(projectAnisotropicFilteringLevel({ [KEY]: 'sharp' })).toBe(2);
  });

  it.each(['5', '-1', '99'])('keeps the default for level %s, which the enum does not name', (level) => {
    expect(projectAnisotropicFilteringLevel({ [KEY]: level })).toBe(2);
  });
});

describe('projectLightProjectorFilter', () => {
  it('reads the filter from a project.godot line', () => {
    const settings = parseProjectSettings('[rendering]\n\ntextures/light_projectors/filter=1\n');

    expect(projectLightProjectorFilter(settings)).toBe(1);
  });

  it("is 3 (Linear Mipmap) with no key, Godot's default (rendering_server.cpp:3805)", () => {
    expect(projectLightProjectorFilter(null)).toBe(3);
  });
});

describe('projectDecalFilter', () => {
  const KEY = 'rendering/textures/decals/filter';

  it('reads the filter from a project.godot line', () => {
    const settings = parseProjectSettings('[rendering]\n\ntextures/decals/filter=5\n');

    expect(projectDecalFilter(settings)).toBe(5);
  });

  it("is 3 (Linear Mipmap) with no project or no key, Godot's default (rendering_server.cpp:3804)", () => {
    expect(projectDecalFilter(null)).toBe(3);
    expect(projectDecalFilter({ 'rendering/other': '1' })).toBe(3);
  });

  it('reads 0 as Nearest, not as the default', () => {
    expect(projectDecalFilter({ [KEY]: '0' })).toBe(0);
  });

  it('keeps the default for a malformed value (edge case)', () => {
    expect(projectDecalFilter({ [KEY]: 'sharp' })).toBe(3);
  });

  it.each(['6', '-1', '99'])('keeps the default for filter %s, which the enum does not name', (filter) => {
    expect(projectDecalFilter({ [KEY]: filter })).toBe(3);
  });
});

describe('projectDefaultFontHinting', () => {
  it('reads the hinting a project.godot line names', () => {
    const settings = parseProjectSettings('[gui]\n\ntheme/default_font_hinting=2\n');

    expect(projectDefaultFontHinting(settings)).toBe(Hinting.NORMAL);
  });

  it("is light with no project or no key, Godot's default (text_server.cpp:2383)", () => {
    expect(projectDefaultFontHinting(null)).toBe(Hinting.LIGHT);
    expect(projectDefaultFontHinting({ 'gui/other': '0' })).toBe(Hinting.LIGHT);
  });
});

describe('projectDefaultFontGeneratesMipmaps', () => {
  const KEY = 'gui/theme/default_font_generate_mipmaps';

  it('reads true from a project.godot line', () => {
    const settings = parseProjectSettings('[gui]\n\ntheme/default_font_generate_mipmaps=true\n');

    expect(projectDefaultFontGeneratesMipmaps(settings)).toBe(true);
  });

  it("is false with no project or no key, Godot's default (text_server.cpp:2387)", () => {
    expect(projectDefaultFontGeneratesMipmaps(null)).toBe(false);
    expect(projectDefaultFontGeneratesMipmaps({ 'gui/other': 'true' })).toBe(false);
  });

  it('keeps the default for a malformed value (edge case)', () => {
    expect(projectDefaultFontGeneratesMipmaps({ [KEY]: 'sharp' })).toBe(false);
  });
});

describe('projectTreeSettings: the physics clock', () => {
  const TICKS = 'physics/common/physics_ticks_per_second';
  const JITTER = 'physics/common/physics_jitter_fix';
  const projectPhysicsClock = (settings: ProjectSettings | null) =>
    projectTreeSettings(settings).physicsClock;

  it('reads both settings from a project.godot', () => {
    const settings = parseProjectSettings(
      `[physics]\n\ncommon/physics_ticks_per_second=120\ncommon/physics_jitter_fix=0.25\n`
    );

    expect(projectPhysicsClock(settings)).toEqual({ ticksPerSecond: 120, jitterFix: 0.25 });
  });

  it("is Godot's default clock with no project or no key (main.cpp:2173,2175)", () => {
    expect(projectPhysicsClock(null)).toBe(DEFAULT_PHYSICS_CLOCK);
    expect(projectPhysicsClock({ 'physics/other': '1' })).toBe(DEFAULT_PHYSICS_CLOCK);
  });

  it('keeps the default rate for a rate the setter refuses (engine.cpp:47-51)', () => {
    expect(projectPhysicsClock({ [TICKS]: '0' }).ticksPerSecond).toBe(60);
    expect(projectPhysicsClock({ [TICKS]: '-30' }).ticksPerSecond).toBe(60);
    expect(projectPhysicsClock({ [TICKS]: 'fast' }).ticksPerSecond).toBe(60);
  });

  it('passes a rate past the 1..1000 hint through, as the setter does not clamp it', () => {
    expect(projectPhysicsClock({ [TICKS]: '2000' }).ticksPerSecond).toBe(2000);
  });

  it('raises a negative jitter fix to 0, as the setter does (engine.cpp:75-80)', () => {
    expect(projectPhysicsClock({ [JITTER]: '-1' }).jitterFix).toBe(0);
    expect(projectPhysicsClock({ [JITTER]: '3' }).jitterFix).toBe(3);
  });

  it('hands back one clock for equal values, so an edit to another setting keeps every cache keyed on it', () => {
    expect(projectPhysicsClock({ [TICKS]: '30' })).toBe(
      projectPhysicsClock({ [TICKS]: '30', 'other/key': '1' })
    );
  });
});

describe('projectPositionalShadowAtlas', () => {
  const KEY = 'rendering/lights_and_shadows/positional_shadow/atlas_size';
  const quadrantKey = (quadrant: number) =>
    `rendering/lights_and_shadows/positional_shadow/atlas_quadrant_${quadrant}_subdiv`;

  it("gives the root's defaults with no project: 4096, and 4, 4, 16 and 64 shadows (scene_tree.cpp:2130-2136)", () => {
    expect(projectPositionalShadowAtlas(null)).toEqual({ size: 4096, quadrantShadows: [4, 4, 16, 64] });
  });

  it('reads the atlas size from a project.godot line', () => {
    const settings = parseProjectSettings(
      `[rendering]\n\nlights_and_shadows/positional_shadow/atlas_size=512\n`
    );

    expect(projectPositionalShadowAtlas(settings).size).toBe(512);
  });

  it.each([
    [0, [1, 4, 16, 64]],
    [1, [4, 1, 16, 64]],
    [2, [4, 4, 1, 64]],
    [3, [4, 4, 16, 1]],
  ])('reads the subdivision of quadrant %i', (quadrant, quadrantShadows) => {
    expect(projectPositionalShadowAtlas({ [quadrantKey(quadrant)]: '1' }).quadrantShadows).toEqual(
      quadrantShadows
    );
  });

  it('keeps the default for a negative size, which the server refuses (light_storage.cpp:2158)', () => {
    expect(projectPositionalShadowAtlas({ [KEY]: '-1' }).size).toBe(4096);
  });

  it('gives an atlas the server rounds up to a power of two, so 500 is 512 (light_storage.cpp:2159)', () => {
    expect(new PositionalShadowAtlas(projectPositionalShadowAtlas({ [KEY]: '500' })).size).toBe(512);
  });

  it('gives no atlas for size 0, so no positional shadow draws (edge case)', () => {
    expect(new PositionalShadowAtlas(projectPositionalShadowAtlas({ [KEY]: '0' })).size).toBe(0);
  });

  it('keeps the default for a subdivision outside 0 to 6, which the setter refuses (viewport.cpp:1412-1413)', () => {
    expect(projectPositionalShadowAtlas({ [quadrantKey(0)]: '7' }).quadrantShadows[0]).toBe(4);
  });
});

describe('projectShadowSettings', () => {
  const SIZE = 'rendering/lights_and_shadows/directional_shadow/size';
  const DIRECTIONAL = 'rendering/lights_and_shadows/directional_shadow/soft_shadow_filter_quality';
  const POSITIONAL = 'rendering/lights_and_shadows/positional_shadow/soft_shadow_filter_quality';

  it('gives a 4096 atlas and Soft Low for both qualities with no project (rendering_server.cpp:3704-3710)', () => {
    expect(projectShadowSettings(null)).toEqual({
      directionalSize: 4096,
      directionalQuality: { level: 2, softShadowSamples: 4, penumbraShadowSamples: 8, radius: 2 },
      positionalQuality: { level: 2, softShadowSamples: 4, penumbraShadowSamples: 8, radius: 2 },
    });
  });

  it.each([
    ['1024', 1024],
    ['3000', 3000],
  ])('reads a size of %s as written, which the atlas rounds', (size, side) => {
    expect(projectShadowSettings({ [SIZE]: size }).directionalSize).toBe(side);
  });

  it.each(['0', '-1', 'big'])('keeps the 4096 default for a size of %s, which gives no atlas', (size) => {
    expect(projectShadowSettings({ [SIZE]: size }).directionalSize).toBe(4096);
  });

  it.each([
    [0, { level: 0, softShadowSamples: 0, penumbraShadowSamples: 4, radius: 1 }],
    [1, { level: 1, softShadowSamples: 1, penumbraShadowSamples: 4, radius: 1.5 }],
    [2, { level: 2, softShadowSamples: 4, penumbraShadowSamples: 8, radius: 2 }],
    [3, { level: 3, softShadowSamples: 8, penumbraShadowSamples: 12, radius: 2 }],
    [4, { level: 4, softShadowSamples: 16, penumbraShadowSamples: 24, radius: 3 }],
    [5, { level: 5, softShadowSamples: 32, penumbraShadowSamples: 32, radius: 4 }],
  ])('reads directional quality %i (renderer_scene_render_rd.cpp:1194-1228)', (quality, row) => {
    expect(projectShadowSettings({ [DIRECTIONAL]: String(quality) }).directionalQuality).toEqual(row);
  });

  it('reads the positional quality apart from the directional one (renderer_scene_render_rd.cpp:1723)', () => {
    const { directionalQuality, positionalQuality } = projectShadowSettings({ [POSITIONAL]: '5' });

    expect([directionalQuality.softShadowSamples, positionalQuality.softShadowSamples]).toEqual([4, 32]);
  });

  it.each(['6', '-1'])('takes Soft Low for a quality of %s, outside the enum', (quality) => {
    expect(projectShadowSettings({ [POSITIONAL]: quality }).positionalQuality.radius).toBe(2);
  });

  it('takes the override of a feature the desktop editor runs with (project_settings.cpp:410)', () => {
    const settings = { [SIZE]: '1024', [`${SIZE}.pc`]: '2048', [`${DIRECTIONAL}.pc`]: '5' };
    const { directionalSize, directionalQuality } = projectShadowSettings(settings);
    expect([directionalSize, directionalQuality.level]).toEqual([2048, 5]);
  });

  it('keeps the plain value beside the override of a mobile feature (edge case)', () => {
    const settings = { [POSITIONAL]: '0', [`${POSITIONAL}.mobile`]: '5' };
    expect(projectShadowSettings(settings).positionalQuality.level).toBe(0);
  });
});

describe('projectTimeRolloverSeconds', () => {
  const KEY = 'rendering/limits/time/time_rollover_secs';

  it('reads the rollover the project sets', () => {
    expect(projectTimeRolloverSeconds({ [KEY]: '10.0' })).toBe(10);
  });

  it("is Godot's 3600 with no project or a malformed value", () => {
    expect(projectTimeRolloverSeconds(null)).toBe(3600);
    expect(projectTimeRolloverSeconds({ [KEY]: 'soon' })).toBe(3600);
  });
});

describe('projectWindowSize', () => {
  const VIEWPORT = {
    'display/window/size/viewport_width': '400',
    'display/window/size/viewport_height': '300',
  };
  const override = (width: string, height: string) => ({
    ...VIEWPORT,
    'display/window/size/window_width_override': width,
    'display/window/size/window_height_override': height,
  });

  it('is the viewport size with no override', () => {
    expect(projectWindowSize(VIEWPORT)).toEqual({ width: 400, height: 300 });
    expect(projectWindowSize(null)).toEqual({ width: 1152, height: 648 });
  });

  it('is the override when the project sets both axes', () => {
    expect(projectWindowSize(override('800', '600'))).toEqual({ width: 800, height: 600 });
  });

  it('takes an override on one axis alone', () => {
    expect(projectWindowSize({ ...VIEWPORT, 'display/window/size/window_width_override': '800' })).toEqual({
      width: 800,
      height: 300,
    });
  });

  it('keeps the viewport axis whose override is 0, unreadable or negative', () => {
    expect(projectWindowSize(override('800', '0'))).toEqual({ width: 800, height: 300 });
    expect(projectWindowSize(override('tall', '600'))).toEqual({ width: 400, height: 600 });
    expect(projectWindowSize(override('-5', '600'))).toEqual({ width: 400, height: 600 });
  });
});

describe('projectContentScale', () => {
  const stretch = (key: string, value: string) =>
    projectContentScale({ [`display/window/stretch/${key}`]: value });

  it("takes Godot's defaults with no project: disabled, keep, fractional, 1, at the viewport size", () => {
    expect(projectContentScale(null)).toEqual({
      mode: ContentScaleMode.DISABLED,
      aspect: ContentScaleAspect.KEEP,
      stretch: ContentScaleStretch.FRACTIONAL,
      size: { x: 1152, y: 648 },
      factor: 1,
    });
  });

  it('is sized by the viewport setting, not the window override', () => {
    const scale = projectContentScale({
      'display/window/size/viewport_width': '640',
      'display/window/size/viewport_height': '360',
      'display/window/size/window_width_override': '1280',
      'display/window/size/window_height_override': '720',
    });
    expect(scale.size).toEqual({ x: 640, y: 360 });
  });

  it('maps each mode name, and an unknown one to disabled', () => {
    expect(stretch('mode', 'canvas_items').mode).toBe(ContentScaleMode.CANVAS_ITEMS);
    expect(stretch('mode', 'viewport').mode).toBe(ContentScaleMode.VIEWPORT);
    expect(stretch('mode', '2d').mode).toBe(ContentScaleMode.DISABLED);
  });

  it('maps each aspect name, and an unknown one to ignore', () => {
    expect(stretch('aspect', 'ignore').aspect).toBe(ContentScaleAspect.IGNORE);
    expect(stretch('aspect', 'keep_width').aspect).toBe(ContentScaleAspect.KEEP_WIDTH);
    expect(stretch('aspect', 'keep_height').aspect).toBe(ContentScaleAspect.KEEP_HEIGHT);
    expect(stretch('aspect', 'expand').aspect).toBe(ContentScaleAspect.EXPAND);
    expect(stretch('aspect', 'Keep').aspect).toBe(ContentScaleAspect.IGNORE);
  });

  it('maps the integer scale mode, and any other name to fractional', () => {
    expect(stretch('scale_mode', 'integer').stretch).toBe(ContentScaleStretch.INTEGER);
    expect(stretch('scale_mode', 'whole').stretch).toBe(ContentScaleStretch.FRACTIONAL);
  });

  it('reads the scale, and keeps 1 for a scale the setter refuses or cannot read', () => {
    expect(stretch('scale', '1.5').factor).toBe(1.5);
    expect(stretch('scale', '0').factor).toBe(1);
    expect(stretch('scale', '-2').factor).toBe(1);
    expect(stretch('scale', 'big').factor).toBe(1);
  });
});

describe('projectSnaps2DTransformsToPixel', () => {
  it('reads the setting', () => {
    expect(projectSnaps2DTransformsToPixel({ 'rendering/2d/snap/snap_2d_transforms_to_pixel': 'true' })).toBe(
      true
    );
  });

  it('is off when the project omits it', () => {
    expect(projectSnaps2DTransformsToPixel({})).toBe(false);
  });

  it('is off with no project', () => {
    expect(projectSnaps2DTransformsToPixel(null)).toBe(false);
  });
});

describe('projectSnaps2DVerticesToPixel', () => {
  it('reads the setting', () => {
    expect(projectSnaps2DVerticesToPixel({ 'rendering/2d/snap/snap_2d_vertices_to_pixel': 'true' })).toBe(
      true
    );
  });

  it('is off when the project omits it', () => {
    expect(projectSnaps2DVerticesToPixel({})).toBe(false);
  });

  it('is off with no project', () => {
    expect(projectSnaps2DVerticesToPixel(null)).toBe(false);
  });
});

describe('projectSubsurfaceScatteringSettings', () => {
  it("gives Godot's defaults with no project (rendering_server.cpp:3814-3816)", () => {
    expect(projectSubsurfaceScatteringSettings(null)).toEqual({
      quality: 1,
      scale: 0.05,
      depthScale: 0.01,
    });
  });

  it('reads every subsurface scattering setting', () => {
    const settings = {
      'rendering/environment/subsurface_scattering/subsurface_scattering_quality': '3',
      'rendering/environment/subsurface_scattering/subsurface_scattering_scale': '0.2',
      'rendering/environment/subsurface_scattering/subsurface_scattering_depth_scale': '0.5',
    };
    expect(projectSubsurfaceScatteringSettings(settings)).toEqual({
      quality: 3,
      scale: 0.2,
      depthScale: 0.5,
    });
  });
});

describe('projectSdfSettings', () => {
  it('reads the oversize and scale the project sets', () => {
    expect(projectSdfSettings({ 'rendering/2d/sdf/oversize': '0', 'rendering/2d/sdf/scale': '2' })).toEqual({
      oversize: 0,
      scale: 2,
    });
  });

  it("is 120% and 50% with no project or setting, Godot's defaults (`scene_tree.cpp:2145-2147`)", () => {
    expect(projectSdfSettings(null)).toEqual({ oversize: 1, scale: 1 });
    expect(projectSdfSettings({})).toEqual({ oversize: 1, scale: 1 });
  });
});

describe('projectUsesPhysicalLightUnits', () => {
  it.each([
    ['true', true],
    ['false', false],
    ['invalid', false],
  ] as const)('reads %s', (value, expected) => {
    const settings = parseProjectSettings(
      `config_version=5\n[rendering]\nlights_and_shadows/use_physical_light_units=${value}\n`
    );
    expect(projectUsesPhysicalLightUnits(settings)).toBe(expected);
  });
  it('defaults to off without a key or a project', () => {
    expect(projectUsesPhysicalLightUnits({})).toBe(false);
    expect(projectUsesPhysicalLightUnits(null)).toBe(false);
  });
});
