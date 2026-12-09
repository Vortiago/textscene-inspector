import * as THREE from 'three';
import { frontFacing, vec4 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { NodeMaterial } from 'three/webgpu';
import type { Float, Vec4 } from '../tslTypes.js';
import { emitTemplateStage, programResources } from '../template/emitTemplate.js';
import { ownTemplateStage } from '../template/link.js';
import type { RowBlock } from '../template/rowBlock.js';
import type { StageName } from '../template/stages.js';
import type { TemplateUniform } from '../template/templateUniforms.js';
import { vertexAttributes } from '../template/vulkanStage.js';
import { CANVAS_OCCLUDER_POLY_HEIGHT } from '../../godot/rendering/canvasRenderer.js';

/** Each one version of `canvas_occlusion.glsl` (`renderer_canvas_render_rd.cpp:1849`). */
export type OcclusionKind = 'positional' | 'directional';

const OCCLUSION_DEFINES: Readonly<Record<OcclusionKind, string>> = {
  positional: '\n#define MODE_SHADOW\n#define POSITIONAL_SHADOW\n',
  directional: '\n#define MODE_SHADOW\n',
};

/** One version of Godot's occluder pass: a material, its push constants and the occluder transforms. */
export interface OcclusionDraw {
  readonly material: NodeMaterial;
  /** The push constants by `constants.member`, `constants.z_far`. */
  readonly uniforms: ReadonlyMap<string, TemplateUniform>;
  /** `occluder_transforms`, which only the positional version reads. */
  readonly transforms: RowBlock | undefined;
}

const occlusionStage = (stage: StageName, kind: OcclusionKind) =>
  ownTemplateStage('canvas_occlusion.glsl', stage, OCCLUSION_DEFINES[kind]);

/** Vulkan's depth range of 0 to w in GL's clip space (`canvas_occlusion.glsl:67`). */
function glClip(position: Node): Node {
  const clip = position as unknown as Vec4;
  return vec4(clip.x, clip.y, clip.z.mul(2).sub(clip.w), clip.w) as unknown as Node;
}

/** Unflipped y: the atlas holds Godot's rows from GL row 0, and GL's CCW front is Vulkan's CW. */
export function occlusionDraw(kind: OcclusionKind): OcclusionDraw {
  const resources = programResources();
  const vertexStage = occlusionStage('vertex', kind);
  const vertex = emitTemplateStage(
    vertexStage,
    new Map(vertexAttributes(vertexStage)),
    { name: 'gl_Position', type: 'vec4' },
    resources
  );
  const fragment = emitTemplateStage(
    occlusionStage('fragment', kind),
    new Map([['gl_FrontFacing', frontFacing as unknown as Node]]),
    { name: 'distance_buf', type: 'float' },
    resources
  );
  const material = new NodeMaterial();
  material.vertexNode = glClip(vertex.result);
  material.fragmentNode = vec4(fragment.result as unknown as Float, 0, 0, 1) as unknown as Node;
  // The pass's pipeline: depth test LESS with writes, no blend (`renderer_canvas_render_rd.cpp:1906-1912`).
  Object.assign(material, {
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: true,
    depthFunc: THREE.LessDepth,
    blending: THREE.NoBlending,
    toneMapped: false,
  });
  return {
    material,
    uniforms: resources.uniforms.byName,
    transforms: resources.buffers.byName.get('occluder_transforms'),
  };
}

/** `segments` holds each edge's two points (`renderer_canvas_render_rd.cpp:1291-1366`). */
export function occluderGeometry(segments: ArrayLike<number>): THREE.BufferGeometry {
  const edges = Math.floor(segments.length / 4);
  const vertices = new Float32Array(edges * 12);
  const indices = new Uint16Array(edges * 6);
  for (let edge = 0; edge < edges; edge++) {
    const [ax, ay, bx, by] = [0, 1, 2, 3].map((lane) => segments[edge * 4 + lane]!) as [
      number,
      number,
      number,
      number,
    ];
    vertices.set(
      [
        ax,
        ay,
        CANVAS_OCCLUDER_POLY_HEIGHT,
        bx,
        by,
        CANVAS_OCCLUDER_POLY_HEIGHT,
        bx,
        by,
        -CANVAS_OCCLUDER_POLY_HEIGHT,
        ax,
        ay,
        -CANVAS_OCCLUDER_POLY_HEIGHT,
      ],
      edge * 12
    );
    const first = edge * 4;
    indices.set([first, first + 1, first + 2, first + 2, first + 3, first], edge * 6);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('vertex', new THREE.BufferAttribute(vertices, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  return geometry;
}
