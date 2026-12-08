import * as THREE from 'three';
import { int, varyingProperty, vec4, vertexIndex } from 'three/tsl';
import type { Node, TextureNode } from 'three/webgpu';
import { NodeMaterial } from 'three/webgpu';
import { fragCoord } from '../sky/transpileSky.js';
import { emitTemplateStage, programResources } from '../template/emitTemplate.js';
import { ownTemplateStage } from '../template/link.js';
import type { StageName } from '../template/stages.js';
import type { TemplateUniform } from '../template/templateUniforms.js';
import type { Vec4 } from '../tslTypes.js';

/** The two defines of a Forward+ tone map variant (`tone_mapper.cpp:78-81`), multiview left out. */
export interface ToneMapVariant {
  /** `glow_use_bicubic_upscale`: `USE_GLOW_FILTER_BICUBIC`. */
  readonly usesBicubicGlow: boolean;
  /** A colour correction from a 1D texture: `USE_1D_LUT`. */
  readonly usesOneDimensionalLut: boolean;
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

/** Godot's clip y points down: the triangle's top row is three's bottom one. */
function glClip(position: Node): Node {
  const clip = position as unknown as Vec4;
  return vec4(clip.x, clip.y.negate(), clip.z, clip.w) as unknown as Node;
}

/** The pass draws one triangle of three vertices, as `draw_list_draw(draw_list, false, 1u, 3u)`. */
function triangle(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
  return geometry;
}

/** The `tonemap.glsl` variant `variant`, with blending, depth and culling off as Godot's pipeline has them. */
export function toneMapDraw(variant: ToneMapVariant): ToneMapDraw {
  const defines = definesOf(variant);
  const stage = (name: StageName) => ownTemplateStage('effects/tonemap.glsl', name, defines);
  const resources = programResources();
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
      ['uv_interp', uvInterp],
      ['gl_FragCoord', fragCoord(false)],
    ]),
    { name: 'frag_color', type: 'vec4' },
    resources
  );
  const material = new NodeMaterial();
  material.vertexNode = glClip(vertex.result);
  material.fragmentNode = fragment.result;
  Object.assign(material, {
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(triangle(), material);
  mesh.frustumCulled = false;
  return { mesh, uniforms: resources.uniforms.byName, textures: resources.textures };
}
