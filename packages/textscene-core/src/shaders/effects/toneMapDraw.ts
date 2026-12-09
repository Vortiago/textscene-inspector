import * as THREE from 'three';
import { GLOW_LEVELS } from '../../godot/rendering/environment/glow.js';
import {
  int,
  screenCoordinate,
  screenSize,
  sRGBTransferEOTF,
  varyingProperty,
  vec2,
  vec4,
  vertexIndex,
} from 'three/tsl';
import type { Node, TextureNode } from 'three/webgpu';
import { NodeMaterial } from 'three/webgpu';
import { readAsStored, readRowsReversed } from '../language/readAsStored.js';
import { emitTemplateStage, programResources } from '../template/emitTemplate.js';
import { ownTemplateStage } from '../template/link.js';
import type { StageName } from '../template/stages.js';
import type { TemplateUniform } from '../template/templateUniforms.js';
import type { Vec2, Vec3, Vec4 } from '../tslTypes.js';
import { placeholderOf } from '../template/placeholderTextures.js';
import { levelTexturesOf, samplerNodeOf } from '../uniforms/samplerNodes.js';

/** The name a draw binds glow level `level` by: `source_glow` itself for the first. */
export const glowLevelName = (level: number) => (level === 0 ? 'source_glow' : `source_glow#${level}`);

/** A Forward+ tone map variant: its two defines (`tone_mapper.cpp:78-81`) and its alpha. */
export interface ToneMapVariant {
  /** `glow_use_bicubic_upscale`: `USE_GLOW_FILTER_BICUBIC`. */
  readonly usesBicubicGlow: boolean;
  /** A colour correction from a 1D texture: `USE_1D_LUT`. */
  readonly usesOneDimensionalLut: boolean;
  /** Writes alpha 1, as a WebGL canvas always shows alpha (`renderer_compositor_rd.cpp:138`). */
  readonly isOpaque: boolean;
  /** Whether `source_color` is a chain target, which stores Godot's top row first. */
  readonly isFrameTopFirst: boolean;
  /** Whether the target's SRGB8_ALPHA8 storage encodes on write, so the pass hands it the decode. */
  readonly isEncodedOnWrite: boolean;
  /** `params.flags`, folded as a literal. */
  readonly flags: number;
  /** `params.tonemapper`, folded as a literal. */
  readonly toneMapper: number;
  /** `params.glow_mode`, folded as a literal. */
  readonly glowMode: number;
  /** A bit for each glow level weighed above `tonemap.glsl:380`'s epsilon: the rest fold as zero. */
  readonly weighedGlowLevels: number;
}

// Literals, not Godot's push constants: SwiftShader runs each path a uniform flag skips.
const FLAGS = 'params.flags';
const TONE_MAPPER = 'params.tonemapper';
const GLOW_MODE = 'params.glow_mode';
const GLOW_WEIGHTS = 'params.glow_levels';
const SPECIALISED_MEMBERS: ReadonlySet<string> = new Set([FLAGS, TONE_MAPPER, GLOW_MODE, GLOW_WEIGHTS]);

/**
 * A number per variant, for the draw cache.
 * @perFrame
 */
export function toneMapVariantKey(variant: ToneMapVariant): number {
  const switches =
    Number(variant.usesBicubicGlow) |
    (Number(variant.usesOneDimensionalLut) << 1) |
    (Number(variant.isOpaque) << 2) |
    (Number(variant.isFrameTopFirst) << 3) |
    (Number(variant.isEncodedOnWrite) << 4);
  const literals = variant.flags + 256 * (variant.toneMapper + 8 * variant.glowMode);
  return switches + 32 * (literals + 256 * 8 * 8 * variant.weighedGlowLevels);
}

/** One draw of `tonemap.glsl`: its triangle, its push constants by `params.member`, and its samplers. */
export interface ToneMapDraw {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, NodeMaterial>;
  readonly uniforms: ReadonlyMap<string, TemplateUniform>;
  readonly textures: ReadonlyMap<string, TextureNode>;
}

function definesOf({ usesBicubicGlow, usesOneDimensionalLut }: ToneMapVariant): string {
  return `\n${usesBicubicGlow ? '#define USE_GLOW_FILTER_BICUBIC\n' : ''}${usesOneDimensionalLut ? '#define USE_1D_LUT\n' : ''}`;
}

/** The pass draws one triangle of three vertices, as `draw_list_draw(draw_list, false, 1u, 3u)`. */
function triangle(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
  return geometry;
}

const TEMPLATE = 'effects/tonemap.glsl';

/** The `tonemap.glsl` variant `variant`, with blending, depth and culling off as in Godot's pipeline. */
export function toneMapDraw(variant: ToneMapVariant): ToneMapDraw {
  const defines = definesOf(variant);
  const stage = (name: StageName) => ownTemplateStage(TEMPLATE, name, defines);
  const resources = programResources({ specialisedMembers: SPECIALISED_MEMBERS });
  resources.uniforms.presetSpecialisation(FLAGS, variant.flags);
  resources.uniforms.presetSpecialisation(TONE_MAPPER, variant.toneMapper);
  resources.uniforms.presetSpecialisation(GLOW_MODE, variant.glowMode);
  for (let level = 0; level < GLOW_LEVELS; level++)
    if (!(variant.weighedGlowLevels & (1 << level)))
      resources.uniforms.presetSpecialisation(`${GLOW_WEIGHTS}[${level}]`, 0);
  levelTexturesOf(placeholderOf('texture2D'), GLOW_LEVELS).forEach((node, level) =>
    resources.textures.set(glowLevelName(level), node)
  );
  const source = samplerNodeOf('flat', placeholderOf('texture2D'));
  resources.textures.set('source_color', source);
  const uvInterp = varyingProperty('vec2', 'uv_interp') as unknown as Node;
  const vertex = emitTemplateStage(
    stage('vertex'),
    new Map([
      ['gl_VertexIndex', int(vertexIndex) as unknown as Node],
      ['uv_interp', uvInterp],
    ]),
    { name: 'gl_Position', type: 'vec4' },
    resources
  );
  const fragment = emitTemplateStage(
    stage('fragment'),
    new Map([
      ['uv_interp', pixelCentreUv(uvInterp, source)],
      ['gl_FragCoord', topFirstFragCoord(source)],
    ]),
    { name: 'frag_color', type: 'vec4' },
    resources
  );
  // The pass writes WebGL's bottom-first rows, so a target of the chain, stored top first, reads reversed.
  for (const texture of resources.textures.values()) readAsStored(texture);
  for (const name of chainTexturesOf(variant)) {
    const texture = resources.textures.get(name);
    if (texture) readRowsReversed(texture);
  }
  const material = new NodeMaterial();
  // Unflipped: Godot's clip rows and texture rows both start at the top, and WebGL's both at the bottom.
  material.vertexNode = vertex.result;
  const color = fragment.result as unknown as Vec4;
  const rgb = variant.isEncodedOnWrite ? (sRGBTransferEOTF(color.rgb) as unknown as Vec3) : color.rgb;
  material.fragmentNode = vec4(rgb, variant.isOpaque ? 1 : color.a) as unknown as Node;
  Object.assign(material, {
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(triangle(), material);
  mesh.frustumCulled = false;
  mesh.name = TEMPLATE;
  return {
    mesh,
    uniforms: resources.uniforms.byName,
    textures: resources.textures,
  };
}

/** `uv_interp` at its texel's centre: the varying drifts 3e-5 texel and flips ties at `tonemap.glsl:585`. */
function pixelCentreUv(uvInterp: Node, source: TextureNode): Node {
  const size = vec2(source.size(int(0)) as unknown as Vec2);
  return (uvInterp as unknown as Vec2).mul(size).floor().add(0.5).div(size) as unknown as Node;
}

/** Godot's `gl_FragCoord`, row 0 at the top of `source`: a replayed draw leaves three's screen size stale. */
function topFirstFragCoord(source: TextureNode): Node {
  const rowUp = screenSize.y.sub(screenCoordinate.y);
  const height = vec2(source.size(int(0)) as unknown as Vec2).y;
  return vec4(screenCoordinate.x, height.sub(rowUp), 0, 1) as unknown as Node;
}

/** The textures the chain draws: the glow, and the frame after a depth of field. */
function chainTexturesOf({ isFrameTopFirst }: ToneMapVariant): string[] {
  const glowLevels = Array.from({ length: GLOW_LEVELS }, (_, level) => glowLevelName(level));
  return isFrameTopFirst ? [...glowLevels, 'source_color'] : glowLevels;
}
