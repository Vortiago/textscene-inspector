import * as THREE from 'three';
import type { Rect2 } from '../../../godot/math/rect2.js';
import { handleOf, leaveSlot, showInSlot } from '../../../r3f/sharedTexture.js';
import { applyUvWindow, FULL_UV_WINDOW, regionUvWindow } from '../../../r3f/uvWindow.js';
import { imageSize, type ImageSize } from '../../formats/image/imagePixels.js';
import { viewToRelease, sameViewSampler, textureView, type ViewSampler } from '../textureView.js';
import { SAMPLE_BACKING } from '../../../shaders/uniforms/changingBacking.js';
import { texture2DPlaceholder } from '../texture2DPlaceholder.js';

import type { TiledUploads } from '../../../r3f/tiledUpload/TiledUploadContext.js';
import type { TiledUpload } from '../../../r3f/tiledUpload/TiledUploadQueue.js';
import type { ViewWork } from '../../viewWork.js';
import { sourceColorSpace } from '../sourceColorSpace.js';

export interface FrameUploads {
  queue: TiledUploads;
  work: ViewWork | null;
}

class BoundSampler {
  private upload?: TiledUpload;
  private tiled = false;
  private readonly ownsView: boolean;
  readonly texture: THREE.Texture;

  constructor(frame: THREE.Texture, sampler?: ViewSampler) {
    const colorSpace =
      sampler?.colorSpace === THREE.SRGBColorSpace ? sourceColorSpace(frame) : sampler?.colorSpace;
    this.texture =
      sampler && colorSpace !== undefined ? textureView(frame, { ...sampler, colorSpace }) : frame;
    this.ownsView = this.texture !== frame;
    this.texture.addEventListener('dispose', this.cancel);
  }

  private readonly cancel = () => {
    this.upload?.cancel();
    this.upload = undefined;
    this.tiled = false;
  };

  prepare(renderer: THREE.WebGLRenderer, uploads?: FrameUploads): boolean {
    if (this.upload) return false;
    const resident = handleOf(renderer, this.texture).__webglTexture !== undefined;
    if (this.tiled && resident) return true;
    if (uploads?.queue.needsTiling(this.texture)) {
      const upload = uploads.queue.enqueue(this.texture);
      this.upload = upload;
      const end = uploads.work?.textures.begin();
      void upload.done.then((ready) => {
        end?.();
        if (this.upload !== upload) return;
        this.upload = undefined;
        this.tiled = ready;
      });
      return false;
    }
    if (!resident) renderer.initTexture(this.texture);
    return true;
  }

  release(): void {
    this.cancel();
    this.texture.removeEventListener('dispose', this.cancel);
    if (this.ownsView) viewToRelease(this.texture)?.dispose();
  }
}

class SamplerFrames {
  private readonly frames = new Map<THREE.Texture, BoundSampler>();
  users = 0;

  constructor(readonly sampler?: ViewSampler) {}

  binding(frame: THREE.Texture): BoundSampler {
    let binding = this.frames.get(frame);
    if (!binding) this.frames.set(frame, (binding = new BoundSampler(frame, this.sampler)));
    return binding;
  }

  forget(frame: THREE.Texture): void {
    this.frames.get(frame)?.release();
    this.frames.delete(frame);
  }

  reset(): void {
    for (const binding of this.frames.values()) binding.release();
    this.frames.clear();
  }
}

export class FrameBindings {
  private readonly samplers = new Set<SamplerFrames>();

  hold(request?: ViewSampler): SamplerFrames {
    // UVs are written on the stable view. Only filtering, wrapping and colour space need GPU storage.
    const sampler = request && { colorSpace: request.colorSpace, wrap: request.wrap, filter: request.filter };
    let frames = [...this.samplers].find((entry) => sameViewSampler(entry.sampler, sampler));
    if (!frames) this.samplers.add((frames = new SamplerFrames(sampler)));
    frames.users++;
    return frames;
  }

  releaseSampler(frames: SamplerFrames): void {
    if (--frames.users) return;
    frames.reset();
    this.samplers.delete(frames);
  }

  forget(frame: THREE.Texture): void {
    for (const sampler of this.samplers) sampler.forget(frame);
  }

  release(): void {
    for (const sampler of this.samplers) sampler.reset();
  }
}

export class TextureProxyViews {
  private readonly views = new Map<AnimatedTextureProxy, SamplerFrames>();
  private readonly pending = new Set<AnimatedTextureProxy>();
  private renderer?: THREE.WebGLRenderer;
  private frame?: THREE.Texture;
  private version = -1;
  private acceptedVersion = -1;
  accepted?: THREE.Texture;
  readonly proxy: AnimatedTextureProxy;

  constructor(
    private readonly bindings: FrameBindings,
    private readonly onEmpty?: () => void
  ) {
    this.proxy = new AnimatedTextureProxy(this, texture2DPlaceholder());
  }

  get hasReaders(): boolean {
    return this.views.size > 0;
  }

  shows(frame: THREE.Texture): boolean {
    for (const view of this.views.keys()) if (view.shows(frame)) return true;
    return false;
  }

  add(view: AnimatedTextureProxy): void {
    this.views.set(view, this.bindings.hold(view.request));
    this.pending.add(view);
  }

  refresh(view: AnimatedTextureProxy): void {
    // A loader may already have removed the backing handle in its own dispose listener.
    if (this.renderer) delete handleOf(this.renderer, view).__webglTexture;
    this.pending.add(view);
  }

  remove(view: AnimatedTextureProxy): void {
    const frames = this.views.get(view);
    if (!frames) return;
    if (this.renderer) view.detach(this.renderer);
    this.views.delete(view);
    this.pending.delete(view);
    this.bindings.releaseSampler(frames);
    if (!this.views.size) this.onEmpty?.();
  }

  prepare(
    renderer: THREE.WebGLRenderer,
    frame: THREE.Texture,
    uploads?: FrameUploads,
    stamp = false
  ): boolean {
    const changed = this.renderer !== renderer || this.frame !== frame || this.version !== frame.version;
    // An atlas reads the accepted RID on a rebuild, even while a sampled view is uploading.
    if (this.accepted !== frame || this.acceptedVersion !== frame.version) {
      if (stamp && this.accepted) this.proxy.version++;
      this.accepted = frame;
      this.acceptedVersion = frame.version;
      if (!this.views.has(this.proxy)) this.proxy.showPixels(frame, false);
    }
    const views = changed ? this.views.keys() : this.pending;
    let ready = true;
    for (const view of views) {
      if (this.views.get(view)!.binding(frame).prepare(renderer, uploads)) continue;
      handleOf(renderer, view).__version = view.version;
      ready = false;
    }
    return ready;
  }

  publish(renderer: THREE.WebGLRenderer, frame: THREE.Texture, stamp = false, sheetSize?: ImageSize): void {
    const changed = this.renderer !== renderer || this.frame !== frame || this.version !== frame.version;
    const views = changed ? this.views.keys() : this.pending;
    for (const view of views) {
      const binding = this.views.get(view)!.binding(frame);
      view.show(renderer, frame, binding.texture, stamp && view !== this.proxy, sheetSize);
    }
    this.pending.clear();
    this.renderer = renderer;
    this.frame = frame;
    this.version = frame.version;
  }

  reset(): void {
    if (this.renderer) for (const view of this.views.keys()) view.detach(this.renderer);
    this.renderer = undefined;
    this.frame = undefined;
  }

  /** The accepted image survives GPU context loss and leaves with its last reader. */
  clearPixels(): void {
    this.accepted = undefined;
    this.proxy.keepSizeOnly();
  }
}

export class AnimatedTextureProxy extends THREE.Texture {
  private bound?: THREE.Texture;
  private changed?: Set<() => void>;
  private readonly refresh = () => {
    this.views.refresh(this);
    this.bound?.removeEventListener('dispose', this.refresh);
    this.bound = undefined;
    this.notifyDraw();
  };

  get hasBacking(): boolean {
    return this.bound !== undefined;
  }

  /** The sky bake listens for a new texture or loss of its GPU storage. */
  readonly onDraw = (read: () => void): (() => void) => {
    (this.changed ??= new Set()).add(read);
    return () => this.changed?.delete(read);
  };

  private notifyDraw(): void {
    this.changed?.forEach((read) => read());
  }
  private rect?: Rect2;
  private holders = 0;
  private pixels?: THREE.Texture;
  private pixelVersion = -1;
  displayedSheetSize?: ImageSize;

  constructor(
    private readonly views: TextureProxyViews,
    frame: THREE.Texture,
    readonly request?: ViewSampler
  ) {
    super();
    this.copy(frame);
  }

  override copy(frame: THREE.Texture): this {
    super.copy(frame);
    // Each frame reports its own source_color format when its backing sampler is built.
    this.userData = {};
    return this;
  }

  override clone(): this {
    const clone = new AnimatedTextureProxy(this.views, this, this.request);
    clone.hold();
    return clone as this;
  }

  [SAMPLE_BACKING](sampler: ViewSampler, onCommit: boolean): THREE.Texture {
    const view = new AnimatedTextureProxy(this.views, this, { ...this.request, ...sampler });
    if (!onCommit) view.hold();
    return view;
  }

  hold(): () => void {
    if (this.holders++ === 0) this.views.add(this);
    return () => {
      if (--this.holders === 0) this.views.remove(this);
    };
  }

  override set needsUpdate(_value: boolean) {}

  get currentPixels(): THREE.Texture | undefined {
    return this.pixels;
  }

  /** The CPU atlas copies the accepted RID while a sampled backing can still be uploading. */
  get pixelsForAtlas(): THREE.Texture | undefined {
    return this === this.views.proxy ? (this.views.accepted ?? this.pixels) : this.pixels;
  }

  get maySampleMipChain(): boolean {
    return this.request?.filter?.generateMipmaps ?? true;
  }

  shows(frame: THREE.Texture): boolean {
    return this.bound !== undefined && this.pixels === frame;
  }

  setPixelRect(rect: Rect2 | undefined): void {
    if (!rect && this.rect) applyUvWindow(this, this.request?.window ?? FULL_UV_WINDOW);
    this.rect = rect;
    this.applyPixelRect();
  }

  private applyPixelRect(): void {
    const size = this.rect && imageSize(this.image);
    if (this.rect && size) applyUvWindow(this, regionUvWindow(this.rect, { x: size.width, y: size.height }));
  }

  show(
    renderer: THREE.WebGLRenderer,
    frame: THREE.Texture,
    binding: THREE.Texture,
    stamp: boolean,
    sheetSize?: ImageSize
  ): void {
    const changed = this.bound !== binding || this.pixels !== frame || this.pixelVersion !== frame.version;
    this.displayedSheetSize = sheetSize;
    this.showPixels(frame, stamp);
    showInSlot(renderer, this, binding);
    handleOf(renderer, this).__version = this.version;
    if (this.bound !== binding) {
      this.bound?.removeEventListener('dispose', this.refresh);
      binding.addEventListener('dispose', this.refresh);
      this.bound = binding;
    }
    if (changed) this.notifyDraw();
  }

  keepSizeOnly(size = imageSize(this.image)): void {
    this.pixels = undefined;
    this.pixelVersion = -1;
    this.mipmaps = [];
    this.source = new THREE.TextureSource(size ? { width: size.width, height: size.height } : null);
  }

  showPixels(frame: THREE.Texture, stamp: boolean): void {
    if (this.pixels === frame && this.pixelVersion === frame.version) return;
    if (stamp && this.pixels) this.version++;
    this.pixels = frame;
    this.pixelVersion = frame.version;
    this.source = frame.source;
    this.format = frame.format;
    this.type = frame.type;
    this.flipY = frame.flipY;
    this.applyPixelRect();
  }

  detach(renderer: THREE.WebGLRenderer): void {
    if (this.bound) {
      this.bound.removeEventListener('dispose', this.refresh);
      leaveSlot(renderer, this, this.bound);
    }
    this.bound = undefined;
    this.notifyDraw();
  }

  override dispose(): void {
    this.views.remove(this);
    super.dispose();
  }
}
