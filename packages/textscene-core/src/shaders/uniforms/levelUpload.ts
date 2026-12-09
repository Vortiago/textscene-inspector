import { Data3DTexture, DataArrayTexture, type Texture, type WebGLRenderer } from 'three';

interface Level {
  readonly data: ArrayBufferView;
  readonly width: number;
  readonly height: number;
  readonly depth?: number;
}

/** Written only by `uploadLevels`: the texture version whose levels each GL texture holds. */
// eslint-disable-next-line no-restricted-syntax -- Written for the uploaded texture and read for the one before, so perObject's one key does not fit.
const UPLOADED_VERSIONS = new WeakMap<object, number>();

// The GL texture, not the texture: each renderer, and each restored context, has a GL texture of its own.
const glTextureOf = (renderer: WebGLRenderer, texture: Texture): object | undefined =>
  (renderer.properties.get(texture) as { __webglTexture?: object }).__webglTexture;

/** @perFrame */
const hasLevelsThreeSkips = (texture: Texture): texture is DataArrayTexture | Data3DTexture =>
  (texture instanceof DataArrayTexture || texture instanceof Data3DTexture) && texture.mipmaps.length > 1;

/** A level as a 3D texture: three copies a 3D source's data into a 2D array's level too. */
function levelSource(texture: DataArrayTexture | Data3DTexture, level: Level, index: number): Data3DTexture {
  // A 3D texture's levels halve its depth, and a 2D array's keep every layer.
  const fullDepth = texture.image.depth;
  const depth =
    level.depth ?? (texture instanceof Data3DTexture ? Math.max(fullDepth >> index, 1) : fullDepth);
  const source = new Data3DTexture(level.data as never, level.width, level.height, depth);
  source.format = texture.format;
  source.type = texture.type;
  return source;
}

/**
 * three uploads only level 0 of these (`WebGLTextures.js:1229`, `:1272`): this copies the rest.
 * @perFrame
 */
export function uploadLevels(renderer: WebGLRenderer, texture: Texture): void {
  if (!(renderer as { isWebGLRenderer?: boolean }).isWebGLRenderer || !hasLevelsThreeSkips(texture)) return;
  const before = glTextureOf(renderer, texture);
  if (before && UPLOADED_VERSIONS.get(before) === texture.version) return;
  copyLevelsPastFirst(renderer, texture);
  noteUploaded(renderer, texture);
}

/** @notPerFrame a texture copies its levels only when its version changes */
function copyLevelsPastFirst(renderer: WebGLRenderer, texture: DataArrayTexture | Data3DTexture): void {
  const levels = texture.mipmaps as Level[];
  for (let index = 1; index < levels.length; index++) {
    renderer.copyTextureToTexture(levelSource(texture, levels[index]!, index), texture, null, null, 0, index);
  }
}

/** @perFrame */
function noteUploaded(renderer: WebGLRenderer, texture: Texture): void {
  const uploaded = glTextureOf(renderer, texture);
  if (uploaded) UPLOADED_VERSIONS.set(uploaded, texture.version);
}
