import { Texture, TextureSource, type ColorSpace } from 'three';
import {
  hasChangingBacking,
  SAMPLE_BACKING,
  type BackingSampler,
  type ChangingTexture,
} from './changingBacking.js';

interface Follower {
  readonly source: Texture;
  version: number;
}

/** Written only by `followingCopy` and its holders: each copy's texture and the version it last read. */
// eslint-disable-next-line no-restricted-syntax -- a registry that `TextureCopies` writes and frees, not a cache.
const FOLLOWERS = new WeakMap<Texture, Follower>();

/**
 * A texture that is no copy stays as it is.
 * @perFrame
 */
export function followSource(copy: Texture): void {
  const follower = FOLLOWERS.get(copy);
  if (follower === undefined || follower.version === follower.source.version) return;
  follower.version = follower.source.version;
  // three allocates a texture's storage once, so a new size takes new storage.
  if (!sameSize(copy.image as Sized, follower.source.image as Sized)) copy.dispose();
  copy.image = follower.source.image;
  copy.mipmaps = follower.source.mipmaps;
  copy.needsUpdate = true;
}

type Sized = { readonly width?: number; readonly height?: number } | null | undefined;

const sameSize = (a: Sized, b: Sized) => a?.width === b?.width && a?.height === b?.height;

/** A copy of `source` that `configure` sets up, following the source before the first draw of a render. */
function followingCopy(source: Texture, configure: (copy: Texture) => void): Texture {
  const copy = cloneOf(source);
  configure(copy);
  copy.needsUpdate = true;
  FOLLOWERS.set(copy, { source, version: source.version });
  return copy;
}

/** Its own `TextureSource`: three keeps one upload version per source (`WebGLTextures.js:976`). */
function cloneOf(source: Texture): Texture {
  // Texture's own clone: a shared texture clones to itself (`sharedTexture`), and this copy needs its own.
  const copy = Texture.prototype.clone.call(source);
  copy.source = new TextureSource(source.image);
  return copy;
}

/** A copy of a render target's texture that its pass refills, and the release that frees it. */
export interface TargetCopy {
  readonly copy: Texture;
  readonly release: () => void;
}

/** Null for a target no pass redraws. `configure` runs before the first fill, as three sets it once. */
export type TargetCopier = (source: Texture, configure: (copy: Texture) => void) => TargetCopy | null;

/** Written only by `installTargetCopies`, by the host that redraws render targets. */
let copyTarget: TargetCopier | null = null;

/** A render target's texture has no image a clone could upload, so the host that draws it copies it. */
export function installTargetCopies(copier: TargetCopier): void {
  copyTarget = copier;
}

/** One holder's copies of material textures, shared with every holder of the same `key`. */
export class TextureCopies {
  /** Written only by `copyOf` and `free`: the copy of each material texture that a node may bind. */
  private readonly held = new Map<Texture, Held>();

  /** `key` names what `configure` does: holders of one key share each copy. */
  constructor(
    private readonly key: string,
    private readonly configure: (copy: Texture, source: Texture) => void
  ) {}

  copyOf(source: Texture): Texture {
    const held = this.held.get(source);
    if (held) return held.copy;
    // Looked up at each hold: a key's set drops once it holds nothing, and a later holder makes another.
    const shared = sharedCopiesOf(this.key, this.configure);
    const copy = shared.hold(source);
    const onDispose = () => this.free(source);
    source.addEventListener('dispose', onDispose);
    this.held.set(source, { copy, shared, onDispose });
    return copy;
  }

  /** three keeps a copy on the GPU until its last holder lets it go. */
  release(bound: Iterable<Texture>): void {
    const kept = new Set(bound);
    for (const [source, { copy }] of this.held) if (!kept.has(copy)) this.free(source);
  }

  private free(source: Texture): void {
    const { shared, onDispose } = this.held.get(source)!;
    source.removeEventListener('dispose', onDispose);
    this.held.delete(source);
    releaseShared(this.key, shared, source);
  }
}

interface Held {
  readonly copy: Texture;
  readonly shared: SharedCopies;
  readonly onDispose: () => void;
}

/** One shared copy per texture, freed with its last holder: an atlas disposes itself to resize. */
export class SharedCopies {
  /** Written only by `hold` and `release`: each texture's copy, its release and its holders. */
  private readonly held = new Map<Texture, TargetCopy & { holders: number }>();

  constructor(private readonly configure: (copy: Texture, source: Texture) => void) {}

  hold(source: Texture): Texture {
    let held = this.held.get(source);
    if (!held) this.held.set(source, (held = { ...this.made(source), holders: 0 }));
    held.holders++;
    return held.copy;
  }

  /** True when this release freed the last copy, so the owner can drop this set. */
  release(source: Texture): boolean {
    const held = this.held.get(source);
    if (!held) throw new Error('expected a held texture to release, got one no holder holds');
    if (--held.holders > 0) return false;
    this.held.delete(source);
    FOLLOWERS.delete(held.copy);
    held.release();
    return this.held.size === 0;
  }

  private made(source: Texture): TargetCopy {
    const configure = (copy: Texture) => this.configure(copy, source);
    const target = source.isRenderTargetTexture ? copyTarget?.(source, configure) : null;
    if (target) return target;
    if (hasChangingBacking(source)) return backingView(source, configure);
    const copy = followingCopy(source, configure);
    return { copy, release: () => copy.dispose() };
  }
}

/** A changing texture shows each backing in a view's own slot, so a clone of it would show none. */
function backingView(source: ChangingTexture, configure: (copy: Texture) => void): TargetCopy {
  const view = source[SAMPLE_BACKING](samplerConfiguredBy(configure, source), false);
  configure(view);
  return { copy: view, release: () => view.dispose() };
}

/** The sampler state `configure` writes, read off a texture that never uploads. */
function samplerConfiguredBy(configure: (copy: Texture) => void, source: Texture): BackingSampler {
  const scratch = new Texture().copy(source);
  configure(scratch);
  const { magFilter, minFilter, generateMipmaps, anisotropy } = scratch;
  return {
    colorSpace: scratch.colorSpace as ColorSpace,
    wrap: scratch.wrapS,
    filter: { magFilter, minFilter, generateMipmaps, anisotropy },
  };
}

/** Written by `sharedCopiesOf`, and cleared of a key by the release that frees its last copy. */
const sharedCopies = new Map<string, SharedCopies>();

/** The copies every holder of `key` shares: one GL texture a source and sampler state, as Godot keeps. */
export function sharedCopiesOf(
  key: string,
  configure: (copy: Texture, source: Texture) => void
): SharedCopies {
  let copies = sharedCopies.get(key);
  if (!copies) sharedCopies.set(key, (copies = new SharedCopies(configure)));
  return copies;
}

/** Lets `source`'s copy in `copies` go, and drops the key once it holds none. */
export function releaseShared(key: string, copies: SharedCopies, source: Texture): void {
  if (copies.release(source) && sharedCopies.get(key) === copies) sharedCopies.delete(key);
}
