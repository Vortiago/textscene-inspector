import * as THREE from 'three';
import { COMPUTE_ATLAS_SIZE } from '../template/compute/scatterPasses.js';
import type { ComputeDraw } from '../template/compute/emitComputePass.js';
import { COMPUTE_TEXEL, type ElementTarget } from '../template/compute/elementPasses.js';
import { ROW_TEXELS, TEXEL_WORDS } from '../template/rowStore.js';
import {
  compilePassMesh,
  drawPassMesh,
  setBlockMembers,
  setPassUniform,
  wordTarget,
} from '../template/compute/drawCompute.js';
import { DEFAULT_TEXELS } from '../uniforms/samplerTextures.js';
import { templateVolumesOf, textureKeyOf } from '../uniforms/programKey.js';
import type { ParticleCollisions } from './particleCollisions.js';
import { ParticlesFrameLimit } from '../../godot/rendering/particlesFrameParams.js';
import type { TranspiledParticles } from './transpileParticles.js';
import { replaceParameterValues } from '../uniforms/materialParameters.js';
import type { FormatReader, ParameterValue } from '../uniforms/transpiledUniform.js';
import { capturedEmissions, sourceBufferWords, type CapturedEmission } from './particleEmissions.js';
import { NO_EMISSIONS, type ParticleEmissions } from './particleEmissions.js';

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

/** What every step of one settle reads alongside its frames: a missing texture binds Godot's default. */
export interface ProcessInputs {
  readonly collisionTextures: CollisionTextures;
  /** The emissions a sub-emitter takes, `NO_EMISSIONS` for none. */
  readonly sourceEmissions: ParticleEmissions;
  readonly parameters: Readonly<Record<string, ParameterValue>>;
}

/** A process that collides with nothing, takes no emissions and keeps its shader's parameter values. */
const NO_INPUTS: ProcessInputs = {
  collisionTextures: { textures3D: [], heightfield: null },
  sourceEmissions: NO_EMISSIONS,
  parameters: {},
};

/** The push constants of one dispatch, apart from the trail's (`particles_storage.cpp:1125-1153`). */
export interface ParticlePush {
  readonly lifetime: number;
  readonly clear: boolean;
  readonly total_particles: number;
  readonly use_fractional_delta: boolean;
  readonly sub_emitter_mode: boolean;
  readonly can_emit: boolean;
}

/** Taken in the clearing step, where every particle is inactive (`particles_storage.cpp:1130,1145`). */
export function stepFlags(
  frame: number,
  takesEmissions: boolean
): Pick<ParticlePush, 'clear' | 'sub_emitter_mode'> {
  return { clear: frame === 0, sub_emitter_mode: frame === 0 && takesEmissions };
}

/** Every call of `emit_subparticle` succeeds while the step reads no answer of it. */
const UNLIMITED = 0xffffffff;

/** Written only by `ParticleProcess.bindInputs`: two processes of one shader share its draws. */
// eslint-disable-next-line no-restricted-syntax -- a record of the last writer, which changes, not a cache
const lastBound = new WeakMap<ComputeDraw, ParticleProcess>();

/** The particles of one emitter, held on the GPU from step to step in two row textures in turn. */
export class ParticleProcess {
  private current: THREE.WebGLRenderTarget;
  private next: THREE.WebGLRenderTarget;
  private readonly element: ElementTarget;
  private sourceWords: Uint32Array;
  private limits: Uint32Array;
  /** Written by `historyWords` for a trail's frames, at the length they fill. */
  private history: Uint32Array | null = null;
  /** The rows a read takes, fixed by the amount and the layout. */
  private readonly readRows: ReadRows;
  /** Written by each read, and its particles' view of them: a playing view reads every frame. */
  private kept: { readonly texels: Uint32Array; readonly words: Uint32Array } | null = null;

  /** A trail gives each particle `sections` elements: its head, then the sections that replay it. */
  constructor(
    private readonly particles: TranspiledParticles,
    private readonly amount: number,
    private readonly sections: number,
    private readonly inputs: ProcessInputs = NO_INPUTS
  ) {
    this.element = particles.element;
    const rows = particleRows(this.element, amount * sections);
    this.current = rowTarget(rows);
    this.next = rowTarget(rows);
    this.sourceWords = sourceBufferWords(inputs.sourceEmissions);
    this.limits = new Uint32Array(amount).fill(UNLIMITED);
    this.readRows = readRowsOf(this.element, amount * sections);
  }

  /** How many calls of each particle's next step `emit_subparticle` answers true. */
  setEmissionLimits(limits: Uint32Array): void {
    this.limits = limits;
    const { draw } = this.particles;
    if (lastBound.get(draw) === this) draw.buffers.get('emission_limits')?.write(limits);
  }

  /** The emissions a sub-emitter's next steps take, as its parent appended them. */
  takeEmissions(emissions: ParticleEmissions): void {
    this.sourceWords = sourceBufferWords(emissions);
    // The capture replays the step, so an emitter that is also a parent reads the same sources there.
    for (const draw of this.draws())
      if (lastBound.get(draw) === this) draw.buffers.get('src_particles')?.write(this.sourceWords);
  }

  /** Links every draw's program before the first step, so no step waits on the driver. */
  async compile(renderer: THREE.WebGLRenderer): Promise<void> {
    this.initTargets(renderer);
    await Promise.all(
      this.draws().map((draw) => {
        this.bindInputs(draw);
        this.bindRows(draw);
        draw.dispatch!([this.amount, 1, 1]);
        return compilePassMesh(renderer, draw.mesh, this.next);
      })
    );
  }

  /** A trail runs the heads, then the sections that read them (`particles_storage.cpp:1202-1212`). */
  step(renderer: THREE.WebGLRenderer, frames: readonly Uint32Array[], push: ParticlePush): void {
    const { draw } = this.particles;
    this.writeFrames(draw, frames);
    this.setParams(draw, push, false);
    this.dispatch(renderer, draw, this.amount);
    this.swapTargets();
    if (this.sections === 1) return;
    this.setParams(draw, push, true);
    this.dispatch(renderer, draw, this.amount * (this.sections - 1));
    this.swapTargets();
  }

  /** `params` of a step: the push, the trail size and whether this pass runs the sections. */
  private setParams(draw: ComputeDraw, push: ParticlePush, isTrailPass: boolean): void {
    setBlockMembers(draw, 'params', push);
    setPassUniform(draw, 'params.trail_size', this.sections);
    setPassUniform(draw, 'params.trail_pass', isTrailPass);
  }

  private swapTargets(): void {
    const current = this.current;
    this.current = this.next;
    this.next = current;
  }

  /** Captures each particle's next call per round, until one is empty, `max` are in or `signal` aborts. */
  async captureRounds(
    renderer: THREE.WebGLRenderer,
    frames: readonly Uint32Array[],
    push: ParticlePush,
    max: number,
    signal: AbortSignal
  ): Promise<CapturedEmission[][]> {
    const capture = this.particles.emissionCapture!;
    const rounds: CapturedEmission[][] = [];
    for (let wanted = 0, captured = 0; captured < max && !signal.aborted; wanted++) {
      this.writeFrames(capture, frames);
      this.setParams(capture, push, false);
      setPassUniform(capture, 'params.emission_wanted', wanted);
      this.dispatch(renderer, capture, this.amount);
      const elements = await this.readTarget(renderer, this.next);
      if (signal.aborted) break;
      const { particleLayout, emissionLayout } = this.particles;
      const round = capturedEmissions(elements, particleLayout, emissionLayout, this.sections);
      if (round.length === 0) break;
      rounds.push(round);
      captured += round.length;
    }
    return rounds;
  }

  /** `frames` holds the words of each section's `FrameParams`, newest first. */
  private writeFrames(draw: ComputeDraw, frames: readonly Uint32Array[]): void {
    draw.buffers.get('frame_history')?.write(this.historyWords(frames));
  }

  /** Each frame's words in turn, in one kept buffer: a trail replays the same frames each step. */
  private historyWords(frames: readonly Uint32Array[]): Uint32Array {
    if (frames.length === 1) return frames[0]!;
    let length = 0;
    for (let index = 0; index < frames.length; index++) length += frames[index]!.length;
    if (this.history?.length !== length) this.history = new Uint32Array(length);
    for (let index = 0, offset = 0; index < frames.length; index++) {
      this.history.set(frames[index]!, offset);
      offset += frames[index]!.length;
    }
    return this.history;
  }

  /** Draws `draw` over a copy of the current rows into the next ones. */
  private dispatch(renderer: THREE.WebGLRenderer, draw: ComputeDraw, invocations: number): void {
    this.initTargets(renderer);
    renderer.copyTextureToTexture(this.current.texture, this.next.texture);
    const { autoClear } = renderer;
    // The caller's target comes back: `dispose` frees these targets, and the canvas draws next.
    const previousTarget = renderer.getRenderTarget();
    // Each draw writes one texel of every particle over the copy, so none clears it.
    renderer.autoClear = false;
    this.bindInputs(draw);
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

  // Compiling a retained pass can bind the input rows before its first dispatch.
  private initTargets(renderer: THREE.WebGLRenderer): void {
    renderer.initRenderTarget(this.current);
    renderer.initRenderTarget(this.next);
  }

  /** The inputs that hold through a settle, bound again only after another process used the draw. */
  private bindInputs(draw: ComputeDraw): void {
    if (lastBound.get(draw) === this) return;
    // The step and capture share material uniforms, but each binds its own buffers and collisions.
    let applyMaterial = this.inputs !== NO_INPUTS;
    for (const each of this.draws()) {
      if (lastBound.get(each) === this) applyMaterial = false;
      else lastBound.delete(each);
    }
    lastBound.set(draw, this);
    if (applyMaterial) replaceParameterValues(this.particles.parameters, this.inputs.parameters);
    bindCollisionTextures(draw, this.inputs.collisionTextures);
    draw.buffers.get('src_particles')?.write(this.sourceWords);
    draw.buffers.get('emission_limits')?.write(this.limits);
  }

  private draws(): ComputeDraw[] {
    const { draw, emissionCapture } = this.particles;
    return emissionCapture ? [draw, emissionCapture] : [draw];
  }

  private bindRows(draw: ComputeDraw): void {
    const bind = draw === this.particles.draw ? this.particles.bindRows : this.particles.bindCaptureRows;
    bind(this.current.texture);
    (draw.uniforms.get(COMPUTE_ATLAS_SIZE) as { value: THREE.Vector2 }).value.set(
      ROW_TEXELS,
      this.current.height
    );
  }

  /** Each particle's sections, as `particles.data` holds them, valid until the next read of this process. */
  read(renderer: THREE.WebGLRenderer): Uint32Array {
    const { y, rows } = this.readRows;
    const { texels, words } = this.keptRead();
    renderer.readRenderTargetPixels(this.current, 0, y, ROW_TEXELS, rows, texels);
    return words;
  }

  /** `read` once the GPU has run every step, without holding the main thread while it does. */
  readAsync(renderer: THREE.WebGLRenderer): Promise<Uint32Array> {
    return this.readTarget(renderer, this.current);
  }

  private async readTarget(
    renderer: THREE.WebGLRenderer,
    target: THREE.WebGLRenderTarget
  ): Promise<Uint32Array> {
    const { y, rows } = this.readRows;
    const { texels, words } = this.keptRead();
    await renderer.readRenderTargetPixelsAsync(target, 0, y, ROW_TEXELS, rows, texels);
    return words;
  }

  /** The same words each read, so a reader kept over them stays valid. */
  private keptRead(): { readonly texels: Uint32Array; readonly words: Uint32Array } {
    if (this.kept) return this.kept;
    const { rows, firstWord, wordCount } = this.readRows;
    const texels = new Uint32Array(rows * ROW_TEXELS * TEXEL_WORDS);
    return (this.kept = { texels, words: texels.subarray(firstWord, firstWord + wordCount) });
  }

  dispose(): void {
    for (const draw of this.draws()) if (lastBound.get(draw) === this) lastBound.delete(draw);
    this.current.dispose();
    this.next.dispose();
  }
}

/** `DEFAULT_RD_TEXTURE_3D_WHITE` and `DEFAULT_RD_TEXTURE_BLACK`. */
const WHITE_3D = Object.assign(new THREE.Data3DTexture(new Uint8Array(DEFAULT_TEXELS.white), 1, 1, 1), {
  needsUpdate: true,
});
const BLACK = Object.assign(new THREE.DataTexture(new Uint8Array(DEFAULT_TEXELS.black), 1, 1), {
  needsUpdate: true,
});

const volumeSlots = Array.from(
  { length: ParticlesFrameLimit.MAX_3D_TEXTURES },
  (_, index) => `sdf_vec_textures[${index}]`
);
const notifyFormatReader = (reader: FormatReader) => reader();

/** @perFrame */
function bindCollisionTextures(draw: ComputeDraw, { textures3D, heightfield }: CollisionTextures): void {
  let changed = false;
  for (let index = 0; index < volumeSlots.length; index++) {
    const binding = draw.textures.get(volumeSlots[index]!);
    if (!binding) continue;
    const texture = textures3D[index] ?? WHITE_3D;
    if (binding.value === texture) continue;
    const previous: string | undefined = changed ? undefined : textureKeyOf(binding);
    binding.value = texture;
    changed ||= previous !== textureKeyOf(binding);
  }
  if (changed) templateVolumesOf(draw.textures).formatReaders.forEach(notifyFormatReader);
  const height = draw.textures.get('height_field_texture');
  if (height) height.value = heightfield ?? BLACK;
}

/** The rows of the row texture that holds `amount` particles. */
/** The rows that hold the particles, where their first word sits in a read of those rows, and their words. */
interface ReadRows {
  readonly y: number;
  readonly rows: number;
  readonly firstWord: number;
  readonly wordCount: number;
}

function readRowsOf(element: ElementTarget, elements: number): ReadRows {
  const { firstTexel, texels } = element;
  const y = Math.floor(firstTexel / ROW_TEXELS);
  const end = firstTexel + elements * texels;
  return {
    y,
    rows: Math.ceil(end / ROW_TEXELS) - y,
    firstWord: (firstTexel - y * ROW_TEXELS) * TEXEL_WORDS,
    wordCount: elements * texels * TEXEL_WORDS,
  };
}

export function particleRows(element: ElementTarget, amount: number): number {
  return Math.max(1, Math.ceil((element.firstTexel + amount * element.texels) / ROW_TEXELS));
}

/** A row texture of `rows` rows, which a point pass draws into. */
const rowTarget = (rows: number) => wordTarget(ROW_TEXELS, rows);
