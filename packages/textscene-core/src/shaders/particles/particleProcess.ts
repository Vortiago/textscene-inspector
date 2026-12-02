import * as THREE from 'three';
import { COMPUTE_ATLAS_SIZE } from '../template/compute/scatterPasses.js';
import type { ComputeDraw } from '../template/compute/emitComputePass.js';
import { COMPUTE_TEXEL, type ElementTarget } from '../template/compute/elementPasses.js';
import { ROW_TEXELS, TEXEL_WORDS } from '../template/rowStore.js';
import { drawPassMesh } from '../sky/radiance/octmapPasses.js';
import type { TranspiledParticles } from './transpileParticles.js';

/** Godot's `ParticlesFrameParams` of one step (`particles_storage.h:181`), by its member names. */
export type ParticleFrame = {
  readonly emitting: boolean;
  readonly system_phase: number;
  readonly prev_system_phase: number;
  readonly cycle: number;
  readonly explosiveness: number;
  readonly randomness: number;
  readonly time: number;
  readonly delta: number;
  readonly frame: number;
  readonly amount_ratio: number;
  readonly random_seed: number;
  /** Column-major, as `store_transform` writes it. */
  readonly emission_transform: readonly number[];
  readonly emitter_velocity: readonly [number, number, number];
  readonly interp_to_end: number;
};

/** The push constants of one dispatch, apart from the sub-emitter's (`particles_storage.cpp:1125`). */
export interface ParticlePush {
  readonly lifetime: number;
  readonly clear: boolean;
  readonly total_particles: number;
  readonly use_fractional_delta: boolean;
}

/** The particles of one emitter, held on the GPU from step to step in two row textures in turn. */
export class ParticleProcess {
  private current: THREE.WebGLRenderTarget;
  private next: THREE.WebGLRenderTarget;
  private readonly element: ElementTarget;

  constructor(
    private readonly particles: TranspiledParticles,
    private readonly amount: number
  ) {
    this.element = particles.element;
    const rows = particleRows(this.element, amount);
    this.current = rowTarget(rows);
    this.next = rowTarget(rows);
  }

  /** One dispatch of the process shader over every particle, as `_particles_process` runs it. */
  step(renderer: THREE.WebGLRenderer, frame: ParticleFrame, push: ParticlePush): void {
    const frameWords = this.particles.frameWords(frame);
    // A target three has not drawn into has no storage yet, and three would bind it as a plain texture.
    for (const target of [this.current, this.next]) renderer.initRenderTarget(target);
    renderer.copyTextureToTexture(this.current.texture, this.next.texture);
    const { autoClear } = renderer;
    // The caller's target comes back: `dispose` frees these targets, and the canvas draws next.
    const previousTarget = renderer.getRenderTarget();
    // Each draw writes one texel of every particle over the copy, so none clears it.
    renderer.autoClear = false;
    const { draw } = this.particles;
    this.bindRows(draw);
    draw.buffers.get('frame_history')?.write(frameWords);
    setPush(draw, push);
    draw.dispatch!([this.amount, 1, 1]);
    const texel = draw.uniforms.get(COMPUTE_TEXEL) as { value: number };
    try {
      for (texel.value = 0; texel.value < this.element.texels; texel.value += 1)
        drawPassMesh(renderer, draw.mesh, this.next);
    } finally {
      renderer.autoClear = autoClear;
      renderer.setRenderTarget(previousTarget);
    }
    [this.current, this.next] = [this.next, this.current];
  }

  // Bound each step, as two processes of one shader share its draw.
  private bindRows(draw: ComputeDraw): void {
    draw.buffers
      .get(this.element.buffer)!
      .readEachDraw(() => this.current.texture as unknown as THREE.DataTexture);
    (draw.uniforms.get(COMPUTE_ATLAS_SIZE) as { value: THREE.Vector2 }).value.set(
      ROW_TEXELS,
      this.current.height
    );
  }

  /** The words of every particle, as the buffer `particles.data` holds them. */
  read(renderer: THREE.WebGLRenderer): Uint32Array {
    const texels = this.texels();
    renderer.readRenderTargetPixels(this.current, 0, 0, this.current.width, this.current.height, texels);
    return this.particleWords(texels);
  }

  /** `read` once the GPU has run every step, without holding the main thread while it does. */
  async readAsync(renderer: THREE.WebGLRenderer): Promise<Uint32Array> {
    const texels = this.texels();
    const { width, height } = this.current;
    await renderer.readRenderTargetPixelsAsync(this.current, 0, 0, width, height, texels);
    return this.particleWords(texels);
  }

  private texels(): Uint32Array {
    return new Uint32Array(this.current.width * this.current.height * TEXEL_WORDS);
  }

  private particleWords(texels: Uint32Array): Uint32Array {
    const first = this.element.firstTexel * TEXEL_WORDS;
    return texels.subarray(first, first + this.amount * this.element.texels * TEXEL_WORDS);
  }

  dispose(): void {
    this.current.dispose();
    this.next.dispose();
  }
}

/** The rows of the row texture that holds `amount` particles. */
export function particleRows(element: ElementTarget, amount: number): number {
  return Math.max(1, Math.ceil((element.firstTexel + amount * element.texels) / ROW_TEXELS));
}

/** A row texture of `rows` rows of four 32-bit words a texel, which a point pass draws into. */
function rowTarget(rows: number): THREE.WebGLRenderTarget {
  const target = new THREE.WebGLRenderTarget(ROW_TEXELS, rows, {
    type: THREE.UnsignedIntType,
    format: THREE.RGBAIntegerFormat,
    depthBuffer: false,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });
  target.texture.internalFormat = 'RGBA32UI';
  return target;
}

function setPush(draw: ComputeDraw, push: ParticlePush): void {
  // No trail: one section and no trail pass (`particles_storage.cpp:1128`, `:1131`).
  const values: Record<string, number | boolean> = { ...push, trail_size: 1, trail_pass: false };
  for (const [name, value] of Object.entries(values)) {
    // A member that no reachable statement reads has no uniform.
    const uniform = draw.uniforms.get(`params.${name}`) as { value: unknown } | undefined;
    if (uniform) uniform.value = value;
  }
}
