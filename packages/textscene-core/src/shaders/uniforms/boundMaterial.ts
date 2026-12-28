import type { Material } from 'three';
import { positionLocal } from 'three/tsl';
import { NodeMaterial, type Node, type NodeFrame } from 'three/webgpu';
import type { ShaderSource, TranslatorFault } from '../fault/translatorFault.js';
import { atlasRead, setAtlasRead } from '../pipeline/unlitMaterials.js';
import type { Specialisation } from '../template/specialisation.js';
import type { FormatReader, TranspiledUniform } from './transpiledUniform.js';
import { materialCodeKey, programKeyOf, type CodeKey, type ProgramSamplers } from './programKey.js';

/** The shader a transpiled material draws: its uniforms and the Godot text it comes from. */
export interface MaterialShader {
  readonly parameters: readonly TranspiledUniform[];
  readonly source: ShaderSource;
  /** The specialisation constants its programs fold, one program for each set of values. */
  readonly specialisations?: ReadonlyMap<string, Specialisation>;
  /** A program can declare uniforms before or between its stages. Read them once the program is complete. */
  readonly afterStages?: () => void;
}

const NO_SHADER: MaterialShader = { parameters: [], source: { text: '', file: '' } };

// Hoisted: three reads `visible` for each draw, and a new closure there is garbage each draw.
const isDrawable = (parameter: TranspiledUniform): boolean => parameter.isDrawable;

/** `subscribe` adds a material. `dispose` and `boundMaterials` remove disposed and collected entries. */
const liveMaterials = new Set<WeakRef<BoundNodeMaterial>>();

/** Written only by `refuseSharedProgram`, never cleared: the code keys of programs the GPU refused. */
const refusedCodes = new Set<string>();

/** Written and restored by `keyProgramOf`: the request from three, null outside a key. */
let keyRequest: { frame: NodeFrame; material: Material } | null = null;

/**
 * The key three asks for on `material`. During a compile, `frame.material` can still name an earlier draw.
 * @notPerFrame three keys a program only on a program change
 */
export function keyProgramOf(frame: NodeFrame, material: Material, key: () => string): string {
  const previous = keyRequest;
  keyRequest = { frame, material };
  try {
    return key();
  } finally {
    keyRequest = previous;
  }
}

/** Each transpiled material not yet disposed or collected. */
export function* boundMaterials(): Generator<BoundNodeMaterial> {
  for (const ref of liveMaterials) {
    const material = ref.deref();
    if (material) yield material;
    else liveMaterials.delete(ref);
  }
}

/**
 * A node material three draws only while the caller shows it and every uniform of its shader can draw.
 * @canonical Draw a transpiled material only while Godot can build its uniform set
 */
export class BoundNodeMaterial extends NodeMaterial {
  /** Written only by the `visible` setter and `copy`: whether the caller shows the material. */
  private isShown = true;

  readonly #ref = new WeakRef(this);

  /** Takes each program the GPU refuses for this material. Null logs the fault to the console. */
  onTranslatorFault: ((fault: TranslatorFault) => void) | null = null;

  /** What decides the code, so materials of equal code share a program. Null keys on the node graph. */
  codeKey: CodeKey | null = null;

  /** Fits a program past the device's texture units, true once it fits. `rebuild` returns a new count. */
  onOverTextureUnits: ((samplers: number, limit: number, rebuild: () => number) => boolean) | null = null;

  /** Write specialisations before nodes update. During compile the frame can name the last draw. */
  onBeforeProgram: ((frame: NodeFrame | null) => void) | null = null;

  /** Written only by `customProgramCacheKey`: the shared code key of the material's last program. */
  private sharedCode: string | null = null;

  /** A copy shares the stage builder, which must write to the material requesting the program. */
  #stage: ((target: BoundNodeMaterial) => void) | null = null;

  // Two uniforms can share a texture. Emit once after all reads of a draw have checked it.
  #pendingStage = false;

  // NodeMaterial.copy shares enumerable properties. Each material needs its own subscription.
  readonly #respecialise: FormatReader = (change) => {
    if (change === 'in-place') {
      if (this.#pendingStage) return;
      this.#pendingStage = true;
    } else this.emitStages();
    this.needsUpdate = true;
  };

  /** @notPerFrame a material is built once */
  constructor(
    private shader: MaterialShader = NO_SHADER,
    // A compute pass reads sampler formats without taking the material's visibility gate.
    private programParameters: readonly ProgramSamplers[] = shader.parameters
  ) {
    super();
    this.subscribe();
    // three reads `visible` before it draws (`WebGLRenderer.js:1969`), so the gate holds for each mesh.
    Object.defineProperty(this, 'visible', {
      get: () => this.isShown && this.shader.parameters.every(isDrawable),
      set: (isShown: boolean) => {
        this.isShown = isShown;
      },
    });
  }

  get source(): ShaderSource {
    return this.shader.source;
  }

  /** Emits the material's stages with `stage` now, and again at each new specialisation value. */
  stageWith(stage: (target: BoundNodeMaterial) => void): void {
    this.#stage = stage;
    this.emitStages();
  }

  private emitStages(): void {
    this.#stage?.(this);
    this.#pendingStage = false;
    // A new define can bring in a declaration the first emit did not read.
    this.subscribeToConstants();
    this.shader.afterStages?.();
  }

  private subscribeToConstants(): void {
    if (this.#stage) for (const constant of this.specialisations) constant.readers.add(this.#respecialise);
  }

  private get specialisations(): Iterable<Specialisation> {
    return this.shader.specialisations?.values() ?? [];
  }

  /** Hands `fault` to `onTranslatorFault`, or logs it. */
  reportFault(fault: TranslatorFault): void {
    if (this.onTranslatorFault) this.onTranslatorFault(fault);
    else console.error(fault);
  }

  /** Stops sharing this refused program: three checks a program once (`WebGLProgram.js:822`). */
  refuseSharedProgram(): void {
    if (this.sharedCode) refusedCodes.add(this.sharedCode);
  }

  /** three keeps one program for each key, so a draw with other specialisation values gets its own. */
  override customProgramCacheKey(): string {
    // A compile keys its material before the frame names it (WebGLRenderer.js:1362-1383).
    const frame = keyRequest?.material === this ? keyRequest.frame : null;
    this.onBeforeProgram?.(frame);
    const resume = frame && !liveMaterials.has(this.#ref);
    if (resume) this.subscribe();
    if (resume || this.#pendingStage) this.emitStages();
    const values = [...this.specialisations].map((constant) => constant.value);
    const shared = this.codeKey && programKeyOf(this.codeKey);
    this.sharedCode = shared && !refusedCodes.has(shared) ? shared : null;
    // A refused program stays private even when rebuilding the stages gives its nodes new ids.
    const code = shared ? (this.sharedCode ?? `refused|${this.id}|${shared}`) : this.graphKey();
    return `${code}|${values.join(',')}`;
  }

  private graphKey(): string {
    // The graph's own texture key omits the format that decides how a volume is read (TextureNode.js:274).
    const graph = super.customProgramCacheKey();
    return programKeyOf(materialCodeKey(graph, null, this.programParameters));
  }

  // The template places each vertex: three's skin and instance nodes bake counts into shared code.
  override setupPosition(): Node {
    return positionLocal;
  }

  /** A material can use a sampler node without subscribing to the binding that owns it. */
  readsFormatsFrom(readers: ReadonlySet<FormatReader>): boolean {
    return readers.has(this.#respecialise);
  }

  private subscribe(): void {
    liveMaterials.add(this.#ref);
    for (const parameter of this.programParameters) parameter.formatReaders?.add(this.#respecialise);
    this.subscribeToConstants();
  }

  private unsubscribe(): void {
    for (const parameter of this.programParameters) parameter.formatReaders?.delete(this.#respecialise);
    for (const constant of this.specialisations) constant.readers.delete(this.#respecialise);
  }

  override dispose(): void {
    liveMaterials.delete(this.#ref);
    this.#pendingStage = false;
    this.unsubscribe();
    super.dispose();
  }

  override copy(source: BoundNodeMaterial): this {
    this.unsubscribe();
    super.copy(source);
    setAtlasRead(this, atlasRead(source));
    this.shader = source.shader;
    this.programParameters = source.programParameters;
    this.#stage = source.#stage;
    this.#pendingStage = source.#pendingStage;
    this.subscribe();
    this.isShown = source.isShown;
    this.onTranslatorFault = source.onTranslatorFault;
    this.onOverTextureUnits = source.onOverTextureUnits;
    this.codeKey = source.codeKey;
    return this;
  }
}
