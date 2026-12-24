import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import type { TextureProperties } from '../../shaders/uniforms/textureProperties.js';
import type { JobDelivery } from '../../workers/jobTrace.js';
import type { JobView } from './jobRecorder.js';
import { recordSpatialSources } from './jobSpatial.js';

interface Storage {
  use: JobDelivery | null;
  binding?: number;
}

export class JobUploads {
  readonly surface = recordSpatialSources;
  private readonly storage = perObject((_texture: WebGLTexture): Storage => ({ use: null }));
  private bound: Storage | null = null;
  private drawing = false;
  private readonly slots: (Storage | null)[] = [];
  private readonly owners: JobDelivery[] = [];
  private readonly sources: JobDelivery['frameSource'][] = [];
  private readonly atlases: (TextureProperties | undefined)[] = [];
  private atlasCount = 0;
  private atlasObjectId = -1;
  private atlasMaterialId = -1;
  private binding = 0;
  private objectId = -1;
  private materialId = -1;
  private version = -1;
  private count = 0;
  private calls = 0;

  constructor(private readonly view: JobView) {}

  now(): number {
    return this.view.recorder.clock.now();
  }

  bind(renderer: THREE.WebGLRenderer): () => void {
    let release = this.bindState(renderer);
    // Three replaces renderer.state on restoration, while the canvas and WebGL context survive.
    const restore = () => {
      release();
      release = this.bindState(renderer);
    };
    renderer.domElement.addEventListener('webglcontextrestored', restore);
    return () => {
      renderer.domElement.removeEventListener('webglcontextrestored', restore);
      release();
    };
  }

  private bindState(renderer: THREE.WebGLRenderer): () => void {
    const { state } = renderer;
    const gl = renderer.getContext();
    const bind = state.bindTexture;
    const useProgram = state.useProgram;
    const trackProgram: typeof useProgram = (program) => {
      const changed = useProgram.call(state, program);
      if (changed) this.clearBindings();
      return changed;
    };
    const tracking: typeof bind = (target, texture, slot) => {
      bind.call(state, target, texture, slot);
      this.bound = texture ? this.storage(texture) : null;
      if (slot === undefined) return;
      const unit = slot - gl.TEXTURE0;
      // An upload outside a draw can overwrite a sampler but never adds one.
      if (this.drawing) {
        this.slots[unit] = this.bound;
        this.count = Math.max(this.count, unit + 1);
      } else if (unit < this.count && this.slots[unit] !== this.bound) this.slots[unit] = null;
    };
    state.bindTexture = tracking;
    state.useProgram = trackProgram;
    return () => {
      if (state.bindTexture === tracking) state.bindTexture = bind;
      if (state.useProgram === trackProgram) state.useProgram = useProgram;
      this.bound = null;
      this.drawing = false;
      this.slots.length = this.count = 0;
      this.owners.length = 0;
      this.beginFrame();
    };
  }

  beginFrame(): void {
    this.clearAtlases();
    this.clearBindings();
  }

  /** @perFrame */
  private clearBindings(): void {
    for (let i = 0; i < this.count; i++) this.slots[i] = null;
    this.count = 0;
    this.binding++;
  }

  begin(calls: number, object: THREE.Object3D, material: THREE.Material): void {
    this.drawing = true;
    this.calls = calls;
    // Three reuses the uniforms of consecutive draws of the same material (WebGLRenderer.js:2760).
    if (this.materialId !== material.id || this.version !== material.version) this.clearBindings();
    this.objectId = object.id;
    this.materialId = material.id;
    this.version = material.version;
  }

  // Three updates cached programs before renderBufferDirect and new programs inside it.
  /** @perFrame */
  atlasDraw(object: THREE.Object3D, material: THREE.Material): void {
    this.clearAtlases();
    this.atlasObjectId = object.id;
    this.atlasMaterialId = material.id;
  }

  /** @perFrame */
  private clearAtlases(): void {
    for (let i = 0; i < this.atlasCount; i++) this.atlases[i] = undefined;
    this.atlasCount = 0;
    this.atlasObjectId = this.atlasMaterialId = -1;
  }

  /** @perFrame */
  source(placement: object | null | undefined): JobDelivery | undefined {
    const owner = placement && this.view.atlasSource(placement);
    return owner?.firstFrame === null ? owner : undefined;
  }

  /** @perFrame */
  include(
    owner: JobDelivery | undefined,
    atlas: TextureProperties,
    source: NonNullable<JobDelivery['frameSource']>
  ): void {
    if (!owner) return;
    const i = this.atlasCount++;
    this.owners[i] = owner;
    this.sources[i] = source;
    this.atlases[i] = atlas;
  }

  end(calls: number, replayed: boolean): void {
    const submitted = this.drawing && (replayed || calls > this.calls);
    this.drawing = false;
    const matching = this.objectId === this.atlasObjectId && this.materialId === this.atlasMaterialId;
    if (this.count || !matching) this.binding++;
    for (let i = 0; i < this.count; i++) {
      const storage = this.slots[i];
      if (storage) {
        storage.binding = this.binding;
        if (storage.use && submitted) this.view.sample(storage.use);
      }
      // A zero-instance draw can bind the next draw's samplers without submitting any vertices.
      if (submitted) this.slots[i] = null;
    }
    if (submitted) this.count = 0;
    // An unshaded template can declare the atlas while its active program samples none.
    if (submitted && matching) {
      for (let i = 0; i < this.atlasCount; i++) {
        const handle = this.atlases[i]?.__webglTexture;
        if (handle && this.storage(handle).binding === this.binding)
          this.view.sample(this.owners[i]!, this.sources[i]);
      }
    }
    this.clearAtlases();
  }

  submit(source: unknown, texels: number, start: number, end: number): void {
    if (!this.bound) return;
    if (!ArrayBuffer.isView(source)) {
      this.bound.use = null;
      return;
    }
    const trace = this.view.recorder.source(source.buffer);
    const channels = trace?.record.kind === 'noise-texture-3d' ? 1 : 4;
    const bytes = texels * channels * (source instanceof Uint16Array ? 2 : 1);
    this.bound.use = trace ? this.view.upload(source.buffer, bytes, start, end) : null;
  }
}
