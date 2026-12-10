import type * as THREE from 'three';
import { pinProceduralTexture, unpinProceduralTexture } from '../proceduralTextureCache.js';
import { resolveAtlasTexture } from '../atlastexture/resolveAtlasTexture.js';
import type { AtlasTextureData } from '../atlastexture/types.js';
import { atlasTextureLayout } from '../atlastexture/decode.js';
import { imageSize } from '../../formats/image/imagePixels.js';
import { FrameBindings, TextureProxyViews, type FrameUploads } from './proxy.js';

/** Keep the requested crop and every crop still displayed during a banded upload. */
export class AnimatedTextureCrop {
  private readonly bindings = new FrameBindings();
  private readonly views = new TextureProxyViews(this.bindings, () => this.release());
  private readonly hasArea: boolean;
  private readonly watched = new Map<THREE.Texture, { texture: THREE.Texture; release: () => void }>();
  private sheet?: THREE.Texture;
  private sheetSize?: ReturnType<typeof imageSize>;
  private readonly pins = new Map<THREE.Texture, string>();
  private result: ReturnType<typeof resolveAtlasTexture> = null;

  constructor(
    readonly atlas: AtlasTextureData,
    sheet: THREE.Texture
  ) {
    const layout = atlasTextureLayout(atlas, imageSize(sheet.image) ?? null);
    this.hasArea = layout !== null;
    if (layout) {
      this.views.proxy.copy(sheet);
      this.views.proxy.keepSizeOnly(layout);
    }
  }

  get texture(): THREE.Texture | null {
    return this.hasArea ? this.views.proxy : null;
  }

  holdBase(): () => void {
    return this.views.proxy.hold();
  }

  private read(sheet: THREE.Texture): void {
    this.sheet = sheet;
    const size = imageSize(sheet.image);
    this.sheetSize = size;
    const layout = size && atlasTextureLayout(this.atlas, size);
    const whole =
      layout &&
      layout.width === size.width &&
      layout.height === size.height &&
      layout.source.width === size.width &&
      layout.source.height === size.height &&
      layout.source.x === 0 &&
      layout.source.y === 0 &&
      layout.dest.x === 0 &&
      layout.dest.y === 0;
    this.result = whole ? { texture: sheet, key: null } : resolveAtlasTexture(this.atlas, sheet);
  }

  prepare(renderer: THREE.WebGLRenderer, sheet: THREE.Texture, uploads?: FrameUploads): boolean {
    // A RID or sprite-sheet reader keeps the cell layout but never samples a crop.
    if (!this.views.hasReaders) return true;
    if (this.sheet !== sheet) {
      this.read(sheet);
      this.releaseOtherPins();
    }
    if (!this.result) return true;
    const { key, texture } = this.result;
    if (key && !this.pins.has(texture)) {
      pinProceduralTexture(key);
      this.pins.set(texture, key);
    }
    if (key && !this.watched.has(sheet)) {
      const release = () => {
        texture.removeEventListener('dispose', release);
        this.bindings.forget(texture);
        this.watched.delete(sheet);
      };
      texture.addEventListener('dispose', release);
      this.watched.set(sheet, { texture, release });
    }
    return this.views.prepare(renderer, texture, uploads);
  }

  publish(renderer: THREE.WebGLRenderer): void {
    if (!this.result || !this.views.hasReaders) return;
    const { texture } = this.result;
    this.views.publish(renderer, texture, false, this.sheetSize);
    this.releaseOtherPins();
  }

  private releaseOtherPins(): void {
    const requested = this.result?.texture;
    if (this.pins.size === 1 && requested && this.pins.has(requested)) return;
    for (const [previous, pin] of this.pins) {
      if (previous === requested || this.views.shows(previous)) continue;
      this.pins.delete(previous);
      unpinProceduralTexture(pin);
    }
  }

  resetRenderer(): void {
    this.views.reset();
    this.bindings.release();
  }

  shows(sheet: THREE.Texture): boolean {
    return this.views.shows(this.watched.get(sheet)?.texture ?? sheet);
  }

  forget(sheet: THREE.Texture): void {
    this.watched.get(sheet)?.release();
    this.bindings.forget(sheet);
  }

  release(): void {
    this.resetRenderer();
    for (const pin of this.pins.values()) unpinProceduralTexture(pin);
    this.pins.clear();
    this.sheet = undefined;
    this.result = null;
    this.views.proxy.keepSizeOnly();
    for (const { release } of this.watched.values()) release();
  }
}
