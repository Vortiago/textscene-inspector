import { DataTexture, FloatType, RedFormat, type Texture } from 'three';
import { defaultTexture } from './defaultTextures.js';
import {
  clamp,
  element,
  float,
  floor,
  int,
  ivec2,
  log2,
  max,
  mix,
  mod,
  nodeObject,
  round,
  textureSize,
  vec2,
  vec4,
} from 'three/tsl';
import { TextureNode, type Node, type NodeBuilder, type UniformNode } from 'three/webgpu';
import type { BackBufferHint, UniformNode as ShaderUniform } from '../language/shaderTree.js';
import { SizeNode } from '../language/textureSize.js';
import type { TargetRows } from '../template/vulkanStage.js';
import type { Vec2, Vec4 } from '../tslTypes.js';
import { samplerSettings, type SamplerSettings } from './samplerTextures.js';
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
}

/** A buffer has no mip levels, so a mipmap filter reads level 0 with its base filter. */
function screenSamplingOf(settings: SamplerSettings): ScreenSampling {
  return {
    isNearest: settings.filter.startsWith('filter_nearest'),
    repeats: settings.repeat === 'repeat_enable',
    readsLevels: settings.filter.includes('mipmap'),
  };
}

/** `NodeBuilder.getNodeProperties`, which three's types leave out. */
interface PropertyReader {
  getNodeProperties(node: Node): { outputNode?: Node | null };
}

class ScreenTextureNode extends TextureNode {
  place: ScreenPlace | null = null;
  sampling: ScreenSampling = { isNearest: true, repeats: false, readsLevels: false };
  /** A tap reads one texel at its centre, so the buffer's nearest filter returns it unchanged. */
  isTap = false;

  /** Filters in the viewport's texels, as Godot's sampler does over a buffer of the viewport's size. */
  override setup(builder: NodeBuilder): Node | null | undefined {
    const base = this.getBase() as ScreenTextureNode;
    if (this.isTap || !base.place || !this.sampler || this.uvNode === null) return super.setup(builder);
    const size = vec2(textureSize(base as unknown as Node) as unknown as Vec2).mul(
      (base.place.inTarget as unknown as Vec4).zw
    );
    const texels = (this.uvNode as unknown as Vec2).mul(size);
    if (this.gatherNode !== null) return this.gathered(texels as unknown as Vec2, size) as unknown as Node;
    if (base.sampling.isNearest) return this.tap(floor(texels), size) as unknown as Node;
    const corner = texels.sub(0.5);
    const first = floor(corner);
    const weight = corner.sub(first);
    const row = (dy: number) =>
      mix(this.tap(first.add(vec2(0, dy)), size), this.tap(first.add(vec2(1, dy)), size), weight.x);
    return mix(row(0), row(1), weight.y) as unknown as Node;
  }

  /** TextureNode's own generate skips the output node that `setup` returns. */
  override generate(builder: NodeBuilder, output?: string | null): string {
    const properties = (builder as unknown as PropertyReader).getNodeProperties(this);
    if (properties.outputNode) return properties.outputNode.build(builder, output) as string;
    return super.generate(builder, output) as string;
  }

  /** Rows as stored: three's flip of a render target read (r187 `TextureNode.js:412`) is left out. */
  setupUV(_builder: NodeBuilder, uvNode: Node): Node {
    const place = (this.getBase() as ScreenTextureNode).place;
    if (!place) return uvNode;
    const inTarget = place.inTarget as unknown as Vec4;
    if (!this.sampler) return this.texelInTarget(uvNode, inTarget, place.rows);
    const uv = inTarget.xy.add((uvNode as unknown as Vec4).xy.mul(inTarget.zw));
    return (place.rows === 'godot' ? uv : vec2(uv.x, uv.y.oneMinus())) as unknown as Node;
  }

  /** The size of Godot's viewport, which `SCREEN_PIXEL_SIZE` inverts, not of the target. */
  windowSize(level: Node): Node {
    const base = this.getBase() as ScreenTextureNode;
    const size = new SizeNode(base, level, 'ivec2') as unknown as Node;
    if (!base.place) return size;
    const inTarget = base.place.inTarget as unknown as Vec4;
    return ivec2(round(vec2(size as unknown as Vec2).mul(inTarget.zw))) as unknown as Node;
  }

  /** The levels of Godot's back buffer (`texture_storage.cpp:3669`). */
  windowLevelCount(): Node {
    const size = vec2(this.windowSize(int(0) as unknown as Node) as unknown as Vec2);
    // Godot counts the halvings down to 1x1, not the levels with the base (`image.cpp:2863`).
    return int(max(floor(log2(max(size.x, size.y))), 1)) as unknown as Node;
  }

  /** The last level the uniform's sampler reads. */
  lastReadLevel(): Node {
    if (!(this.getBase() as ScreenTextureNode).sampling.readsLevels) return float(0) as unknown as Node;
    return float(this.windowLevelCount() as never).sub(1) as unknown as Node;
  }

  /** A `texelFetch` coordinate, in the viewport's texels, as the target's texel. */
  private texelInTarget(texel: Node, inTarget: Vec4, rows: TargetRows): Node {
    const targetSize = vec2(textureSize(this.getBase() as unknown as Node) as unknown as Vec2);
    const inTargetTexel = round(inTarget.xy.mul(targetSize)).add(vec2(texel as unknown as Vec2));
    const row = rows === 'godot' ? inTargetTexel.y : targetSize.y.sub(1).sub(inTargetTexel.y);
    return ivec2(vec2(inTargetTexel.x, row)) as unknown as Node;
  }

  /** The four texels around `texels` in Vulkan's gather order, each its gathered channel. */
  private gathered(texels: Vec2, size: Node<'vec2'>): Vec4 {
    const first = floor(texels.sub(0.5));
    const channel = this.gatherNode as unknown as Node<'int'>;
    const read = (dx: number, dy: number): never =>
      element(this.tap(first.add(vec2(dx, dy)), size) as never, channel) as never;
    return vec4(read(0, 1), read(1, 1), read(1, 0), read(0, 0)) as unknown as Vec4;
  }

  private tap(texel: Node<'vec2'>, size: Node<'vec2'>): Vec4 {
    const base = this.getBase() as ScreenTextureNode;
    const kept = base.sampling.repeats ? mod(texel, size) : clamp(texel, vec2(0), size.sub(1));
    const tap = this.clone() as ScreenTextureNode;
    tap.isTap = true;
    tap.gatherNode = null;
    tap.referenceNode = base;
    tap.uvNode = kept.add(0.5).div(size);
    return tap as unknown as Vec4;
  }
}

/**
 * Godot fills its unbound depth, a D16 texture, with the half float 1.0 (`texture_storage.cpp:174-181`),
 * so a read gives the bits 0x3C00 as a fraction of 0xFFFF.
 */
const UNBOUND_DEPTH = 0x3c00 / 0xffff;

/** Godot's 4 by 4 depth default, as a depth read sees it: the depth in red, then 0, 0 and 1. */
function unboundDepth(): Texture {
  const texels = new Float32Array(16).fill(UNBOUND_DEPTH);
  const depth = new DataTexture(texels, 4, 4, RedFormat, FloatType);
  depth.needsUpdate = true;
  return depth;
}

/**
 * The texture Godot binds while the frame holds no `hint`'s buffer: a spatial shader reads
 * `render_forward_clustered.cpp:3493-3523`'s, a canvas item white (`renderer_canvas_render_rd.cpp:436`).
 */
export function unboundBackBuffer(shaderType: string | undefined, hint: BackBufferHint): Texture {
  if (shaderType !== 'spatial') return defaultTexture('flat', 'white');
  if (hint === 'hint_depth_texture') return unboundDepth();
  return defaultTexture('flat', hint === 'hint_normal_roughness_texture' ? 'normal' : 'black');
}

/**
 * A uniform of a back buffer hint: Godot reads `color_buffer`, `depth_buffer` or
 * `normal_roughness_buffer` instead (`shader_compiler.cpp:926-940`), with the uniform's own sampler.
 */
export class BackBufferBinding implements TranspiledUniform {
  readonly isDrawable = true;
  readonly hint: BackBufferHint;
  readonly sampling: ScreenSampling;
  private readonly node: ScreenTextureNode;

  /** `unbound` is the texture Godot binds while the frame holds no such buffer; the binding owns it. */
  constructor(
    readonly declaration: ShaderUniform,
    defaults: SamplerSettings,
    private readonly unbound: Texture
  ) {
    this.hint = declaration.hint as BackBufferHint;
    this.sampling = screenSamplingOf(samplerSettings(declaration, defaults));
    this.node = nodeObject(new ScreenTextureNode(unbound)) as unknown as ScreenTextureNode;
    this.node.sampling = this.sampling;
  }

  /** What a function of the shader reads. */
  get value(): TextureNode {
    return this.node;
  }

  /** The texture node, which the program key reads. */
  get textureNodes(): readonly TextureNode[] {
    return [this.node];
  }

  /** The material never sets a back buffer (`material_storage.cpp:886`). */
  set(): void {}

  /** Reads Godot's viewport where `inTarget` places it in a target of `rows`. */
  place(inTarget: ScreenPlace['inTarget'], rows: TargetRows): void {
    this.node.place = { inTarget, rows };
  }

  /** Binds `texture`, or the unbound default for null. */
  bind(texture: Texture | null): void {
    this.node.value = texture ?? this.unbound;
  }

  dispose(): void {
    this.unbound.dispose();
  }
}
