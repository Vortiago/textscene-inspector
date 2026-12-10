/**
 * The texture a consumer samples: the sampler state it states (ADR-0044) laid over a shared source.
 * The view is the source when it already samples that way, and one source-sharing clone when it
 * does not, which the view then owns and frees. A consumer that writes the view asks for a clone
 * always (`ownedTextureView`). Not a resource slice (ADR-0031): it decodes nothing.
 */

import * as THREE from 'three';
import { applyUvWindow, type UvWindow } from '../../r3f/uvWindow';
import { isLiveTarget, liveTargetCopies, liveTargetCopy } from '../../r3f/liveTargets';
import { windowCell, type WindowCell } from '../../r3f/windowCell';
import { imageSize } from '../formats/image/imagePixels';
import { isHeld } from '../../r3f/useDisposeOnRelease';
import {
  applyTextureFilterState,
  hasMipChain,
  textureFilterMatches,
  type TextureFilterState,
} from './godotTextureFilter';

/** Below this, a repeat or offset is indistinguishable from the one a texture shows. */
const WINDOW_EPSILON = 1e-6;

/** A reader of its own sampled view leaves the base texture unbound. */
export interface TextureDrawOptions {
  readonly drawBase: boolean;
}

/** What a view samples. A field left out states no opinion, so the source's value stands. */
export interface ViewSampler {
  /**
   * The colour space the consumer samples in. Required: only the consumer knows what its sampler
   * reads, whatever the producer tagged.
   */
  colorSpace: THREE.ColorSpace;
  /** Only an authored filter diverges, so a source with no mipmaps does not clone for a filter nobody asked for. */
  filter?: TextureFilterState;
  /** Both axes. A glTF or file-loaded entry arrives clamped (ADR-0044). */
  wrap?: THREE.Wrapping;
  /** The part of the texture the consumer samples. */
  window?: UvWindow;
  /** three's UV channel the consumer samples, `UV2_CHANNEL` for Godot's UV2. Omitted means the first set. */
  channel?: number;
}

/** A texture whose backing changes can apply the authored sampler separately to each backing. */
export const SAMPLE_BACKING = Symbol('sample texture backing');

export interface ChangingTexture extends THREE.Texture {
  readonly maySampleMipChain: boolean;
  [SAMPLE_BACKING](sampler: ViewSampler, onCommit: boolean): THREE.Texture;
}

export function hasChangingBacking(texture: THREE.Texture): texture is ChangingTexture {
  return SAMPLE_BACKING in texture;
}

/**
 * Whether two samplers state the same values, so a consumer that builds one each render keeps its
 * view. No sampler is null or undefined alike.
 */
export function sameViewSampler(
  a: ViewSampler | null | undefined,
  b: ViewSampler | null | undefined
): boolean {
  if (!a || !b) return !a === !b;
  return (
    a.colorSpace === b.colorSpace &&
    a.wrap === b.wrap &&
    (a.channel ?? 0) === (b.channel ?? 0) &&
    sameFilter(a.filter, b.filter) &&
    sameWindow(a.window, b.window)
  );
}

function sameFilter(a: TextureFilterState | undefined, b: TextureFilterState | undefined): boolean {
  if (!a || !b) return a === b;
  return (
    a.magFilter === b.magFilter &&
    a.minFilter === b.minFilter &&
    a.generateMipmaps === b.generateMipmaps &&
    a.anisotropy === b.anisotropy
  );
}

function sameWindow(a: UvWindow | undefined, b: UvWindow | undefined): boolean {
  if (!a || !b) return a === b;
  return (
    a.repeat.x === b.repeat.x &&
    a.repeat.y === b.repeat.y &&
    a.offset.x === b.offset.x &&
    a.offset.y === b.offset.y
  );
}

/**
 * Written only by `clonedView` and `liveCopyView`. A WeakSet, not a texture field, since `Texture.clone()` copies
 * `userData` and a clone of a view would claim a release it never made.
 */
const ownedViews = new WeakSet<THREE.Texture>();

/**
 * Pins `texture.colorSpace` to `colorSpace`. `@react-three/fiber`'s `applyProps` (`events-*.js`, the
 * `colorMaps.includes(key)` branch over `['map', 'emissiveMap', 'sheenColorMap', 'specularColorMap',
 * 'envMap']`) rewrites an 8-bit texture there to `SRGBColorSpace` every commit outside `linear`
 * mode, which no `<Canvas>` sets.
 */
export function pinColorSpace(texture: THREE.Texture, colorSpace: THREE.ColorSpace): THREE.Texture {
  Object.defineProperty(texture, 'colorSpace', {
    get: () => colorSpace,
    set: () => {
      // Discards `@react-three/fiber`'s reassignment. A pin, not a write after the
      // commit, so no effect order can undo it. It covers props the `colorMaps`
      // list does not name too, since that list can grow.
    },
    configurable: true,
    enumerable: true,
  });
  return texture;
}

/** `pinColorSpace` to `NoColorSpace`. */
export function pinNoColorSpace(texture: THREE.Texture): THREE.Texture {
  return pinColorSpace(texture, THREE.NoColorSpace);
}

/**
 * The texture `sampler` samples: `source` when it already carries the state, else one clone that
 * carries every divergence. `useResource` shares one cached texture per path, while Godot keeps this
 * state per material and slot, so a write to the source would let the last consumer win for all.
 * A live target diverges by its sampler alone, and a reader that diverges reads its own copy.
 * `releaseView` frees a clone or a copy, and leaves a source to its loader or its pass.
 */
export function textureView(source: THREE.Texture, sampler: ViewSampler, onCommit = false): THREE.Texture {
  if (hasChangingBacking(source)) {
    const view = applyViewSampler(source[SAMPLE_BACKING](sampler, onCommit), sampler);
    ownedViews.add(view);
    return view;
  }
  if (source.isRenderTargetTexture) {
    return isLiveTarget(source) && samplesDifferently(source, sampler)
      ? liveCopyView(source, sampler)
      : source;
  }
  return diverges(source, sampler) ? clonedView(source, sampler) : source;
}

/**
 * `textureView` that always clones, for a consumer that writes the clone afterwards, as a sprite
 * moves its window to the next frame. The consumer may write any field of a clone, and owns it. A
 * render target comes back as `textureView` gives it, since its pass refills a copy each frame: a
 * consumer states its window in `sampler`, and writes only a view that `viewToRelease` names.
 */
export function ownedTextureView(
  source: THREE.Texture,
  sampler: ViewSampler,
  onCommit = false
): THREE.Texture {
  return hasChangingBacking(source) || source.isRenderTargetTexture
    ? textureView(source, sampler, onCommit)
    : clonedView(source, sampler);
}

/**
 * The texture when a view made it, null when a loader or a producer owns it: a view of a source is
 * that source, and a shared render target belongs to its viewport.
 */
export function viewToRelease(texture: THREE.Texture | null | undefined): THREE.Texture | null {
  return texture && ownedViews.has(texture) ? texture : null;
}

/**
 * Frees the texture of a view: a clone or a copy is disposed, a shared source is left to its owner.
 * A copy another reader still holds stays, and its last holder frees it.
 */
export function releaseView(texture: THREE.Texture | null | undefined): void {
  const view = viewToRelease(texture);
  if (view && !isHeld(view)) view.dispose();
}

function diverges(source: THREE.Texture, sampler: ViewSampler): boolean {
  return source.colorSpace !== sampler.colorSpace || samplesDifferently(source, sampler);
}

/** Whether `sampler` reads `source` through another window, wrap, filter or UV channel. */
function samplesDifferently(source: THREE.Texture, sampler: ViewSampler): boolean {
  return (
    (sampler.wrap !== undefined && (source.wrapS !== sampler.wrap || source.wrapT !== sampler.wrap)) ||
    (sampler.filter !== undefined && !textureFilterMatches(source, sampler.filter)) ||
    source.channel !== (sampler.channel ?? 0) ||
    (sampler.window !== undefined && !showsWindow(source, sampler.window))
  );
}

/**
 * Writes `sampler` onto `texture`, which the caller owns, and answers it. It marks nothing for
 * upload, so a texture still loading uploads when its loader marks it.
 *
 * @canonical Apply a view sampler to a texture the caller owns
 */
export function applyViewSampler(texture: THREE.Texture, sampler: ViewSampler): THREE.Texture {
  if (sampler.window) applyUvWindow(texture, sampler.window);
  if (sampler.wrap !== undefined) texture.wrapS = texture.wrapT = sampler.wrap;
  texture.channel = sampler.channel ?? 0;
  if (sampler.filter) applyTextureFilterState(texture, sampler.filter);
  // Pinned, not assigned: R3F reasserts `SRGBColorSpace` on a `map` every commit.
  return pinColorSpace(texture, sampler.colorSpace);
}

/** One clone, however many reasons. `clone()` shares `source`, so the image bytes are not duplicated. */
function clonedView(source: THREE.Texture, sampler: ViewSampler): THREE.Texture {
  const clone = applyViewSampler(source.clone(), sampler);
  clone.needsUpdate = true;
  ownedViews.add(clone);
  return clone;
}

/**
 * A copy of a live target, filled after each render of the target, shared by every reader that
 * samples it alike, as Godot's readers sample one RID. A reader that windows a cell copies only
 * that cell, so a sprite that steps its frames copies a frame, not the target. The copy keeps the
 * target's tag: the copy's storage, not the tag, decides what a sample decodes, and the tag tells a
 * canvas consumer how the bytes were encoded. Each reader holds the copy, and the last to let go
 * frees it.
 */
function liveCopyView(source: THREE.Texture, sampler: ViewSampler): THREE.Texture {
  const cell = copiedCell(source, sampler);
  const cellSampler = cell ? { ...sampler, window: cell.window } : sampler;
  const shared = liveTargetCopies(source, cell?.layout).find((copy) =>
    samplesAlike(copy, source, cellSampler)
  );
  if (shared) return shared;
  const copy = applyViewSampler(liveTargetCopy(source, cell?.layout), {
    ...cellSampler,
    colorSpace: source.colorSpace as THREE.ColorSpace,
  });
  ownedViews.add(copy);
  return copy;
}

/**
 * The cell of `source` that `sampler`'s window shows, or null to copy the whole. A mip chain reads
 * past any apron, so a sampler that reads one copies the whole.
 */
function copiedCell(source: THREE.Texture, sampler: ViewSampler): WindowCell | null {
  const size = imageSize(source.image);
  if (!sampler.window || !size || readsMipChain(source, sampler)) return null;
  return windowCell(sampler.window, size, isClampedAtEdges(source, sampler));
}

function readsMipChain(source: THREE.Texture, sampler: ViewSampler): boolean {
  return hasMipChain(source) && (sampler.filter?.generateMipmaps ?? true);
}

/** Whether `sampler` clamps `source` at every edge, so a cell's apron stops where the whole's edge does. */
function isClampedAtEdges(source: THREE.Texture, sampler: ViewSampler): boolean {
  const wraps = sampler.wrap === undefined ? [source.wrapS, source.wrapT] : [sampler.wrap];
  return wraps.every((wrap) => wrap === THREE.ClampToEdgeWrapping);
}

/** Whether `copy` samples as `sampler` reads `source`, where a field left out keeps the source's value. */
function samplesAlike(copy: THREE.Texture, source: THREE.Texture, sampler: ViewSampler): boolean {
  const wrap = sampler.wrap ?? source.wrapS;
  const window = sampler.window ?? { repeat: source.repeat, offset: source.offset };
  return (
    copy.wrapS === wrap &&
    copy.wrapT === (sampler.wrap ?? source.wrapT) &&
    (sampler.filter ? textureFilterMatches(copy, sampler.filter) : filtersAlike(copy, source)) &&
    copy.channel === (sampler.channel ?? 0) &&
    showsWindow(copy, window)
  );
}

function filtersAlike(a: THREE.Texture, b: THREE.Texture): boolean {
  return a.magFilter === b.magFilter && a.minFilter === b.minFilter && a.anisotropy === b.anisotropy;
}

function showsWindow(texture: THREE.Texture, { repeat, offset }: UvWindow): boolean {
  return (
    near(texture.repeat.x, repeat.x) &&
    near(texture.repeat.y, repeat.y) &&
    near(texture.offset.x, offset.x) &&
    near(texture.offset.y, offset.y)
  );
}

function near(value: number, target: number): boolean {
  return Math.abs(value - target) < WINDOW_EPSILON;
}
