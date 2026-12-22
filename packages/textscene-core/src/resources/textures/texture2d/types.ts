/**
 * What a Texture2D resource draws, as the `TEXTURE_2D` kind decodes it: the layers a slot peels,
 * outermost first, down to the source of the pixels. No THREE.
 */

import type { AnimatedTexturePlayback } from '../../../godot/scene/animatedTexture';
import type { Read, ScopedReference } from '../../reading';
import type { AtlasTextureData } from '../atlastexture/types';
import type { CanvasTextureData } from '../canvastexture/types';
import type { Curve } from '../../curves/curve/types';
import type { ImageSize } from '../../formats/image/imageSize';
import type { CurveTexture, CurveTriple } from '../curvetexture/types';
import type { GradientTexture1D } from '../gradienttexture1d/types';
import type { GradientTexture2D, Gradient } from '../gradienttexture2d/types';
import type { SavedImage } from '../image/kind';
import type { EmptyNoiseTexture, NoiseSources } from '../noiseSources';
import type { NoiseTexture2DData } from '../noisetexture2d/types';

export type Texture2D = CanvasTextureLayer | AtlasTextureLayer | Texture2DSource;

/** How a wrapper reaches its pixels, independent of a change to the pixels themselves. */
export interface Texture2DInput {
  readonly ref: string | undefined;
  readonly address: string;
  readonly local: boolean;
}

/** A CanvasTexture over the texture it draws as its diffuse map. */
export interface CanvasTextureLayer {
  readonly form: 'canvas';
  readonly input: Texture2DInput;
  readonly canvasTexture: CanvasTextureMaps;
  readonly diffuse: Read<Texture2D>;
}

/** A CanvasTexture's sampler and shading, with its normal and specular maps. */
export interface CanvasTextureMaps {
  readonly texture: CanvasTextureData;
  /** Null when the CanvasTexture sets no normal map, without which Godot shades none. */
  readonly normalTexture: ScopedReference | null;
  readonly specularTexture: ScopedReference | null;
}

/** An AtlasTexture over the sheet it cuts a region from. */
export interface AtlasTextureLayer {
  readonly form: 'atlas';
  readonly input: Texture2DInput;
  readonly atlas: AtlasTextureData;
  readonly sheet: Read<Texture2D>;
}

/** The texture that gives the pixels: a file the loader imports, a procedural texture or a live target. */
export type Texture2DSource =
  | { readonly form: 'file'; readonly path: string }
  | AnimatedTextureSource
  | GradientTexture2DSource
  | GradientTexture1DSource
  | CurveTextureSource
  | CurveXYZTextureSource
  | NoiseTexture2DSource
  | EmptyNoiseTexture<NoiseTexture2DData>
  | PlaceholderTexture2DSource
  | { readonly form: 'image'; readonly image: SavedImage }
  | ViewportTextureSource;

/** A size and no image (`placeholder_textures.cpp:52-61`). */
export interface PlaceholderTexture2DSource {
  readonly form: 'placeholder';
  readonly texture: ImageSize;
}

export interface GradientTexture2DSource {
  readonly form: 'gradient';
  readonly texture: GradientTexture2D;
  /** Null when no `gradient` is set: the texture never gets an image (`gradient_texture.cpp:229-233`). */
  readonly gradient: Gradient | null;
}

/** Null `gradient`: the texture gets no image (`gradient_texture.cpp:92`). */
export interface GradientTexture1DSource {
  readonly form: 'gradient1D';
  readonly texture: GradientTexture1D;
  readonly gradient: Gradient | null;
}

export interface CurveTextureSource {
  readonly form: 'curve';
  readonly texture: CurveTexture;
  readonly curve: Curve | null;
}

export interface CurveXYZTextureSource {
  readonly form: 'curveXYZ';
  readonly width: number;
  readonly curves: CurveTriple;
}

export interface NoiseTexture2DSource {
  readonly form: 'noise';
  readonly texture: NoiseTexture2DData;
  readonly sources: NoiseSources;
}

export interface ViewportTextureSource {
  readonly form: 'viewport';
  /** The `viewport_path`, from the local scene root. Null when it names no viewport. */
  readonly viewportPath: string | null;
  /** Godot sets the texture up only when every holder down to it is local to scene. */
  readonly isSetUp: boolean;
}

export interface AnimatedTextureSource {
  readonly form: 'animated';
  readonly identity: object;
  readonly isLocal: boolean;
  readonly references: readonly ScopedReference[];
  readonly playback: AnimatedTexturePlayback;
  readonly frames: readonly Read<Texture2D>[];
}
