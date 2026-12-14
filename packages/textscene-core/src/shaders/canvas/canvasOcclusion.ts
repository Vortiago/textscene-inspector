import * as THREE from 'three';
import { Fn, frontFacing, screenSize, vec4 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { NodeMaterial } from 'three/webgpu';
import type { Float, Vec2, Vec4 } from '../tslTypes.js';
import { emitTemplateStage, programResources, type ProgramResources } from '../template/emitTemplate.js';
import { ownTemplateStage } from '../template/link.js';
import type { RowBlock } from '../template/rowBlock.js';
import type { StageName } from '../template/stages.js';
import type { TemplateUniform } from '../template/templateUniforms.js';
import { vertexAttributes, type ClipStep } from '../template/vulkanStage.js';
import type { TemplateStageNode } from '../template/templateTree.js';
import { rectangularLineStep } from './rectangularLineStep.js';
import { CANVAS_OCCLUDER_POLY_HEIGHT } from '../../godot/rendering/canvasRenderer.js';
import type { Transform2DColumns } from '../../godot/math/transform2d.js';
import { writeMat2x4 } from './canvasLights.js';

/** Each one version of `canvas_occlusion.glsl` (`renderer_canvas_render_rd.cpp:1849-1855`). */
export type OcclusionKind = 'positional' | 'directional' | 'sdf';

const OCCLUSION_DEFINES: Readonly<Record<OcclusionKind, string>> = {
  positional: '\n#define MODE_SHADOW\n#define POSITIONAL_SHADOW\n',
  directional: '\n#define MODE_SHADOW\n',
  sdf: '\n#define MODE_SDF\n',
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
  return occlusionDrawStepped(kind, null);
}

/** The SDF version for an open polygon's `rectangularLines`: Vulkan rasterises a 1 px line as a rectangle. */
export function sdfLinesDraw(): OcclusionDraw {
  return occlusionDrawStepped('sdf', (resources, vertexStage) =>
    rectangularLineStep(
      { resources, parameterValues: [] },
      vertexStage,
      screenSize as unknown as Vec2,
      GL_POSITION
    )
  );
}

const GL_POSITION = { name: 'gl_Position', type: 'vec4' };

/** What moves the clip position of a version, built from its resources and its vertex stage. */
type ClipStepOf = (resources: ProgramResources, vertexStage: TemplateStageNode) => ClipStep;

function occlusionDrawStepped(kind: OcclusionKind, stepOf: ClipStepOf | null): OcclusionDraw {
  const resources = programResources();
  const vertexStage = occlusionStage('vertex', kind);
  const vertex = emitTemplateStage(
    vertexStage,
    new Map(vertexAttributes(vertexStage)),
    GL_POSITION,
    resources
  );
  const step = stepOf?.(resources, vertexStage);
  const fragment = emitTemplateStage(
    occlusionStage('fragment', kind),
    new Map([['gl_FrontFacing', frontFacing as unknown as Node]]),
    { name: kind === 'sdf' ? 'sdf_buf' : 'distance_buf', type: 'float' },
    resources
  );
  const material = new NodeMaterial();
  material.vertexNode = glClip(step ? stepped(vertex.result, step) : vertex.result);
  material.fragmentNode = vec4(fragment.result as unknown as Float, 0, 0, 1) as unknown as Node;
  // A shadow pass tests LESS with writes, the SDF pass reads no depth, and neither blends (`:1906-1916`).
  const usesDepth = kind !== 'sdf';
  Object.assign(material, {
    side: THREE.DoubleSide,
    depthTest: usesDepth,
    depthWrite: usesDepth,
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

/** `position` after `step`, built once. */
function stepped(position: Node, step: ClipStep): Node {
  return Fn(() => {
    const clip = (position as unknown as Vec4).toVar();
    step(clip as unknown as Vec4);
    return clip;
  })() as unknown as Node;
}

type Uniforms = OcclusionDraw['uniforms'];

/** The push constant `name` of a `canvas_occlusion.glsl` draw. @perFrame */
export function uniformOf<T>(uniforms: Uniforms, name: string): { value: T } {
  const uniform = uniforms.get(name);
  if (!uniform || !('value' in uniform))
    throw new Error(`expected the push constant ${name} in canvas_occlusion.glsl, found none`);
  return uniform as unknown as { value: T };
}

/** `mat2x4` scratch for `setMat2x4`, held as the zero-padded `mat4` of `withSquareMatrices`. */
const mat2x4Words = new Float32Array(16);

/** Writes `transform` into the `mat2x4` push constant `name`. @perFrame */
export function setMat2x4(uniforms: Uniforms, name: string, transform: Transform2DColumns): void {
  writeMat2x4(mat2x4Words, 0, transform);
  uniformOf<THREE.Matrix4>(uniforms, name).value.fromArray(mat2x4Words);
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
