import * as THREE from 'three';
import { clamp, type Rgba } from '../../godot/math/math.js';
import { TEXTURE_STORAGE_DEFAULT_CANVAS_TEXTURE_SIZE } from '../../godot/rendering/textureStorage.js';
import type { TextureFilterWord } from '../../godot/rendering/materials/textureFilter.js';
import { sharedDefaultTexture } from '../uniforms/defaultTextures.js';
import { type Binding, writeBindings } from '../uniforms/bindingTable.js';
import {
  applySamplerState,
  GODOT_SAMPLING,
  samplingKey,
  type ProjectSampling,
} from '../uniforms/samplerState.js';
import type { SamplerSettings } from '../uniforms/samplerTextures.js';
import {
  followSource,
  releaseShared,
  sharedCopiesOf,
  type SharedCopies,
  TextureCopies,
} from '../uniforms/textureCopies.js';
import { FLIP_WORD, flipWordOf } from './canvasTextureFlips.js';
import type { CanvasDraw } from './transpileCanvas.js';
import {
  BATCH_FLAGS_DEFAULT_NORMAL_MAP_USED,
  BATCH_FLAGS_DEFAULT_SPECULAR_MAP_USED,
  CANVAS_SPECULAR_OFF_SHININESS,
} from '../../godot/rendering/canvasRenderer.js';

/** A texture's `texpixel_size`: one over its size in texels. */
export interface TexelSize {
  readonly x: number;
  readonly y: number;
}

/** `CanvasItem.texture_filter` past `DEFAULT`, which the item resolves to the project's filter. */
export type CanvasTextureFilter = TextureFilterWord;

/** `CanvasItem.texture_repeat` past `DEFAULT`. */
export type CanvasTextureRepeat = 'disabled' | 'enabled' | 'mirror';

export interface CanvasTextureState {
  readonly filter: CanvasTextureFilter;
  readonly repeat: CanvasTextureRepeat;
  /** A linear render target reads a colour texture through its sRGB view (`texture_storage.cpp:754`). */
  readonly usesLinearColors?: boolean;
}

/** The project's default canvas texture filter and repeat (`project_settings.cpp:1833-1834`). */
export const GODOT_CANVAS_TEXTURE_STATE: CanvasTextureState = { filter: 'linear', repeat: 'disabled' };

/** The normal and specular maps always read raw texels, including on a linear target. */
export function canvasMapState(state: CanvasTextureState): CanvasTextureState {
  return state.usesLinearColors ? { ...state, usesLinearColors: false } : state;
}

const REPEAT_WORDS: Readonly<Record<CanvasTextureRepeat, string>> = {
  disabled: 'repeat_disable',
  enabled: 'repeat_enable',
  mirror: 'repeat_mirror',
};

const settingsOf = ({ filter, repeat }: CanvasTextureState): SamplerSettings => ({
  filter: `filter_${filter}`,
  repeat: REPEAT_WORDS[repeat],
});

/** A CanvasTexture's maps, which a batch binds beside its diffuse (`texture_storage.cpp:761-786`). */
export interface CanvasMaps {
  /** Null for none: the batch binds Godot's flat default normal map. */
  readonly normal: THREE.Texture | null;
  /** Null for none: the batch binds white. */
  readonly specular: THREE.Texture | null;
  /** `specular_color` with `specular_shininess` as its alpha. */
  readonly specularShininess: Rgba;
}

/** The maps of Godot's default canvas texture, and of a texture that is no CanvasTexture. */
export const DEFAULT_CANVAS_MAPS: CanvasMaps = Object.freeze({
  normal: null,
  specular: null,
  specularShininess: Object.freeze({ r: 1, g: 1, b: 1, a: 1 }),
});

/** What the push constants of a rect batch read from its texture (`renderer_canvas_render_rd.h:554-565`). */
interface BatchTexture {
  readonly pixelSize: THREE.Vector2;
  readonly maps: CanvasMaps;
  readonly flips: number;
}

/** One channel as `uint8_t(CLAMP(x * 255.0, 0.0, 255.0))` casts it: truncated. */
export const unorm8 = (channel: number) => Math.trunc(clamp(channel * 255, 0, 255));

/** `renderer_canvas_render_rd.cpp:3345-3349`, unsigned as `unpackUnorm4x8` reads it. */
const packedSpecular = ({ r, g, b, a }: Rgba) =>
  ((unorm8(a) << 24) | (unorm8(b) << 16) | (unorm8(g) << 8) | unorm8(r)) >>> 0;

const batchFlagsOf = ({ normal, specularShininess }: CanvasMaps) =>
  (specularShininess.a < CANVAS_SPECULAR_OFF_SHININESS ? BATCH_FLAGS_DEFAULT_SPECULAR_MAP_USED : 0) |
  (normal ? BATCH_FLAGS_DEFAULT_NORMAL_MAP_USED : 0);

/** The texel size reads the image's size, so a texture whose image has not loaded cannot draw. */
function writePixelSize(into: THREE.Vector2, texture: THREE.Texture): void {
  const image = texture.image as { width?: number; height?: number } | null;
  if (!image?.width || !image.height)
    throw new Error(
      `expected a canvas texture with a loaded, sized image, got ${image?.width ?? 'no'} by ${image?.height ?? 'no'} texels`
    );
  into.set(1 / image.width, 1 / image.height);
}

export const DEFAULT_TEXEL_SIZE: TexelSize = {
  x: 1 / TEXTURE_STORAGE_DEFAULT_CANVAS_TEXTURE_SIZE.width,
  y: 1 / TEXTURE_STORAGE_DEFAULT_CANVAS_TEXTURE_SIZE.height,
};

/** The members of `Params` a rect batch writes from its texture and its CanvasTexture's maps. */
const TEXTURE_BINDINGS: readonly Binding<BatchTexture>[] = [
  {
    uniform: 'params.color_texture_pixel_size',
    godot: 'renderer_canvas_render_rd.cpp:3351',
    value: ({ pixelSize }) => pixelSize,
  },
  {
    uniform: 'params.specular_shininess',
    godot: 'renderer_canvas_render_rd.cpp:3345-3349',
    value: ({ maps }) => packedSpecular(maps.specularShininess),
  },
  {
    uniform: 'params.batch_flags',
    godot: 'renderer_canvas_render_rd.cpp:3337-3343',
    value: ({ maps }) => batchFlagsOf(maps),
  },
  // Godot writes 0: the flip bits are this port's (ADR-0109).
  { uniform: FLIP_WORD, godot: 'renderer_canvas_render_rd.h:558', value: ({ flips }) => flips },
];

/** A rect batch's texture with its item's sampler (`renderer_canvas_render_rd.cpp:3006-3019, 3320-3351`). */
export class CanvasTextureBinding {
  /** Written only by `bind`: the copies of each sampler state, which three keeps on the texture. */
  private readonly copies = new Map<string, TextureCopies>();
  /** Written only by `bind`: the textures the batch samples now. */
  private bound: readonly THREE.Texture[] = [];
  private readonly white = sharedDefaultTexture('flat', 'white');
  private readonly normal = sharedDefaultTexture('flat', 'normal');
  /** Written by `bind` and cleared on disposal. Each binding owns the vector its uniform can retain. */
  private readonly batch = { pixelSize: new THREE.Vector2(), maps: DEFAULT_CANVAS_MAPS, flips: 0 };

  /** Written only by `bind`: the light atlas the binding holds a shared copy of, and that copy's state. */
  private atlas: {
    readonly source: THREE.Texture;
    readonly key: string;
    readonly copies: SharedCopies;
    readonly copy: THREE.Texture;
  } | null = null;

  constructor(
    private readonly draw: CanvasDraw,
    private readonly sampling: ProjectSampling = GODOT_SAMPLING
  ) {}

  /** Binds `texture` (white for none), `maps` and `lightAtlas` (`texture_storage.cpp:767, 780`). */
  bind(
    texture: THREE.Texture | undefined,
    state: CanvasTextureState,
    maps: CanvasMaps = DEFAULT_CANVAS_MAPS,
    lightAtlas: THREE.Texture | null = null
  ): TexelSize | undefined {
    const raw = canvasMapState(state);
    const color = texture ? this.copiesOf(state).copyOf(texture) : this.white;
    // The sampler also follows the source on upload. The rect needs the new texel size before that draw.
    if (texture) followSource(color);
    const normal = maps.normal ? this.copiesOf(raw).copyOf(maps.normal) : this.normal;
    const specular = maps.specular ? this.copiesOf(raw).copyOf(maps.specular) : this.white;
    this.setTexture('color_texture', color);
    this.setTexture('normal_texture', normal);
    this.setTexture('specular_texture', specular);
    const atlas = lightAtlas ? this.bindLightAtlas(lightAtlas, raw) : undefined;
    if (!atlas) this.releaseLightAtlas();
    const last = this.bound;
    if (color !== last[0] || normal !== last[1] || specular !== last[2] || atlas !== last[3]) {
      // Copies are shared by sampler state. Keep a copy if it moved between maps, even on the same source.
      const next = [color, normal, specular];
      for (const copies of this.copies.values()) copies.release(next);
      // The atlas has its own hold even when it samples one of the same textures.
      if (atlas) next.push(atlas);
      this.bound = next;
    }
    const { batch } = this;
    batch.flips = flipWordOf({
      color_texture: color,
      normal_texture: normal,
      specular_texture: specular,
      atlas_texture: atlas,
    });
    batch.maps = maps;
    if (texture) writePixelSize(batch.pixelSize, color);
    else batch.pixelSize.copy(DEFAULT_TEXEL_SIZE);
    writeBindings(TEXTURE_BINDINGS, this.draw.uniforms, batch);
    // The caller can keep the texel size across binds. Without a texture the record reads the whole image.
    return texture ? { x: batch.pixelSize.x, y: batch.pixelSize.y } : undefined;
  }

  /** The color, normal, specular and light atlas textures the last `bind` bound. */
  get boundTextures(): readonly THREE.Texture[] {
    return this.bound;
  }

  /** Lets go of the copies it binds. */
  dispose(): void {
    this.batch.maps = DEFAULT_CANVAS_MAPS;
    this.releaseLightAtlas();
    for (const copies of this.copies.values()) copies.release([]);
    this.bound = [];
  }

  private copiesOf(state: CanvasTextureState): TextureCopies {
    const key = stateKey(state);
    const held = this.copies.get(key);
    if (held) return held;
    const copies = canvasTextureCopies(this.sampling, state);
    this.copies.set(key, copies);
    return copies;
  }

  /** The new copy is held before the old one goes, so a copy bound again never drops to no holder. */
  private bindLightAtlas(source: THREE.Texture, state: CanvasTextureState): THREE.Texture {
    const key = copiesKey(this.sampling, state);
    if (this.atlas?.source === source && this.atlas.key === key) return this.atlas.copy;
    const copies = sharedCopiesOf(key, stateConfiguration(state, this.sampling));
    const copy = copies.hold(source);
    this.releaseLightAtlas();
    this.atlas = { source, key, copies, copy };
    this.setTexture('atlas_texture', copy);
    return copy;
  }

  private releaseLightAtlas(): void {
    if (this.atlas) releaseShared(this.atlas.key, this.atlas.copies, this.atlas.source);
    this.atlas = null;
  }

  private setTexture(name: string, texture: THREE.Texture): void {
    const node = this.draw.textures.get(name);
    if (node) node.value = texture;
  }
}

const stateKey = ({ filter, repeat, usesLinearColors = false }: CanvasTextureState) =>
  `${filter} ${repeat} ${usesLinearColors}`;

/** What a copy of a texture read through `state`'s sampler takes. */
function stateConfiguration(
  state: CanvasTextureState,
  sampling: ProjectSampling
): (copy: THREE.Texture, source: THREE.Texture) => void {
  const settings = settingsOf(state);
  // An sRGB render target reads the texels as they are stored, and a linear one decodes them.
  const colorSpace = state.usesLinearColors ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return (copy, source) => {
    applySamplerState(copy, source, settings, sampling);
    copy.colorSpace = colorSpace;
  };
}

/** What a copy read through `state`'s sampler is shared by: every binding of one key binds one copy. */
const copiesKey = (sampling: ProjectSampling, state: CanvasTextureState) =>
  `canvas ${samplingKey(sampling)} ${stateKey(state)}`;

/** A binding and an upload in progress hold the same configured copy for a given source. */
export function canvasTextureCopies(sampling: ProjectSampling, state: CanvasTextureState): TextureCopies {
  return new TextureCopies(copiesKey(sampling, state), stateConfiguration(state, sampling));
}
