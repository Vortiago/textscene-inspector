import * as THREE from 'three';
import { COMPUTE_ATLAS_SIZE } from '../template/compute/scatterPasses.js';
import type { ComputeDraw } from '../template/compute/emitComputePass.js';
import { COMPUTE_TEXEL, type ElementTarget } from '../template/compute/elementPasses.js';
import { ROW_TEXELS, TEXEL_WORDS } from '../template/rowStore.js';
import { drawPassMesh } from '../template/compute/drawCompute.js';
import type { ParticleCollisions } from './particleCollisions.js';
import { MAX_3D_TEXTURES } from './particleCollisions.js';
import type { TranspiledParticles } from './transpileParticles.js';
import {
  appendedEmissions,
  capturedEmissions,
  NO_EMISSIONS,
  sourceBufferWords,
  type ParticleEmissions,
} from './particleEmissions.js';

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
} & Partial<FrameCollisions>;

/** The members of `FrameParams` that attractors and colliders fill (`particles_storage.cpp:870-1060`). */
export type FrameCollisions = Omit<ParticleCollisions<unknown>, 'textures3D' | 'heightfield'>;

/** The textures the attractors and colliders of a frame name by `texture_index`, and the height field. */
export interface CollisionTextures {
  readonly textures3D: readonly (THREE.Texture | null)[];
  readonly heightfield: THREE.Texture | null;
}

/** The push constants of one dispatch, apart from the trail's (`particles_storage.cpp:1125-1153`). */
export interface ParticlePush {
  readonly lifetime: number;
  readonly clear: boolean;
  readonly total_particles: number;
  readonly use_fractional_delta: boolean;
  readonly sub_emitter_mode: boolean;
  readonly can_emit: boolean;
}

/** The particles of one emitter, held on the GPU from step to step in two row textures in turn. */
export class ParticleProcess {
  private current: THREE.WebGLRenderTarget;
  private next: THREE.WebGLRenderTarget;
  private readonly element: ElementTarget;
  private collisionTextures: CollisionTextures = NO_COLLISION_TEXTURES;
  private sourceEmissions: ParticleEmissions | null = null;

  /** A trail gives each particle `sections` elements, its head and the sections that replay it. */
  constructor(
    private readonly particles: TranspiledParticles,
    private readonly amount: number,
    private readonly sections: number
  ) {
    this.element = particles.element;
    const rows = particleRows(this.element, amount * sections);
    this.current = rowTarget(rows);
    this.next = rowTarget(rows);
  }

  /** The textures every later step binds: a missing one is Godot's default (`particles_storage.cpp:1094-1110`). */
  setCollisionTextures(textures: CollisionTextures): void {
    this.collisionTextures = textures;
  }

  /**
   * One step of `_particles_process` with one frame for each section (`trail_params`). A trail runs
   * the heads, then the sections that read them (`particles_storage.cpp:1202-1212`).
   */
  /** The emissions a sub-emitter of this emitter takes from the next step, null for none taken. */
  setSourceEmissions(emissions: ParticleEmissions | null): void {
    this.sourceEmissions = emissions;
  }

  step(renderer: THREE.WebGLRenderer, frames: readonly ParticleFrame[], push: ParticlePush): void {
    const { draw } = this.particles;
    this.writeInputs(draw, frames);
    setPush(draw, { ...push, trail_size: this.sections, trail_pass: false });
    this.dispatch(renderer, draw, this.amount);
    [this.current, this.next] = [this.next, this.current];
    if (this.sections === 1) return;
    setPush(draw, { ...push, trail_size: this.sections, trail_pass: true });
    this.dispatch(renderer, draw, this.amount * (this.sections - 1));
    [this.current, this.next] = [this.next, this.current];
  }

  /**
   * The emissions the step with `frames` appends, call after call of each particle up to `max`, read
   * before the step runs. A round captures each particle's next call, until a round captures none.
   */
  async captureEmissions(
    renderer: THREE.WebGLRenderer,
    frames: readonly ParticleFrame[],
    push: ParticlePush,
    max: number
  ): Promise<ParticleEmissions> {
    const capture = this.particles.emissionCapture!;
    this.writeInputs(capture, frames);
    const rounds: Uint32Array[][] = [];
    for (let wanted = 0; rounds.flat().length < max; wanted++) {
      setPush(capture, { ...push, trail_size: this.sections, trail_pass: false, emission_wanted: wanted });
      this.dispatch(renderer, capture, this.amount);
      const elements = await this.readTarget(renderer, this.next);
      const round = capturedEmissions(elements, this.particles.particleLayout, this.particles.emissionLayout);
      if (round.length === 0) break;
      rounds.push(round);
    }
    return appendedEmissions(rounds, max);
  }

  private writeInputs(draw: ComputeDraw, frames: readonly ParticleFrame[]): void {
    draw.buffers
      .get('frame_history')
      ?.write(concatenated(frames.map((frame) => this.particles.frameWords(frame))));
    draw.buffers.get('src_particles')?.write(sourceBufferWords(this.sourceEmissions ?? NO_EMISSIONS));
  }

  /** Draws `draw` over a copy of the current rows into the next ones. */
  private dispatch(renderer: THREE.WebGLRenderer, draw: ComputeDraw, invocations: number): void {
    // A target three has not drawn into has no storage yet, and three would bind it as a plain texture.
    for (const target of [this.current, this.next]) renderer.initRenderTarget(target);
    renderer.copyTextureToTexture(this.current.texture, this.next.texture);
    const { autoClear } = renderer;
    // The caller's target comes back: `dispose` frees these targets, and the canvas draws next.
    const previousTarget = renderer.getRenderTarget();
    // Each draw writes one texel of every particle over the copy, so none clears it.
    renderer.autoClear = false;
    this.bindRows(draw);
    draw.dispatch!([invocations, 1, 1]);
    const texel = draw.uniforms.get(COMPUTE_TEXEL) as { value: number };
    try {
      for (texel.value = 0; texel.value < this.element.texels; texel.value += 1)
        drawPassMesh(renderer, draw.mesh, this.next);
    } finally {
      renderer.autoClear = autoClear;
      renderer.setRenderTarget(previousTarget);
    }
  }

  // Bound each step, as two processes of one shader share its draw.
  private bindRows(draw: ComputeDraw): void {
    bindCollisionTextures(draw, this.collisionTextures);
    const bind = draw === this.particles.draw ? this.particles.bindRows : this.particles.bindCaptureRows;
    bind(this.current.texture);
    (draw.uniforms.get(COMPUTE_ATLAS_SIZE) as { value: THREE.Vector2 }).value.set(
      ROW_TEXELS,
      this.current.height
    );
  }

  /** The words of every element, as the buffer `particles.data` holds them: each particle's sections in turn. */
  read(renderer: THREE.WebGLRenderer): Uint32Array {
    const texels = this.texels();
    renderer.readRenderTargetPixels(this.current, 0, 0, this.current.width, this.current.height, texels);
    return this.particleWords(texels);
  }

  /** `read` once the GPU has run every step, without holding the main thread while it does. */
  readAsync(renderer: THREE.WebGLRenderer): Promise<Uint32Array> {
    return this.readTarget(renderer, this.current);
  }

  private async readTarget(
    renderer: THREE.WebGLRenderer,
    target: THREE.WebGLRenderTarget
  ): Promise<Uint32Array> {
    const texels = this.texels();
    await renderer.readRenderTargetPixelsAsync(target, 0, 0, target.width, target.height, texels);
    return this.particleWords(texels);
  }

  private texels(): Uint32Array {
    return new Uint32Array(this.current.width * this.current.height * TEXEL_WORDS);
  }

  private particleWords(texels: Uint32Array): Uint32Array {
    const first = this.element.firstTexel * TEXEL_WORDS;
    return texels.subarray(first, first + this.amount * this.sections * this.element.texels * TEXEL_WORDS);
  }

  dispose(): void {
    this.current.dispose();
    this.next.dispose();
  }
}

const NO_COLLISION_TEXTURES: CollisionTextures = { textures3D: [], heightfield: null };

/** `DEFAULT_RD_TEXTURE_3D_WHITE` and `DEFAULT_RD_TEXTURE_BLACK`. */
const WHITE_3D = Object.assign(new THREE.Data3DTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, 1), {
  needsUpdate: true,
});
const BLACK = Object.assign(new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1), {
  needsUpdate: true,
});

function bindCollisionTextures(draw: ComputeDraw, { textures3D, heightfield }: CollisionTextures): void {
  for (let index = 0; index < MAX_3D_TEXTURES; index++) {
    const binding = draw.textures.get(`sdf_vec_textures[${index}]`);
    if (binding) binding.value = textures3D[index] ?? WHITE_3D;
  }
  const height = draw.textures.get('height_field_texture');
  if (height) height.value = heightfield ?? BLACK;
}

/** The rows of the row texture that holds `amount` particles. */
export function particleRows(element: ElementTarget, amount: number): number {
  return Math.max(1, Math.ceil((element.firstTexel + amount * element.texels) / ROW_TEXELS));
}

function concatenated(parts: readonly Uint32Array[]): Uint32Array {
  const words = new Uint32Array(parts.reduce((length, part) => length + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    words.set(part, offset);
    offset += part.length;
  }
  return words;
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

interface TrailPush {
  readonly trail_size: number;
  readonly trail_pass: boolean;
  readonly emission_wanted?: number;
}

function setPush(draw: ComputeDraw, push: ParticlePush & TrailPush): void {
  for (const [name, value] of Object.entries(push)) {
    // A member that no reachable statement reads has no uniform.
    const uniform = draw.uniforms.get(`params.${name}`) as { value: unknown } | undefined;
    if (uniform) uniform.value = value;
  }
}
