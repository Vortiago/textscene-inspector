import * as THREE from 'three';
import {
  nextAnimatedFrame,
  stepAnimatedTexture,
  type AnimatedTextureState,
} from '../../../godot/scene/animatedTexture.js';
import { imageSize, imageSizeInto, type ImageSize } from '../../formats/image/imageSize.js';
import { texture2DPlaceholder } from '../texture2DPlaceholder.js';
import { inheritTexelOrigin } from '../texelOrigin.js';
import type { AnimatedTextureSource } from '../texture2d/types.js';
import type { TextureDrawOptions } from '../textureView.js';
import type { AtlasTextureData } from '../atlastexture/types.js';
import { AnimatedTextureCrop } from './crop.js';
import { FrameBindings, TextureProxyViews, type FrameUploads } from './proxy.js';

export interface FrameImage {
  readonly rid: THREE.Texture | null;
  readonly size: ImageSize;
  readonly getImage?: () => THREE.Texture | null;
  readonly imageIdentity?: object | null;
}

export class AnimatedTexturePlayer {
  private readonly bindings = new FrameBindings();
  private readonly views = new TextureProxyViews(this.bindings);
  private readonly atlasViews = new TextureProxyViews(this.bindings);
  readonly proxy = this.views.proxy;
  readonly atlas = this.atlasViews.proxy;
  private readonly snapshots = new WeakMap<object, THREE.Texture | null>();
  private readonly crops = new WeakMap<AtlasTextureData, AnimatedTextureCrop>();
  private readonly heldCrops = new Map<AnimatedTextureCrop, number>();
  private copied: THREE.Texture = texture2DPlaceholder();
  private readonly ridSizeReaders = new Set<(size: ImageSize) => void>();
  private readonly sizeReaders = new Set<(size: ImageSize) => void>();
  private state: AnimatedTextureState | null = null;
  private nextFrame = 0;
  private readonly replaced = new Set<THREE.Texture>();
  private readonly revisions = new Map<THREE.Texture, { version: number; pixels: THREE.Texture }>();
  private readonly ownedRevisions = new Set<THREE.Texture>();
  private readonly frozen = new WeakSet<THREE.Texture>();
  private settledFrames = 0;
  private hasFrameChanges = false;
  private readonly images: (FrameImage | undefined)[] = [];
  private readonly listeners = new Set<() => void>();
  private shown: THREE.Texture = texture2DPlaceholder();
  private started = false;
  ready = false;

  constructor(
    readonly source: AnimatedTextureSource,
    readonly scenePath?: string
  ) {
    this.initializeEmptyFrames();
  }

  private initializeEmptyFrames(): void {
    this.source.references.forEach(({ ref }, index) => {
      if (ref !== undefined) return;
      this.images[index] = { rid: null, size: { width: 1, height: 1 } };
      this.settledFrames++;
    });
    this.ready = this.settledFrames === this.source.frames.length;
  }

  readonly subscribe = (notify: () => void) => {
    this.listeners.add(notify);
    return () => this.listeners.delete(notify);
  };

  get size(): ImageSize {
    return this.images[this.state?.frame ?? this.source.playback.startFrame]?.size ?? { width: 1, height: 1 };
  }

  getImage(): THREE.Texture | null {
    const frame = this.images[this.state?.frame ?? this.source.playback.startFrame];
    return frame?.getImage ? frame.getImage() : (frame?.rid ?? null);
  }

  setImage(index: number, image: FrameImage | undefined): void {
    const previous = this.size;
    const before = this.images[index];

    this.settledFrames += Number(Boolean(image)) - Number(Boolean(before));
    this.images[index] = image;
    if (before?.rid && before.rid !== image?.rid && !this.images.some((entry) => entry?.rid === before.rid)) {
      this.replaced.add(this.revisions.get(before.rid)?.pixels ?? before.rid);
      this.revisions.delete(before.rid);
    }
    if (image) this.publishSize(previous);
    const startImage = this.images[this.source.playback.startFrame];
    this.hasFrameChanges = this.images.some(
      (entry) =>
        entry?.rid !== startImage?.rid ||
        entry?.size.width !== startImage?.size.width ||
        entry?.size.height !== startImage?.size.height ||
        entry?.imageIdentity !== startImage?.imageIdentity
    );
    const count = this.source.frames.length;
    const ready = this.settledFrames === count;
    const start = this.images[this.source.playback.startFrame]?.rid;
    if (!this.state && start) {
      const pixels = this.framePixels(start);
      if (pixels !== this.shown) {
        this.showRid(pixels);
        this.proxy.copy(pixels);
        this.copied = pixels;
        this.atlas.copy(pixels);
      }
    }
    if (this.ready === ready) return;
    this.ready = ready;
    this.listeners.forEach((notify) => notify());
  }

  /** Give edited CPU pixels fresh storage while a sampled view still displays the preceding upload. */
  private framePixels(frame: THREE.Texture): THREE.Texture {
    if (frame.isRenderTargetTexture) return frame;
    const previous = this.revisions.get(frame);
    if (previous?.version === frame.version) return previous.pixels;
    if (previous) this.replaced.add(previous.pixels);
    const pixels = frame instanceof THREE.DataTexture ? new THREE.DataTexture() : new THREE.Texture();
    pixels.copy(frame);
    const image = frame.image as { data?: THREE.TypedArray } | undefined;
    pixels.source = new THREE.TextureSource(image?.data ? { ...image } : frame.image);
    for (const [i, level] of pixels.mipmaps.entries()) {
      if ('data' in level) pixels.mipmaps[i] = { ...level };
    }
    pixels.needsUpdate = true;
    this.ownedRevisions.add(pixels);
    this.revisions.set(frame, { version: frame.version, pixels });
    return pixels;
  }

  /** A decal-atlas rebuild keeps these bytes even if the loader edits them between upload bands. */
  private copyToAtlas(frame: THREE.Texture): void {
    this.copied = frame;
    if (this.frozen.has(frame)) return;
    this.frozen.add(frame);
    const image = frame.image as { data?: THREE.TypedArray } | undefined;
    const data = image?.data;
    if (!image || !data || !ArrayBuffer.isView(data)) return;
    image.data = data.slice();
    for (const level of frame.mipmaps) {
      if ('data' in level) level.data = level.data === data ? image.data : level.data.slice();
    }
    inheritTexelOrigin(frame, data);
  }

  private showRid(rid: THREE.Texture): void {
    const previous = imageSize(this.shown.image);
    this.shown = rid;
    const size = imageSize(rid.image);
    if (size && (size.width !== previous?.width || size.height !== previous.height))
      this.ridSizeReaders.forEach((read) => read(size));
  }

  private publishSize(previous: ImageSize): void {
    const size = this.size;
    if (previous.width !== size.width || previous.height !== size.height)
      this.sizeReaders.forEach((read) => read(size));
  }

  snapshot(owner: object, read: () => THREE.Texture | null): THREE.Texture | null {
    if (!this.snapshots.has(owner)) this.snapshots.set(owner, read()?.clone() ?? null);
    return this.snapshots.get(owner) ?? null;
  }

  crop(atlas: AtlasTextureData): AnimatedTextureCrop {
    let crop = this.crops.get(atlas);
    if (!crop) this.crops.set(atlas, (crop = new AnimatedTextureCrop(atlas, this.shown)));
    return crop;
  }

  retainCrop(crop: AnimatedTextureCrop, options?: TextureDrawOptions): () => void {
    this.crops.set(crop.atlas, crop);
    const releaseBase = options?.drawBase ? crop.holdBase() : undefined;
    this.heldCrops.set(crop, (this.heldCrops.get(crop) ?? 0) + 1);
    return () => {
      releaseBase?.();
      const count = this.heldCrops.get(crop)! - 1;
      if (count) this.heldCrops.set(crop, count);
      else {
        this.heldCrops.delete(crop);
        if (this.crops.get(crop.atlas) === crop) this.crops.delete(crop.atlas);
        crop.release();
      }
    };
  }

  /** The size of the RID shown now, which a reader of the frozen atlas copy still takes. */
  get ridSize(): ImageSize {
    return this.ridSizeInto({ width: 1, height: 1 });
  }

  /** The current frame's RID size in caller-owned storage, including the placeholder before load. */
  ridSizeInto(out: ImageSize): ImageSize {
    if (!imageSizeInto(out, this.shown.image)) {
      out.width = 1;
      out.height = 1;
    }
    return out;
  }

  onRidSize(read: (size: ImageSize) => void): () => void {
    this.ridSizeReaders.add(read);
    read(this.ridSize);
    return () => this.ridSizeReaders.delete(read);
  }

  onSize(read: (size: ImageSize) => void): () => void {
    this.sizeReaders.add(read);
    read(this.size);
    return () => this.sizeReaders.delete(read);
  }

  draw(
    renderer: THREE.WebGLRenderer,
    delta: number,
    loaded: boolean,
    rebuildAtlas: boolean,
    uploads?: FrameUploads
  ): number {
    if (!this.ready) return Infinity;
    const playback = this.source.playback;
    if (loaded) this.started = true;
    if (this.started && (!this.state || (delta > 0 && Number.isFinite(this.nextFrame)))) {
      const previous = this.size;
      this.state = stepAnimatedTexture(playback, this.state, delta);
      this.nextFrame = nextAnimatedFrame(playback, this.state);
      this.publishSize(previous);
    }
    const frame = this.state?.frame ?? playback.startFrame;
    const rid = this.images[frame]?.rid;
    const pixels = rid && this.framePixels(rid);
    if (pixels && pixels !== this.shown) this.showRid(pixels);
    if (rebuildAtlas) this.copyToAtlas(this.shown);
    let ready = this.views.prepare(renderer, this.shown, uploads);
    for (const crop of this.heldCrops.keys()) if (!crop.prepare(renderer, this.shown, uploads)) ready = false;
    if (ready) {
      this.views.publish(renderer, this.shown);
      for (const crop of this.heldCrops.keys()) crop.publish(renderer);
    }
    const atlasReady = this.atlasViews.prepare(renderer, this.copied, uploads, true);
    if (atlasReady) this.atlasViews.publish(renderer, this.copied, true);
    this.releaseReplaced();
    return !ready || !atlasReady ? 0 : this.started && this.hasFrameChanges ? this.nextFrame : Infinity;
  }

  /** Disposes each replaced texture nothing shows. One a frame still uses leaves the set undisposed. */
  private releaseReplaced(): void {
    if (this.replaced.size === 0) return;
    let framesInUse: Set<THREE.Texture> | undefined;
    for (const old of this.replaced) {
      if (old === this.shown || old === this.copied || this.views.shows(old) || this.atlasViews.shows(old))
        continue;
      // eslint-disable-next-line work/no-nested-scan -- `shows` tests a pair, so the held crops have no key to index.
      if (Array.from(this.heldCrops.keys()).some((crop) => crop.shows(old))) continue;
      // Built only past the cheap checks: a texture a view still shows keeps `replaced` full for many frames.
      if ((framesInUse ??= this.framePixelsInUse()).has(old)) {
        this.replaced.delete(old);
        continue;
      }
      this.bindings.forget(old);
      for (const crop of this.heldCrops.keys()) crop.forget(old);
      if (this.ownedRevisions.delete(old)) old.dispose();
      this.replaced.delete(old);
    }
  }

  private framePixelsInUse(): Set<THREE.Texture> {
    const pixels = new Set<THREE.Texture>();
    for (const image of this.images) {
      if (image?.rid) pixels.add(this.revisions.get(image.rid)?.pixels ?? image.rid);
    }
    return pixels;
  }

  resetRenderer(): void {
    for (const crop of this.heldCrops.keys()) crop.resetRenderer();
    this.views.reset();
    this.atlasViews.reset();
    this.bindings.release();
  }

  release(): void {
    this.resetRenderer();
    this.views.clearPixels();
    this.atlasViews.clearPixels();
    this.state = null;
    this.nextFrame = 0;
    this.shown = this.copied = texture2DPlaceholder();
    this.replaced.clear();
    this.revisions.clear();
    for (const revision of this.ownedRevisions) revision.dispose();
    this.ownedRevisions.clear();
    this.images.length = 0;
    this.settledFrames = 0;
    this.started = false;
    this.hasFrameChanges = false;
    this.initializeEmptyFrames();
  }
}
