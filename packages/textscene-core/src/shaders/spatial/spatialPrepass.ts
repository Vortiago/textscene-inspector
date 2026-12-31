import * as THREE from 'three';
import { Fn, uniform, vec4 } from 'three/tsl';
import type { Vec4 } from '../tslTypes.js';
import { prepassView } from '../pipeline/prepassView.js';
import type { Node, UniformNode } from 'three/webgpu';
import { DEPTH_PREPASS_OPAQUE_THRESHOLD } from '../../godot/rendering/opaquePrepass.js';
import { colourDepthOf } from '../pipeline/colourDepth.js';
import { copyWireframe } from '../pipeline/debugSurfaces.js';
import type { PrepassDraw } from '../pipeline/depthPrepass.js';
import { copyPolygonMode } from '../pipeline/polygonMode.js';
import type { Renderer } from '../preprocessor/renderingMethod.js';
import type { TemplateUniform } from '../template/templateUniforms.js';
import { inPass } from '../uniforms/programKey.js';
import { BoundNodeMaterial, type MaterialShader } from '../uniforms/boundMaterial.js';
import { spatialPassMembership, type SpatialPipeline } from './spatialPipeline.js';
import { setPosition, type EmittedStages } from './emittedStages.js';
import { DEPTH_MATERIAL_EXCLUDED_FLAGS } from '../../godot/rendering/forwardClustered.js';

/** Which surfaces a renderer's depth prepass draws, and which it draws with the default material. */
interface PrepassRule {
  readonly drawsOwnDepth: (pipeline: SpatialPipeline) => boolean;
  readonly drawsAlphaSurface: (pipeline: SpatialPipeline) => boolean;
}

/**
 * Whether a surface keeps off Godot's shared default material in a depth draw.
 * @canonical a spatial surface off the shared depth material
 */
export const drawsOwnDepthMaterial = (pipeline: SpatialPipeline): boolean =>
  DEPTH_MATERIAL_EXCLUDED_FLAGS.some((flag) => pipeline.depthFlags.has(flag));

/** Each renderer's rule. Mobile draws no depth prepass. */
const PREPASS_RULES: Readonly<Record<Renderer, PrepassRule | null>> = {
  // `scene_shader_forward_clustered.h:288-298`.
  forward_plus: {
    drawsOwnDepth: drawsOwnDepthMaterial,
    drawsAlphaSurface: (pipeline) => spatialPassMembership(pipeline).depthInAlphaPass,
  },
  // Its own shader, and no alpha antialiasing surface (`rasterizer_scene_gles3.cpp:242-269, 3124-3143`).
  gl_compatibility: {
    drawsOwnDepth: () => true,
    drawsAlphaSurface: (pipeline) =>
      pipeline.usesDepthPrepassAlpha && spatialPassMembership(pipeline).depthInAlphaPass,
  },
  mobile: null,
};

/** The parts of a transpiled program the prepass draws with. */
export interface PrepassProgram {
  /** A new emit of both stages of the depth variant, or of the depth variant `defines` names. */
  readonly depthStages: (defines?: string) => EmittedStages;
  /** The defines of the depth variant a paraboloid shadow draws, null for none. */
  readonly paraboloidDefines: string | null;
  /** A new emit of both stages of the variant that writes normal and roughness, null for none. */
  readonly normalRoughnessStages: (() => EmittedStages) | null;
  readonly shader: MaterialShader;
  readonly uniforms: ReadonlyMap<string, TemplateUniform>;
  /** The uniform the depth variant cuts alpha at. */
  readonly threshold: string;
  /** Whether the surface it replaces decides if the prepass draws it. */
  readonly isReplacement: boolean;
}

const drawsDepth = (
  { transparent }: BoundNodeMaterial,
  pipeline: SpatialPipeline,
  { drawsAlphaSurface }: PrepassRule,
  { isReplacement }: PrepassProgram
): boolean => !transparent || isReplacement || drawsAlphaSurface(pipeline);

/** What `renderer`'s depth prepass draws of a transpiled surface: null keeps it out. */
export function spatialPrepassDraw(
  material: BoundNodeMaterial,
  pipeline: SpatialPipeline,
  renderer: Renderer,
  program: PrepassProgram
): PrepassDraw | null {
  const rule = PREPASS_RULES[renderer];
  if (!rule || !drawsDepth(material, pipeline, rule, program)) return null;
  if (rule.drawsOwnDepth(pipeline)) return builtAtFirstDraw(() => ownDepthMaterial(material, program));
  // render_forward_clustered.cpp:358-379
  const depthWithNormals = pipeline.writesDepth
    ? builtAtFirstDraw(() => ownDepthMaterial(material, program))
    : undefined;
  return builtAtFirstDraw(() => defaultDepthMaterial(material, program), depthWithNormals);
}

/** What the normal-roughness prepass draws of a transpiled surface: those the depth prepass draws. */
export function spatialNormalRoughnessDraw(
  material: BoundNodeMaterial,
  pipeline: SpatialPipeline,
  renderer: Renderer,
  program: PrepassProgram
): PrepassDraw | null {
  const rule = PREPASS_RULES[renderer];
  const stages = program.normalRoughnessStages;
  if (!stages || !rule || !drawsDepth(material, pipeline, rule, program)) return null;
  return builtAtFirstDraw(() => normalRoughnessMaterial(material, program, stages));
}

/** @notPerFrame a surface builds its prepass draw once */
export function builtAtFirstDraw(build: () => THREE.Material, depthWithNormals?: PrepassDraw): PrepassDraw {
  let depth: THREE.Material | undefined;
  return {
    depthWithNormals,
    get material() {
      depth ??= build();
      return depth;
    },
  };
}

/** Godot's default material in the depth variant: the surface's vertex stage, and back faces culled. */
function defaultDepthMaterial(material: BoundNodeMaterial, program: PrepassProgram): BoundNodeMaterial {
  const depth = depthMaterial(material, program.shader, 'depth-default');
  depth.stageWith((draw) => setPosition(draw, program.depthStages()));
  depth.fragmentNode = vec4(0) as unknown as Node;
  depth.side = THREE.FrontSide;
  return depth;
}

/** The surface's depth variant: alpha cut at the threshold (`scene_forward_clustered.glsl:1426`). */
function ownDepthMaterial(material: BoundNodeMaterial, program: PrepassProgram): BoundNodeMaterial {
  const depth = depthMaterial(material, program.shader, 'depth-own');
  depth.stageWith((draw) => {
    const stages = program.depthStages();
    setPosition(draw, stages);
    draw.fragmentNode = stages.fragment();
  });
  depth.side = material.side;
  cutAtPrepassThreshold(program);
  return depth;
}

/** The surface's normal-roughness variant, drawn unblended (`scene_forward_clustered.glsl:2912`). */
function normalRoughnessMaterial(
  material: BoundNodeMaterial,
  program: PrepassProgram,
  normalRoughnessStages: () => EmittedStages
): BoundNodeMaterial {
  const drawn = prepassMaterial(material, program.shader, 'normal-roughness');
  drawn.stageWith((draw) => {
    const stages = normalRoughnessStages();
    setPosition(draw, { ...stages, position: atSample(stages.position) });
    draw.fragmentNode = stages.normalRoughness();
  });
  drawn.side = material.side;
  cutAtPrepassThreshold(program);
  return drawn;
}

// A translated shader reads the original camera. Move coverage after its vertex code, including POSITION.
const sampleOffset = uniform(new THREE.Vector2()).onObjectUpdate(() => prepassView().sampleOffset);

function atSample(position: Node): Node {
  return Fn(() => {
    const clip = (position as unknown as Vec4).toVar();
    clip.xy.addAssign(sampleOffset.mul(clip.w));
    return clip;
  })() as unknown as Node;
}

/** Only the depth variants read the threshold, so setting it leaves the colour pass's cut. */
function cutAtPrepassThreshold(program: PrepassProgram): void {
  const threshold = program.uniforms.get(program.threshold) as UniformNode<number> | undefined;
  if (threshold) threshold.value = DEPTH_PREPASS_OPAQUE_THRESHOLD;
}

/** A material of `pass` that writes depth and no colour, with `material`'s depth test, gone with it. */
function depthMaterial(material: BoundNodeMaterial, shader: MaterialShader, pass: string): BoundNodeMaterial {
  const depth = prepassMaterial(material, shader, pass);
  depth.colorWrite = false;
  return depth;
}

/** An opaque material of `pass` that writes depth, with `material`'s depth test, gone with it. */
export function prepassMaterial(
  material: BoundNodeMaterial,
  shader: MaterialShader,
  pass: string
): BoundNodeMaterial {
  const depth = new BoundNodeMaterial(shader);
  depth.codeKey = material.codeKey && inPass(material.codeKey, pass);
  Object.assign(depth, {
    depthWrite: true,
    depthTest: material.depthTest,
    // Built at the first draw, which can be in a render nested inside another's prepass.
    depthFunc: colourDepthOf(material).depthFunc,
    forceSinglePass: true,
  });
  depth.onTranslatorFault = (fault) => material.reportFault(fault);
  copyPolygonMode(material, depth);
  copyWireframe(material, depth);
  material.addEventListener('dispose', () => depth.dispose());
  return depth;
}
