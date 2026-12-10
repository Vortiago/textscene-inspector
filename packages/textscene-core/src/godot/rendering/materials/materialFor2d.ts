import { AlphaCutMode } from './alphaCut.js';
import { BillboardMode } from './billboardMode.js';
import { CullMode } from './cullMode.js';
import { ShadingMode } from './shadingMode.js';
import { Transparency } from './transparency.js';
import type { EnumValue } from '../../classdb/enumNames.js';

/** The arguments of `BaseMaterial3D::get_material_for_2d` (`material.cpp:3021`). */
export interface MaterialFor2dFlags {
  readonly shaded: boolean;
  readonly transparency: EnumValue<typeof Transparency>;
  readonly doubleSided: boolean;
  readonly billboard: boolean;
  readonly billboardY: boolean;
  readonly msdf: boolean;
  readonly noDepth: boolean;
  readonly fixedSize: boolean;
  /** `BaseMaterial3D::TextureFilter`. */
  readonly filter: number;
  /** `BaseMaterial3D::AlphaAntiAliasing`. */
  readonly alphaAntialiasing: number;
  readonly textureRepeat: boolean;
}

/** The StandardMaterial3D `get_material_for_2d` builds, as Variant text (`material.cpp:3045-3059`). */
export function materialFor2dProperties(flags: MaterialFor2dFlags): Record<string, string> {
  const properties: Record<string, string> = {
    shading_mode: String(flags.shaded ? ShadingMode.PER_PIXEL : ShadingMode.UNSHADED),
    transparency: String(flags.transparency),
    cull_mode: String(flags.doubleSided ? CullMode.DISABLED : CullMode.BACK),
    vertex_color_is_srgb: 'true',
    vertex_color_use_as_albedo: 'true',
    albedo_texture_msdf: String(flags.msdf),
    no_depth_test: String(flags.noDepth),
    fixed_size: String(flags.fixedSize),
    texture_repeat: String(flags.textureRepeat),
    alpha_antialiasing_mode: String(flags.alphaAntialiasing),
    texture_filter: String(flags.filter),
  };
  if (!flags.billboard && !flags.billboardY) return properties;
  properties.billboard_keep_scale = 'true';
  properties.billboard_mode = String(
    flags.billboardY ? BillboardMode.BILLBOARD_FIXED_Y : BillboardMode.BILLBOARD_ENABLED
  );
  return properties;
}

/** The transparency of a cut, where both nodes agree (`sprite_3d.cpp:286-296`, `label_3d.cpp:386-393`). */
function cutTransparency(cut: EnumValue<typeof AlphaCutMode>): EnumValue<typeof Transparency> {
  if (cut === AlphaCutMode.DISCARD) return Transparency.ALPHA_SCISSOR;
  if (cut === AlphaCutMode.OPAQUE_PREPASS) return Transparency.ALPHA_DEPTH_PRE_PASS;
  if (cut === AlphaCutMode.HASH) return Transparency.ALPHA_HASH;
  return Transparency.ALPHA;
}

/** A SpriteBase3D's transparency: opaque without `FLAG_TRANSPARENT` (`sprite_3d.cpp:285`). */
export function spriteTransparency(
  cut: EnumValue<typeof AlphaCutMode>,
  isTransparent: boolean
): EnumValue<typeof Transparency> {
  return isTransparent ? cutTransparency(cut) : Transparency.DISABLED;
}

/** A Label3D's transparency, which has no `FLAG_TRANSPARENT` (`label_3d.cpp:386`). */
export function labelTransparency(cut: EnumValue<typeof AlphaCutMode>): EnumValue<typeof Transparency> {
  return cutTransparency(cut);
}
