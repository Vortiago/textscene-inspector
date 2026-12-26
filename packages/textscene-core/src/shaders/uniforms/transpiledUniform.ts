import type { TextureNode } from 'three/webgpu';
import { NIL, variant, type Variant } from '../../godot/variant/value/variant.js';
import type { Value } from '../language/emitValue.js';
import { isBackBufferHint, type ShaderNode, type UniformNode } from '../language/shaderTree.js';
import { ShadingLanguageError } from '../language/shadingLanguageError.js';
import { isSamplerType } from '../language/types.js';
import { blockLayout } from '../template/blockLayout.js';
import { isSamplerValue, SamplerBinding, type SamplerContext, type SamplerValue } from './samplerUniform.js';
import type { GlobalParameters } from './globalParameters.js';
import { defaultGlobalShaderUniforms } from './globalShaderUniforms.js';
import type { ProjectSampling } from './samplerState.js';
import { SAMPLER_DEFAULTS } from './samplerTextures.js';
import { BackBufferBinding, backBufferOf } from './backBuffer.js';
import { materialLanes } from './uniformLanes.js';
import { materialBits, type UniformValue } from './uniformNodes.js';
import { SHADER_UNIFORM_BLOCK_BYTES_AT_MOST } from '../../godot/rendering/shaderLanguage.js';

/** A value as `set_shader_parameter` takes it: a Variant, or a texture or list of them for a sampler. */
export type ParameterValue = Variant | SamplerValue | null;

/** A read that finds an in-place change can wait for the other reads of the same draw. */
export type FormatReader = (change?: 'in-place') => void;

/** A uniform of a transpiled shader, which takes the material's value. */
export interface TranspiledUniform {
  readonly declaration: UniformNode;
  readonly version?: number;
  readonly textureNodes?: readonly TextureNode[];
  readonly formatReaders?: Set<FormatReader>;
  /** False while Godot cannot build the material's uniform set, so it does not draw the material. */
  readonly isDrawable: boolean;
  /** The material's value. Nothing, null or NIL erases it (`material.cpp:450`). */
  set(value: ParameterValue | undefined): void;
  /** Frees what the binding made for its values. Only the sole owner of the shader calls it. */
  dispose?(): void;
}

/** What every uniform of a shader takes from the material and the project. */
export interface BindingContext {
  /** Godot's `p_use_linear_color`. */
  readonly usesLinearColors: boolean;
  readonly sampling: ProjectSampling;
  /** The global parameters a `global uniform` reads: the default buffer's when left out. */
  readonly globals?: GlobalParameters;
}

/** A texture on a value uniform: `float v = value` and its kin read it as an Object (`variant.cpp:1658`). */
const AN_OBJECT = variant('OBJECT', null);

/** A uniform's node, holding Godot's value for a material that sets none. */
class UniformBinding implements TranspiledUniform {
  readonly isDrawable = true;

  constructor(
    readonly declaration: UniformNode,
    private readonly node: UniformValue,
    private readonly usesLinearColors: boolean
  ) {
    this.set(NIL);
  }

  get version(): number {
    return this.node.version;
  }

  /** What a function of the shader reads. */
  get value(): Value {
    return this.node.value;
  }

  set(value: ParameterValue | undefined): void {
    const godotValue = isSamplerValue(value) ? AN_OBJECT : (value ?? NIL);
    this.node.write(materialLanes(this.declaration, godotValue, this.usesLinearColors));
  }
}

/** A text with no head is a probe's, which Godot's harness draws as a `canvas_item`. */
const samplerDefaultsOf = (shaderType: string | undefined) => SAMPLER_DEFAULTS[shaderType ?? 'canvas_item']!;

/** Godot draws a larger block if its driver takes it. WebGL does not link it, so this names the uniform. */
function refuseOverfullBlock(block: readonly UniformNode[]): void {
  const { members, size } = blockLayout(block, 'std140', () => undefined);
  if (size <= SHADER_UNIFORM_BLOCK_BYTES_AT_MOST) return;
  const index = members.findIndex(
    (_, at) => (members[at + 1]?.offset ?? size) > SHADER_UNIFORM_BLOCK_BYTES_AT_MOST
  );
  const uniform = block[index]!;
  throw new ShadingLanguageError(
    `Uniform '${uniform.name}' ends past the ${SHADER_UNIFORM_BLOCK_BYTES_AT_MOST} bytes of a WebGL uniform block: the material's uniforms take ${size} bytes.`,
    uniform.position,
    '#2008'
  );
}

/** A node's value for each draw, from the buffer every instance shares: the material sets none. */
class InstanceUniformBinding implements TranspiledUniform {
  readonly isDrawable = true;
  readonly value = undefined;

  constructor(readonly declaration: UniformNode) {}

  set(): void {}
}

/** A `global` uniform's member holds its first slot of the global buffer (`material_storage.cpp:760-775`). */
class GlobalIndexBinding implements TranspiledUniform {
  readonly isDrawable = true;
  /** Held here, as the parameters hold it weakly. */
  private readonly read: () => void;

  constructor(
    readonly declaration: UniformNode,
    private readonly node: UniformValue,
    private readonly globals: GlobalParameters
  ) {
    this.read = () => node.write([globals.indexOf(declaration.name)]);
    this.read();
    globals.onChange(declaration.name, this.read);
  }

  get version(): number {
    return this.globals.versionOf(this.declaration.name);
  }

  get value(): Value {
    return this.node.value;
  }

  set(): void {}
}

/** A `global` sampler reads the global's texture, never the material's (`material_storage.cpp:895-925`). */
class GlobalSamplerBinding implements TranspiledUniform {
  private readonly sampler: SamplerBinding;
  /** Held here, as the parameters hold it weakly. */
  private readonly read: () => void;

  constructor(
    readonly declaration: UniformNode,
    context: SamplerContext,
    globals: GlobalParameters
  ) {
    this.sampler = new SamplerBinding(declaration, context);
    this.read = () => this.sampler.set(globals.textureOf(declaration.name) ?? undefined);
    this.read();
    globals.onChange(declaration.name, this.read);
  }

  get value(): Value {
    return this.sampler.value;
  }

  get textureNodes(): readonly TextureNode[] {
    return this.sampler.textureNodes;
  }

  get formatReaders(): Set<FormatReader> {
    return this.sampler.formatReaders;
  }

  get isDrawable(): boolean {
    return this.sampler.isDrawable;
  }

  set(): void {}

  dispose(): void {
    this.sampler.dispose();
  }
}

/** The block of the uniforms Godot orders (`shader_compiler.cpp:629`): a `global` one as a `uint`. */
function valueNodes(values: readonly UniformNode[]): ReadonlyMap<UniformNode, UniformValue> {
  const block = values.filter(({ scope }) => scope !== 'instance');
  const members = block.map((uniform) =>
    uniform.scope === 'global' ? { ...uniform, type: 'uint' } : uniform
  );
  refuseOverfullBlock(members);
  return new Map(materialBits(members).map((node, index) => [block[index]!, node]));
}

/** A binding for each uniform of `shader`, by name, in the order of the text. */
export function bindParameters(
  shader: ShaderNode,
  context: BindingContext
): ReadonlyMap<string, TranspiledUniform & { readonly value: Value | undefined }> {
  const samplerContext = {
    ...context,
    defaults: samplerDefaultsOf(shader.shaderType),
    readsSceneSamplers: shader.shaderType === 'spatial',
  };
  const globals = context.globals ?? defaultGlobalShaderUniforms().parameters;
  const nodeOf = valueNodes(shader.uniforms.filter((uniform) => !isSamplerType(uniform.type)));
  const bindingOf = (uniform: UniformNode) => {
    if (uniform.scope === 'instance') return new InstanceUniformBinding(uniform);
    const node = nodeOf.get(uniform);
    if (node && uniform.scope === 'global') return new GlobalIndexBinding(uniform, node, globals);
    if (node) return new UniformBinding(uniform, node, context.usesLinearColors);
    if (uniform.scope === 'global') return new GlobalSamplerBinding(uniform, samplerContext, globals);
    if (isBackBufferHint(uniform.hint))
      return new BackBufferBinding(uniform, samplerContext, backBufferOf(shader.shaderType, uniform.hint));
    return new SamplerBinding(uniform, samplerContext);
  };
  return new Map(shader.uniforms.map((uniform) => [uniform.name, bindingOf(uniform)]));
}
