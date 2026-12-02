import { DataTexture, FloatType, RedFormat, Vector4, type Texture } from 'three';
import { defaultTexture } from './defaultTextures.js';
import {
  ceil,
  clamp,
  dFdx,
  dFdy,
  dot,
  element,
  float,
  floor,
  fract,
  int,
  ivec2,
  log2,
  max,
  min,
  mix,
  mod,
  nodeObject,
  normalize,
  round,
  select,
  textureSize,
  uniform,
  vec2,
  vec4,
} from 'three/tsl';
import { TextureNode, type Node, type NodeBuilder, type UniformNode } from 'three/webgpu';
import type { BackBufferHint, UniformNode as ShaderUniform } from '../language/shaderTree.js';
import { SizeNode } from '../language/textureSize.js';
import type { TargetRows } from '../template/vulkanStage.js';
import type { Vec2, Vec4 } from '../tslTypes.js';
import { samplerSettings, type SamplerSettings } from './samplerTextures.js';
import { samplerState, type ProjectSampling } from './samplerState.js';
import type { TranspiledUniform } from './transpiledUniform.js';

/** Where Godot's viewport lies in the target's texture, and how the target holds its rows. */
interface ScreenPlace {
  readonly inTarget: UniformNode<'vec4', unknown>;
  readonly rows: TargetRows;
}

/** The uniform's filter and repeat, which the read applies itself over a buffer stored nearest. */
export interface ScreenSampling {
  readonly isNearest: boolean;
  readonly repeats: boolean;
  /** A mipmap filter: Godot's sampler then reads past level 0 (`material_storage.cpp:2475`). */
  readonly readsLevels: boolean;
  /** `use_nearest_mipmap_filter`: a mipmap filter picks one level, not a blend of two. */
  readonly picksNearestLevel: boolean;
  /** The most samples an anisotropic filter reads, 1 for any other filter. */
  readonly anisotropy: number;
}

function screenSamplingOf(settings: SamplerSettings, project: ProjectSampling): ScreenSampling {
  return {
    isNearest: settings.filter.startsWith('filter_nearest'),
    repeats: settings.repeat === 'repeat_enable',
    readsLevels: settings.filter.includes('mipmap'),
    picksNearestLevel: project.useNearestMipmapFilter,
    anisotropy: samplerState(settings, 2, project).anisotropy,
  };
}

/** Whether three gives a stored buffer's sampler the read's anisotropy (r187 `WebGLTextures.js:756-757`). */
export const readsThroughStoredSampler = (sampling: ScreenSampling): boolean =>
  sampling.anisotropy > 1 && !sampling.isNearest && !sampling.picksNearestLevel;

/** What a back buffer's texture holds beside Godot's texels. */
export interface BufferStore {
  /** The levels the texture holds: Godot's halvings down to 1 by 1, or its base alone. */
  readonly levels: 'halvings' | 'base';
  /** Whether a read past level 0 finds the level, or only Godot counts it. */
  readonly readsStoredLevels: boolean;
  /** Each texel as Godot stores it, from the texel the texture holds. */
  readonly decode?: (texel: Vec4) => Vec4;
  /** What Godot's compiler wraps a sampling call in, past the call's own read. */
  readonly wrapCall?: (call: Vec4) => Vec4;
  /** Whether the stored texture samples with Godot's linear anisotropic sampler, as no hand filter does. */
  readonly hasAnisotropicSampler?: boolean;
  /** Whether the texture holds floats, which filter only with `OES_texture_float_linear`. */
  readonly holdsFloats?: boolean;
}

/** Whether an implicit read of `store` takes the GPU's anisotropic sampler, not the hand filter. */
export const readsThroughGpuSampler = (
  store: BufferStore,
  sampling: ScreenSampling,
  filtersFloats: boolean
): boolean =>
  store.hasAnisotropicSampler === true &&
  (store.holdsFloats !== true || filtersFloats) &&
  readsThroughStoredSampler(sampling);

/** A float pair: TSL's types keep a join apart from other vec2 nodes. */
type Pair = Node<'vec2'>;

/** `NodeBuilder.getNodeProperties`, which three's types leave out. */
interface PropertyReader {
  getNodeProperties(node: Node): { outputNode?: Node | null };
}

const AS_STORED: BufferStore = { levels: 'base', readsStoredLevels: false };

class ScreenTextureNode extends TextureNode {
  place: ScreenPlace | null = null;
  sampling: ScreenSampling = {
    isNearest: true,
    repeats: false,
    readsLevels: false,
    picksNearestLevel: false,
    anisotropy: 1,
  };
  store: BufferStore = AS_STORED;
  /** A tap fetches one texel of a hand filter's footprint. */
  isTap = false;

  /** The node a clone reads through, which holds the buffer's place, sampling and store. */
  private get screenBase(): ScreenTextureNode {
    return this.getBase() as ScreenTextureNode;
  }

  /** Filters in the viewport's texels, as Godot's sampler does over a buffer of the viewport's size. */
  override setup(builder: NodeBuilder): Node | null | undefined {
    const base = this.screenBase;
    if (this.isTap || !base.place || this.uvNode === null) return super.setup(builder);
    if (!this.sampler) return this.fetched() as unknown as Node;
    if (this.isAnisotropicRead(builder)) return this.anisotropicRead();
    const texels = (this.uvNode as unknown as Pair).mul(this.levelSize(float(0) as never));
    if (this.gatherNode !== null) return this.gathered(texels) as unknown as Node;
    if (!base.sampling.readsLevels || !base.store.readsStoredLevels)
      return this.filtered(texels, float(0) as never) as unknown as Node;
    return this.throughLevels(texels) as unknown as Node;
  }

  /** TextureNode's own generate skips the output node that `setup` returns. */
  override generate(builder: NodeBuilder, output?: string | null): string {
    const properties = (builder as unknown as PropertyReader).getNodeProperties(this);
    if (properties.outputNode) return properties.outputNode.build(builder, output) as string;
    return super.generate(builder, output) as string;
  }

  /** Rows as stored: three's flip of a render target read (r187 `TextureNode.js:412`) is left out. */
  setupUV(_builder: NodeBuilder, uvNode: Node): Node {
    const place = this.screenBase.place;
    if (!place) return uvNode;
    const inTarget = place.inTarget as unknown as Vec4;
    if (!this.sampler) return this.texelInTarget(uvNode, inTarget, place.rows);
    const uv = inTarget.xy.add((uvNode as unknown as Vec4).xy.mul(inTarget.zw));
    return (place.rows === 'godot' ? uv : vec2(uv.x, uv.y.oneMinus())) as unknown as Node;
  }

  /** The size of Godot's viewport, which `SCREEN_PIXEL_SIZE` inverts, not of the target. */
  windowSize(level: Node): Node {
    const base = this.screenBase;
    const size = new SizeNode(base, level, 'ivec2') as unknown as Node;
    if (!base.place) return size;
    const inTarget = base.place.inTarget as unknown as Vec4;
    return ivec2(round(vec2(size as unknown as Vec2).mul(inTarget.zw))) as unknown as Node;
  }

  /** The call as Godot's compiler writes it (`shader_compiler.cpp:1388`). */
  wrappedCall(call: Node): Node {
    const { wrapCall } = this.screenBase.store;
    return wrapCall ? (wrapCall(call as unknown as Vec4) as unknown as Node) : call;
  }

  /** The levels of Godot's back buffer (`texture_storage.cpp:3669`). */
  windowLevelCount(): Node {
    if (this.screenBase.store.levels === 'base') return int(1) as unknown as Node;
    const size = vec2(this.windowSize(int(0) as unknown as Node) as unknown as Vec2);
    // Godot counts the halvings down to 1x1, not the levels with the base (`image.cpp:2863`).
    return int(max(floor(log2(max(size.x, size.y))), 1)) as unknown as Node;
  }

  /** The last level the uniform's sampler reads. */
  lastReadLevel(): Node {
    if (!this.screenBase.sampling.readsLevels) return float(0) as unknown as Node;
    return float(this.windowLevelCount() as never).sub(1) as unknown as Node;
  }

  /** The viewport's size in texels at `level`, as a float pair. */
  private levelSize(level: Node<'float'>): Pair {
    return vec2(this.windowSize(int(level) as unknown as Node) as unknown as Vec2) as unknown as Pair;
  }

  /** Vulkan's level: the call's own, or log2 of the longer texel derivative, then the bias and the clamp. */
  private levelOf(texels: Pair): Node<'float'> {
    const [dx, dy] = this.gradNode
      ? (this.gradNode as unknown as Pair[]).map((gradient) =>
          gradient.mul(this.levelSize(float(0) as never))
        )
      : [dFdx(texels), dFdy(texels)];
    // Half the log2 of the squared length (`lp_bld_sample.c:948`): `length(vec2(0))` is NaN on some drivers.
    const implicit = log2(max(dot(dx!, dx!), dot(dy!, dy!))).mul(0.5);
    const level = this.levelNode
      ? float(this.levelNode as never)
      : implicit.add((this.biasNode ?? 0) as never);
    return clamp(level, 0, this.lastReadLevel() as never) as unknown as Node<'float'>;
  }

  /** A mipmap filter's read: the nearest level, or a blend of the two around the level. */
  private throughLevels(texels: Pair): Vec4 {
    const level = this.levelOf(texels);
    const uv = this.uvNode as unknown as Pair;
    const at = (picked: Node<'float'>) => this.filtered(uv.mul(this.levelSize(picked)), picked);
    // Vulkan's nearest level is `ceil(level + 0.5) - 1`.
    if (this.screenBase.sampling.picksNearestLevel)
      return at(ceil(level.add(0.5)).sub(1) as unknown as Node<'float'>);
    const lower = floor(level) as unknown as Node<'float'>;
    const upper = min(lower.add(1), this.lastReadLevel() as never) as unknown as Node<'float'>;
    return mix(at(lower), at(upper), fract(level)) as unknown as Vec4;
  }

  /** An implicit or gradient read of an anisotropic hint, which the GPU's sampler of the buffer filters. */
  private isAnisotropicRead(builder: NodeBuilder): boolean {
    const { store, sampling } = this.screenBase;
    const { extensions } = builder.renderer as unknown as { extensions: { has(name: string): boolean } };
    return (
      readsThroughGpuSampler(store, sampling, extensions.has('OES_texture_float_linear')) &&
      this.levelNode === null &&
      this.gatherNode === null
    );
  }

  /** The stored buffer's sampler's read, as Godot's sampler filters it (`material_storage.cpp:2498`). */
  private anisotropicRead(): Node {
    const read = this.clone() as ScreenTextureNode;
    read.isTap = true;
    read.referenceNode = this.getBase();
    return this.decoded(read as unknown as Vec4) as unknown as Node;
  }

  /** The base filter over the texels of one level. */
  private filtered(texels: Pair, level: Node<'float'>): Vec4 {
    const size = this.levelSize(level);
    if (this.screenBase.sampling.isNearest) return this.tap(floor(texels), size, level);
    const corner = texels.sub(0.5);
    const first = floor(corner);
    const weight = corner.sub(first);
    const row = (dy: number) =>
      mix(
        this.tap(first.add(vec2(0, dy)), size, level),
        this.tap(first.add(vec2(1, dy)), size, level),
        weight.x
      );
    return mix(row(0), row(1), weight.y) as unknown as Vec4;
  }

  /** A `texelFetch` coordinate, in the viewport's texels, as the target's texel. */
  private texelInTarget(texel: Node, inTarget: Vec4, rows: TargetRows): Node {
    const level = this.levelNode ? int(this.levelNode as never) : int(0);
    const targetSize = vec2(
      textureSize(this.getBase() as unknown as Node, level as never) as unknown as Vec2
    );
    const inTargetTexel = round(inTarget.xy.mul(targetSize)).add(vec2(texel as unknown as Vec2));
    const row = rows === 'godot' ? inTargetTexel.y : targetSize.y.sub(1).sub(inTargetTexel.y);
    return ivec2(vec2(inTargetTexel.x, row)) as unknown as Node;
  }

  /** A `texelFetch`, its texel decoded. */
  private fetched(): Vec4 {
    const fetch = this.clone() as ScreenTextureNode;
    fetch.isTap = true;
    fetch.referenceNode = this.getBase();
    return this.decoded(fetch as unknown as Vec4);
  }

  /** The four texels around `texels` in Vulkan's gather order, each its gathered channel. */
  private gathered(texels: Pair): Vec4 {
    const level = float(0) as unknown as Node<'float'>;
    const size = this.levelSize(level);
    const first = floor(texels.sub(0.5));
    const channel = this.gatherNode as unknown as Node<'int'>;
    const read = (dx: number, dy: number): never =>
      element(this.tap(first.add(vec2(dx, dy)), size, level) as never, channel) as never;
    return vec4(read(0, 1), read(1, 1), read(1, 0), read(0, 0)) as unknown as Vec4;
  }

  private tap(texel: Pair, size: Pair, level: Node<'float'>): Vec4 {
    const base = this.screenBase;
    const kept = base.sampling.repeats ? mod(texel, size) : clamp(texel, vec2(0), size.sub(1));
    const tap = this.clone() as ScreenTextureNode;
    tap.isTap = true;
    tap.gatherNode = null;
    tap.gradNode = null;
    tap.biasNode = null;
    tap.levelNode = int(level) as unknown as Node;
    tap.referenceNode = base;
    // A fetch, not a read at the texel's centre: the stored sampler can filter, and a filter can blend.
    tap.sampler = false;
    tap.uvNode = ivec2(kept) as unknown as Node<'vec2'>;
    return this.decoded(tap as unknown as Vec4);
  }

  private decoded(texel: Vec4): Vec4 {
    const { decode } = this.screenBase.store;
    return decode ? decode(texel) : texel;
  }
}

// Godot fills its D16 depth default with the half float 1.0 (texture_storage.cpp:174-181).
const UNBOUND_DEPTH = 0x3c00 / 0xffff;

/** Godot's 4 by 4 depth default in three's depth, which the read turns back: the depth in red. */
function unboundDepth(): Texture {
  const texels = new Float32Array(16).fill(1 - UNBOUND_DEPTH);
  const depth = new DataTexture(texels, 4, 4, RedFormat, FloatType);
  depth.needsUpdate = true;
  return depth;
}

/** A back buffer as the frame fills it, and the texture Godot binds while the frame holds none. */
export interface BackBuffer {
  readonly store: BufferStore;
  readonly unbound: Texture;
}

// three's depth runs from 0 at the near plane, Godot's from 1 (`Projection::set_depth_correction`).
const godotDepth = (texel: Vec4): Vec4 => vec4(texel.x.oneMinus(), texel.yzw) as unknown as Vec4;

/** `normal_roughness_compatibility` (`scene_forward_clustered_inc.glsl:471`). */
function normalRoughnessCompatibility(read: Vec4): Vec4 {
  const stored = read.w;
  const roughness = select(stored.greaterThan(0.5), stored.oneMinus(), stored).div(127.0 / 255.0);
  return vec4(normalize(read.xyz.mul(2).sub(1)).mul(0.5).add(0.5), roughness) as unknown as Vec4;
}

/** A spatial frame's buffers: the screen with its levels, the depth, the prepass's normal-roughness. */
function spatialBackBuffer(hint: BackBufferHint): BackBuffer {
  switch (hint) {
    case 'hint_screen_texture':
      return {
        store: { levels: 'halvings', readsStoredLevels: true, hasAnisotropicSampler: true },
        unbound: defaultTexture('flat', 'black'),
      };
    case 'hint_depth_texture':
      return {
        store: {
          levels: 'base',
          readsStoredLevels: false,
          decode: godotDepth,
          hasAnisotropicSampler: true,
          holdsFloats: true,
        },
        unbound: unboundDepth(),
      };
    case 'hint_normal_roughness_texture':
      return {
        store: { ...AS_STORED, wrapCall: normalRoughnessCompatibility, hasAnisotropicSampler: true },
        unbound: defaultTexture('flat', 'normal'),
      };
  }
}

/** A spatial frame's buffer (render_forward_clustered.cpp:3493-3523), else a canvas group's. */
export function backBufferOf(shaderType: string | undefined, hint: BackBufferHint): BackBuffer {
  if (shaderType === 'spatial') return spatialBackBuffer(hint);
  return {
    store: { levels: 'halvings', readsStoredLevels: false },
    unbound: defaultTexture('flat', 'white'),
  };
}

/** The filter defaults of the shader type and the project's, which a uniform's hints override. */
export interface BackBufferSampling {
  readonly defaults: SamplerSettings;
  readonly sampling: ProjectSampling;
}

/** A back buffer hint's uniform, read with its own sampler (shader_compiler.cpp:926-940). */
export class BackBufferBinding implements TranspiledUniform {
  readonly isDrawable = true;
  readonly hint: BackBufferHint;
  readonly sampling: ScreenSampling;
  private readonly node: ScreenTextureNode;
  private readonly unboundNode: ScreenTextureNode;

  private readonly unbound: Texture;

  /** The binding owns the buffer's unbound texture. */
  constructor(
    readonly declaration: ShaderUniform,
    { defaults, sampling }: BackBufferSampling,
    { store, unbound }: BackBuffer
  ) {
    this.hint = declaration.hint as BackBufferHint;
    this.unbound = unbound;
    this.sampling = screenSamplingOf(samplerSettings(declaration, defaults), sampling);
    this.node = this.screenNode(store);
    this.unboundNode = this.screenNode(store);
  }

  private screenNode(store: BufferStore): ScreenTextureNode {
    const node = nodeObject(new ScreenTextureNode(this.unbound)) as unknown as ScreenTextureNode;
    node.sampling = this.sampling;
    node.store = store;
    return node;
  }

  /** What a function of the shader reads. */
  get value(): TextureNode {
    return this.node;
  }

  /** What a function reads in a pass that binds no render buffers: the unbound default. */
  get unboundValue(): TextureNode {
    return this.unboundNode;
  }

  /** The texture nodes, which the program key reads. */
  get textureNodes(): readonly TextureNode[] {
    return [this.node, this.unboundNode];
  }

  /** The material never sets a back buffer (`material_storage.cpp:886`). */
  set(): void {}

  /** Reads Godot's viewport where `inTarget` places it in a target of `rows`. */
  place(inTarget: ScreenPlace['inTarget'], rows: TargetRows): void {
    this.node.place = { inTarget, rows };
    this.unboundNode.place = { inTarget, rows };
  }

  /** Binds `texture`, or the unbound default for null. */
  bind(texture: Texture | null): void {
    this.node.value = texture ?? this.unbound;
  }

  dispose(): void {
    this.unbound.dispose();
  }
}

/** Places each back buffer of `parameters` in the whole target three draws into, in Godot's rows. */
export function placeInWholeTarget(parameters: ReadonlyMap<string, TranspiledUniform>): void {
  const wholeTarget = uniform(new Vector4(0, 0, 1, 1));
  for (const parameter of parameters.values())
    if (parameter instanceof BackBufferBinding)
      parameter.place(wholeTarget, parameter.hint === 'hint_screen_texture' ? 'godot' : 'flipped');
}
