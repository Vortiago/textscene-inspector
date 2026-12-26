import { NoColorSpace, SRGBColorSpace, type Texture } from 'three';
import type { Node, TextureNode } from 'three/webgpu';
import type { ArrayValue, Value } from '../language/emitValue.js';
import { SamplerChoice } from '../language/textureCalls.js';
import type { ReadSampler } from '../language/textureBuiltNode.js';
import type { UniformNode } from '../language/shaderTree.js';
import { isSamplerType, textureKindOf, type TextureKind } from '../language/types.js';
import type { FormatReader, ParameterValue, TranspiledUniform } from './transpiledUniform.js';
import { sharedDefaultTexture } from './defaultTextures.js';
import { samplerNodeOf } from './samplerNodes.js';
import { readThroughSceneSampler } from './viewportMipmapBias.js';
import { applySamplerState, samplingKey, type ProjectSampling } from './samplerState.js';
import { TextureCopies } from './textureCopies.js';
import { hasSrgbView } from './srgbView.js';
import { textureKeyOf } from './programKey.js';
import { BoundNodeMaterial } from './boundMaterial.js';
import {
  samplerSettings,
  samplerTextures,
  type DefaultTexture,
  type SamplerSettings,
} from './samplerTextures.js';

/** What a sampler takes from the shader around it. */
export interface SamplerContext {
  /** The filter and repeat of the shader type, for a sampler that names neither. */
  readonly defaults: SamplerSettings;
  readonly sampling: ProjectSampling;
  /** Godot's `p_use_linear_color`: a `source_color` texture reads through its sRGB view. */
  readonly usesLinearColors: boolean;
  /** A spatial material reads through the scene's samplers, which carry the viewport's mipmap bias. */
  readonly readsSceneSamplers?: boolean;
}

/** A texture, or a list of them for an array with null for a missing element. */
export type SamplerValue = Texture | readonly (Texture | null)[];

export const isSamplerValue = (value: ParameterValue | undefined): value is SamplerValue =>
  Array.isArray(value) || (value as Texture | null | undefined)?.isTexture === true;

/** A Variant names no texture, so a sampler reads it as the null texture (`material_storage.cpp:937`). */
function texturesOf(value: ParameterValue | undefined): SamplerValue | null | undefined {
  if (value === undefined || value === null || isSamplerValue(value)) return value;
  return value.type === 'NIL' ? undefined : [null];
}

const isDrawableWith = (chosen: readonly (Texture | DefaultTexture)[]) => !chosen.includes('none');

function samplerCopies(declaration: UniformNode, context: SamplerContext) {
  const settings = samplerSettings(declaration, context.defaults);
  const isSrgb = context.usesLinearColors && declaration.usesColor;
  const key = `sampler ${samplingKey(context.sampling)} ${settings.filter} ${settings.repeat} ${isSrgb}`;
  const copies = new TextureCopies(key, (copy, source) => {
    applySamplerState(copy, source, settings, context.sampling);
    copy.colorSpace = copyColorSpace(copy, source, isSrgb);
  });
  return { copies, settings };
}

/** @canonical Hold the sampler views a pass will bind so they can upload before the first draw. */
export function holdSamplerViews(
  declarations: readonly UniformNode[],
  values: Readonly<Record<string, SamplerValue>>,
  tiled: readonly Texture[],
  contexts: readonly SamplerContext[]
) {
  const holders: TextureCopies[] = [];
  const views = new Set<Texture>();
  const requested = new Set(tiled);
  for (const declaration of declarations) {
    if (!isSamplerType(declaration.type)) continue;
    const chosen = samplerTextures<Texture>(declaration, values[declaration.name]);
    const sources = chosen.filter(
      (source): source is Texture => typeof source !== 'string' && requested.has(source)
    );
    if (!sources.length) continue;
    for (const context of contexts) {
      const { copies } = samplerCopies(declaration, context);
      holders.push(copies);
      for (const source of sources) views.add(copies.copyOf(source));
    }
  }
  return { textures: [...views], release: () => holders.forEach((holder) => holder.release([])) };
}

/** A sampler uniform: one texture node per element, each reading a copy with the shader's sampler. */
export class SamplerBinding implements TranspiledUniform {
  private readonly nodes: ReadSampler[];
  private readonly kind: TextureKind;
  private readonly copies: TextureCopies;
  readonly formatReaders = new Set<FormatReader>();
  /** False while an element reads no texture at all: Godot then builds no uniform set and draws nothing. */
  isDrawable = false;

  constructor(
    readonly declaration: UniformNode,
    context: SamplerContext
  ) {
    this.kind = textureKindOf(declaration.type);
    const { copies, settings } = samplerCopies(declaration, context);
    this.copies = copies;
    const placeholder = this.textureOf('white');
    this.nodes = Array.from({ length: Math.max(1, declaration.arraySize ?? 0) }, () =>
      samplerNodeOf(declaration.type, placeholder)
    );
    if (context.readsSceneSamplers && settings.filter.includes('mipmap'))
      this.nodes.forEach(readThroughSceneSampler);
    this.set(undefined);
    for (const node of this.nodes) {
      if (node.textureBuildKey)
        node.boundBuild = {
          key: node.textureBuildKey(node.value),
          notifies: (material) =>
            material instanceof BoundNodeMaterial && material.readsFormatsFrom(this.formatReaders),
          changed: () => this.reportChange('in-place'),
        };
    }
  }

  /** The texture each element reads now. */
  get boundTextures(): readonly Texture[] {
    return this.nodes.map((node) => node.value as Texture);
  }

  /** What a function of the shader reads: a texture node, or an array of them. */
  get value(): Value {
    if (this.declaration.arraySize === undefined) return this.nodes[0]!;
    return { kind: 'array', count: this.nodes.length, element: (index) => this.element(index) } as ArrayValue;
  }

  /** The texture node of each element, which the program key reads. */
  get textureNodes(): readonly TextureNode[] {
    return this.nodes;
  }

  set(value: ParameterValue | undefined): void {
    const chosen = samplerTextures<Texture>(this.declaration, texturesOf(value));
    let changed = false;
    chosen.forEach((texture, index) => {
      const node = this.nodes[index]!;
      const next = this.textureOf(texture);
      if (node.value === next) return;
      // Three only asks for a new key on a material update (WebGLRenderer.js:2454).
      const previous = !changed && this.formatReaders.size ? textureKeyOf(node) : undefined;
      node.value = next;
      if (node.boundBuild && node.textureBuildKey) {
        // The old texture may have gained mipmaps since the last draw.
        changed ||= node.boundBuild.key !== node.textureBuildKey(next);
      }
      if (previous !== undefined) changed ||= previous !== textureKeyOf(node);
    });
    this.copies.release(this.nodes.map((node) => node.value));
    this.isDrawable = isDrawableWith(chosen);
    if (changed) this.reportChange();
  }

  /** Array elements can share a copy. Record every key before notifying the passes that read them. */
  private reportChange(change?: 'in-place'): void {
    for (const node of this.nodes) {
      if (node.boundBuild && node.textureBuildKey) node.boundBuild.key = node.textureBuildKey(node.value);
    }
    for (const reader of this.formatReaders) reader(change);
  }

  dispose(): void {
    this.copies.release([]);
  }

  private textureOf(chosen: Texture | DefaultTexture): Texture {
    if (typeof chosen !== 'string') return this.copies.copyOf(chosen);
    return sharedDefaultTexture(this.kind, chosen);
  }

  private element(index: Node | number): Value {
    if (typeof index === 'number') return this.nodes[index]!;
    return new SamplerChoice(this.nodes, index) as unknown as Value;
  }
}

/** The textures every sampler of `parameters` reads now. */
export function boundSamplerTextures(parameters: ReadonlyMap<string, TranspiledUniform>): Texture[] {
  const textures: Texture[] = [];
  for (const parameter of parameters.values())
    if (parameter instanceof SamplerBinding) textures.push(...parameter.boundTextures);
  return textures;
}

/** A render target's copy holds the target's bytes, so it decodes them as the target does. */
function copyColorSpace(copy: Texture, source: Texture, isSrgb: boolean): Texture['colorSpace'] {
  if (copy.isRenderTargetTexture) return source.colorSpace;
  return isSrgb && hasSrgbView(source) ? SRGBColorSpace : NoColorSpace;
}
