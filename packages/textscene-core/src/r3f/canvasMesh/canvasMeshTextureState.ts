export type CanvasMeshTextureState =
  /** The slot names no texture. */
  | 'none'
  /** The slot names a texture that is not here yet. */
  | 'arriving'
  /** The slot names a texture that never draws. */
  | 'missing'
  /** The slot names a ViewportTexture whose target sits in a pass cycle the previewer cannot draw. */
  | 'cyclic'
  /** The loader has the source. Each draw waits for its own sampler views. */
  | 'ready';

interface TextureFacts {
  missing: boolean;
  isCyclic: boolean;
  isArriving: boolean;
  /** True once the loader holds the texture, before its view is uploaded. */
  hasSource: boolean;
}

/** The loader may keep the last texture while a replacement arrives. */
export function textureState({
  missing,
  isCyclic,
  isArriving,
  hasSource,
}: TextureFacts): CanvasMeshTextureState {
  if (isCyclic) return 'cyclic';
  if (missing) return 'missing';
  if (hasSource) return 'ready';
  return isArriving ? 'arriving' : 'none';
}
