import { describe, it, expect } from 'vitest';
import { decodeThemeAddresses, resolveInlineThemeResource } from './decode';
import type { FontResource } from '../../fonts/font/types';

const FONT_A: FontResource = {
  kind: 'file',
  bytes: new ArrayBuffer(1),
  mimeType: 'font/ttf',
  fallbacks: [],
  properties: {},
};

describe('decodeThemeAddresses', () => {
  it('decodes default_font/default_font_size and leaves an unrecognised key raw', () => {
    const addresses = decodeThemeAddresses(
      {
        default_font: 'ExtResource("1")',
        default_font_size: '20',
        'Panel/unknown_data_type/panel': 'SubResource("2")',
      },
      {
        origin: 'res://theme.tres',
        externalResources: [{ id: '1', path: 'res://fonts/a.ttf', type: 'FontFile' }],
        internalResources: [],
      }
    );
    expect(addresses.defaultFont).toBe('res://fonts/a.ttf');
    expect(addresses.defaultFontSize).toBe(20);
    expect(addresses.properties).toEqual({ 'Panel/unknown_data_type/panel': 'SubResource("2")' });
  });

  it('decodes <Type>/icons/<name> as a raw ref string, same as styles', () => {
    const addresses = decodeThemeAddresses(
      { 'CheckBox/icons/checked': 'SubResource("2")' },
      { origin: 'res://theme.tres', externalResources: [], internalResources: [] }
    );
    expect(addresses.icons?.CheckBox?.checked).toBe('SubResource("2")');
  });

  it('decodes a theme item written with a tail, which Theme::_set ignores', () => {
    // `prop_name = sname.get_slicec('/', 2)` (theme.cpp:42) reads that segment alone, so
    // `CheckBox/icons/checked/extra` sets the `checked` icon.
    const addresses = decodeThemeAddresses(
      {
        'CheckBox/icons/checked/extra': 'SubResource("2")',
        'Label/colors/font_color/extra': 'Color(1, 0, 0, 1)',
        'Fancy/base_type/extra': '&"Button"',
      },
      { origin: 'res://theme.tres', externalResources: [], internalResources: [] }
    );
    expect(addresses.icons?.CheckBox?.checked).toBe('SubResource("2")');
    expect(addresses.colors?.Label?.font_color).toEqual({ r: 1, g: 0, b: 0, a: 1 });
    expect(addresses.typeVariations?.Fancy).toBe('Button');
  });

  it("decodes <Type>/styles/<name> as a raw ref string, and carries the theme file's own resource pools", () => {
    const ext = [{ id: '1', path: 'res://fonts/a.ttf', type: 'FontFile' }];
    const sub = [{ id: '2', type: 'StyleBoxFlat', data: {} }];
    const addresses = decodeThemeAddresses(
      { 'Panel/styles/panel': 'SubResource("2")' },
      { origin: 'res://theme.tres', externalResources: ext, internalResources: sub }
    );
    expect(addresses.styles?.Panel?.panel).toBe('SubResource("2")');
    expect(addresses.resources).toEqual({
      externalResources: ext,
      internalResources: sub,
      origin: 'res://theme.tres',
    });
  });

  it('decodes <Type>/colors/<name> (Theme::get_color, theme.cpp:761-767)', () => {
    const addresses = decodeThemeAddresses(
      { 'Label/colors/font_color': 'Color(0.2, 0.4, 0.6, 1)' },
      { origin: 'res://theme.tres', externalResources: [], internalResources: [] }
    );
    expect(addresses.colors?.Label?.font_color).toEqual({ r: 0.2, g: 0.4, b: 0.6, a: 1 });
  });

  it('omits a colors entry whose value is not a Color literal', () => {
    const addresses = decodeThemeAddresses(
      { 'Label/colors/font_color': 'not-a-color' },
      { origin: 'res://theme.tres', externalResources: [], internalResources: [] }
    );
    expect(addresses.colors?.Label).toBeUndefined();
  });

  it('decodes <Type>/constants/<name> as a literal int, unscaled (Theme::get_constant, theme.cpp:858-864)', () => {
    const addresses = decodeThemeAddresses(
      { 'Button/constants/h_separation': '4', 'Button/constants/outline_size': '-1.9' },
      { origin: 'res://theme.tres', externalResources: [], internalResources: [] }
    );
    expect(addresses.constants?.Button?.h_separation).toBe(4);
    // `int constant_map` (`theme.h`): a fractional literal truncates towards zero.
    expect(addresses.constants?.Button?.outline_size).toBe(-1);
  });

  it('is absent when default_font/default_font_size are not declared', () => {
    const addresses = decodeThemeAddresses(
      {},
      { origin: 'res://theme.tres', externalResources: [], internalResources: [] }
    );
    expect(addresses.defaultFont).toBeNull();
    expect(addresses.defaultFontSize).toBeUndefined();
  });

  it('gates default_font_size to > 0 (Theme::has_default_font_size, theme.cpp:274-276)', () => {
    const addresses = decodeThemeAddresses(
      { default_font_size: '0' },
      { origin: 'res://theme.tres', externalResources: [], internalResources: [] }
    );
    expect(addresses.defaultFontSize).toBeUndefined();
  });

  it('decodes <Type>/fonts/<name> and <Type>/font_sizes/<name> into per-type maps', () => {
    const addresses = decodeThemeAddresses(
      {
        'Label/fonts/font': 'ExtResource("1")',
        'Label/font_sizes/font_size': '24',
        'RichTextLabel/font_sizes/normal_font_size': '18',
      },
      {
        origin: 'res://theme.tres',
        externalResources: [{ id: '1', path: 'res://fonts/a.ttf', type: 'FontFile' }],
        internalResources: [],
      }
    );
    expect(addresses.fonts.Label?.font).toBe('res://fonts/a.ttf');
    expect(addresses.fontSizes.Label?.font_size).toBe(24);
    expect(addresses.fontSizes.RichTextLabel?.normal_font_size).toBe(18);
  });

  it('omits a font_sizes entry that is <= 0 (Theme::has_font_size, theme.cpp:669)', () => {
    const addresses = decodeThemeAddresses(
      { 'Label/font_sizes/font_size': '0' },
      { origin: 'res://theme.tres', externalResources: [], internalResources: [] }
    );
    expect(addresses.fontSizes.Label).toBeUndefined();
  });

  it('omits a fonts entry whose ref is absent/malformed', () => {
    const addresses = decodeThemeAddresses(
      { 'Button/fonts/font': 'null' },
      { origin: 'res://theme.tres', externalResources: [], internalResources: [] }
    );
    expect(addresses.fonts.Button).toBeUndefined();
  });

  it('decodes <variationType>/base_type, stripping the StringName sigil and quotes', () => {
    const addresses = decodeThemeAddresses(
      { 'title_panel/base_type': '&"Panel"' },
      { origin: 'res://theme.tres', externalResources: [], internalResources: [] }
    );
    expect(addresses.typeVariations.title_panel).toBe('Panel');
  });

  it('resolves a SubResource font ref into a res://self::id address', () => {
    const addresses = decodeThemeAddresses(
      { 'Button/fonts/font': 'SubResource("6")' },
      {
        origin: 'res://scene.tscn',
        externalResources: [],
        internalResources: [{ id: '6', type: 'FontVariation', data: {} }],
      }
    );
    expect(addresses.fonts.Button?.font).toBe('res://scene.tscn::6');
  });
});

describe('resolveInlineThemeResource', () => {
  it('reads default_font and each <Type>/fonts/<name> through the font reader', () => {
    const SYSTEM_FONT: FontResource = {
      kind: 'system',
      fontNames: [],
      baseFont: null,
      fallbacks: [],
      properties: {},
    };
    const fonts: Record<string, FontResource> = {
      'ExtResource("1")': FONT_A,
      'SubResource("2")': SYSTEM_FONT,
    };
    const resource = resolveInlineThemeResource(
      {
        default_font: 'ExtResource("1")',
        default_font_size: '20',
        'Label/fonts/font': 'SubResource("2")',
        'Button/fonts/font': 'SubResource("gone")',
      },
      { externalResources: [], internalResources: [] },
      (ref) => fonts[ref] ?? null
    );
    expect(resource.defaultFont).toBe(FONT_A);
    expect(resource.defaultFontSize).toBe(20);
    expect(resource.fonts.Label?.font).toBe(SYSTEM_FONT);
    expect(resource.fonts.Button).toBeUndefined();
  });

  it('leaves an unrecognised key raw, and decodes styles/icons/colors/constants inline', () => {
    const scope = {
      externalResources: [{ id: '1', path: 'res://tex.png', type: 'Texture2D' }],
      internalResources: [{ id: '2', type: 'StyleBoxFlat', data: {} }],
    };
    const resource = resolveInlineThemeResource(
      {
        'Panel/unknown_data_type/panel': 'null',
        'Panel/styles/panel': 'SubResource("2")',
        'CheckBox/icons/checked': 'ExtResource("1")',
        'Label/colors/font_color': 'Color(1, 0, 0, 1)',
        'Button/constants/h_separation': '4',
      },
      scope,
      () => null
    );
    expect(resource.properties).toEqual({ 'Panel/unknown_data_type/panel': 'null' });
    expect(resource.styles?.Panel?.panel).toBe('SubResource("2")');
    expect(resource.icons?.CheckBox?.checked).toBe('ExtResource("1")');
    expect(resource.colors?.Label?.font_color).toEqual({ r: 1, g: 0, b: 0, a: 1 });
    expect(resource.constants?.Button?.h_separation).toBe(4);
    expect(resource.resources).toBe(scope);
  });
});
