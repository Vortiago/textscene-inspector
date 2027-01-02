import * as THREE from 'three';
import { isMirrored } from '../pipeline/mirrored.js';
import {
  attribute,
  bool,
  depth,
  float,
  Fn,
  frontFacing,
  instanceIndex,
  int,
  property,
  select,
  uniform,
  varyingProperty,
  vec4,
} from 'three/tsl';
import type { Node, NodeFrame, TextureNode } from 'three/webgpu';
import {
  parsedShader,
  shaderSource,
  type ParsedShader,
  type ShaderOptions,
} from '../language/parseShader.js';
import { emitTemplateStage, type ProgramResources, type WrittenBuiltIn } from '../template/emitTemplate.js';
import type { TemplateBlock } from '../template/templateBlock.js';
import type { DrawHooks, TemplateUniform } from '../template/templateUniforms.js';
import { refuseProjectedBackBufferReads } from '../language/projectedBackBuffer.js';
import { godotId } from '../template/godotIds.js';
import { linkedProgram, type LinkedProgram } from '../template/linkedProgram.js';
import type { RowBlock } from '../template/rowBlock.js';
import type { UniformBufferBlock } from '../template/uniformBufferBlock.js';
import { INSTANCE_ID_ATTRIBUTE, VERTEX_ID_ATTRIBUTE } from '../template/surfaceAttributes.js';
import { devicePoints, type DevicePoints } from '../template/devicePoints.js';
import { coveredOnOneSample } from '../pipeline/singleSampleCoverage.js';
import {
  applySpatialPipeline,
  castsShadow,
  drawsLines,
  stencilQueueError,
  spatialPipeline,
  drawsAlphaToCoverage,
  type PointDraw,
  type SpatialPipeline,
} from './spatialPipeline.js';
import { NATIVE_POINT_SIZE, vertexAttributes, type ClipStep } from '../template/vulkanStage.js';
import { declaresInvariantPosition, setPosition, type EmittedStages } from './emittedStages.js';
import type { Stacked, Vec4 } from '../tslTypes.js';
import { heldInVariable } from '../language/heldInVariable.js';
import { linkSpatialBlocks } from './spatialPass.js';
import { VIEWPORT_SIZE } from './spatialBindings.js';
import { setPrepassDraw } from '../pipeline/depthPrepass.js';
import { setNormalRoughnessDraw } from '../pipeline/normalRoughnessDraws.js';
import { setSeparateSpecularDraw } from '../pipeline/separateSpecularDraws.js';
import { spatialSeparateSpecularDraw } from './spatialSeparateSpecular.js';
import { drawAsLines } from '../pipeline/polygonMode.js';
import { drawsOwnDepthMaterial, spatialNormalRoughnessDraw, spatialPrepassDraw } from './spatialPrepass.js';
import { spatialShadowCaster } from './spatialShadow.js';
import { setShadowCaster } from '../pipeline/shadowCasters.js';
import { drawInWireframe } from '../pipeline/debugSurfaces.js';
import { castsShadowUserData } from '../pipeline/castsShadow.js';
import type { StoredDepthRead } from './shadowAtlasDepth.js';
import { rendererOf, type Renderer } from '../preprocessor/renderingMethod.js';
import { FORWARD_TEMPLATE } from './forwardTemplate.js';
import { DIRECTIONAL_LIGHT_LIMIT, DRAWS_POSITIONAL_LIGHTS } from './packedSpecialisation.js';
import { CLUSTER_LAYOUT } from '../template/clusterTemplate.js';
import { COMPATIBILITY_TEMPLATE } from './compatibility/compatibilityTemplate.js';
import type { ColourPasses, SceneBindings, SpatialTemplate, UnfoldedPasses } from './spatialTemplate.js';
import { BoundNodeMaterial, type MaterialShader } from '../uniforms/boundMaterial.js';
import { materialCodeKey, textHash, type CodeKey } from '../uniforms/programKey.js';
import { BackBufferBinding, placeInWholeTarget } from '../uniforms/backBuffer.js';
import { readsThroughStoredSampler } from '../uniforms/screenSampling.js';
import { setBuffersRead } from './buffersRead.js';
import { setAtlasRead } from '../pipeline/unlitMaterials.js';
import { bothSamplers, PLAIN_SAMPLERS, type BufferSamplers } from './storedSampler.js';
import type { InstanceGi } from './lightmaps.js';
import type { SpatialDraw } from './spatialBindings.js';
import type { Specialisation } from '../template/specialisation.js';
import type { ProjectSampling } from '../uniforms/samplerState.js';
import { GODOT_SCENE_SHADING, type SceneShading } from '../../godot/rendering/sceneShading.js';
import { BACK_BUFFER_HINTS } from '../language/shaderTree.js';
import type { TranspiledUniform } from '../uniforms/transpiledUniform.js';
import type { GlobalParameters } from '../uniforms/globalParameters.js';
import { storedDepthReadFor } from '../shadows/directional/pageStoredDepthRead.js';
import type { MultiMeshFormat } from '../../godot/scene/multiMesh.js';
import { SKELETON_DATA } from './skinnedVertex.js';
import { deformedInputs, type VertexDeforms } from './deformedVertex.js';
import { blendShapeWeightWords, blendShapesOf } from './blendShapeWords.js';
import { BLEND_SHAPES, BLEND_SHAPE_WEIGHTS } from './blendShapeVertex.js';
import { skeletonWords } from './skeletonWords.js';

/** The scene template of each renderer. Mobile draws with Forward+'s. */
const TEMPLATES: Readonly<Record<Renderer, SpatialTemplate>> = {
  forward_plus: FORWARD_TEMPLATE,
  // Mobile always stores full light lists. Forward+ can pack masks into the same block.
  mobile: { ...FORWARD_TEMPLATE, bindings: { ...FORWARD_TEMPLATE.bindings } },
  gl_compatibility: COMPATIBILITY_TEMPLATE,
};

export interface TranspiledSpatial {
  /** The material of a mesh whose geometry holds Godot's attributes (`withGodotAttributes`). */
  readonly material: BoundNodeMaterial;
  /** The template's uniforms of both stages, by `instance.member`: `scene_data_block.data.time`. */
  readonly uniforms: ReadonlyMap<string, TemplateUniform>;
  /** The template's uniform blocks, by instance name: a caller can point one at words many draws share. */
  readonly blocks: ReadonlyMap<string, TemplateBlock>;
  /** The hooks that run before each draw, ahead of the upload of the blocks they write. */
  readonly drawHooks: DrawHooks;
  /** The template's specialisation constants, by name: `pso_sc_packed_0`. */
  readonly specialisations: ReadonlyMap<string, Specialisation>;
  /** The template's textures, by name. */
  readonly textures: ReadonlyMap<string, TextureNode>;
  /** The template's storage buffers, by instance name: `instances`. */
  readonly buffers: ReadonlyMap<string, RowBlock>;
  /** The template's storage buffers read from a uniform block, by instance name: `instances`. */
  readonly uniformBlocks: ReadonlyMap<string, UniformBufferBlock>;
  /** Each uniform of the material by name, which takes `set_shader_parameter`'s value. */
  readonly parameters: ReadonlyMap<string, TranspiledUniform>;
  /** The errors Godot prints for a surface of this material, which still draws. */
  readonly printedErrors: readonly string[];
  /** How a surface of this material draws as points, or null for its own primitive. */
  readonly pointDraw: PointDraw | null;
  /** A surface of this material draws into a light's shadow. */
  readonly castsShadow: boolean;
  /** Equal surfaces of this material draw as one instanced draw: Forward+ only, and never deformed. */
  readonly repeats: boolean;
  /** `render_mode particle_trails`: a particle draw makes an instance a particle, not a section. */
  readonly usesParticleTrails: boolean;
  /** Whether a `source_color` uniform or texture reaches the shader in linear. */
  readonly usesLinearColors: boolean;
  /** What a frame writes into the material's program. */
  readonly bindings: SceneBindings;
  /** The draw after the surface's that adds the light passes its blend cannot fold, or none. */
  readonly addedPassMaterial?: BoundNodeMaterial;
}

export interface SpatialOptions extends ShaderOptions, VertexDeforms {
  /** The project's texture filter settings, Godot's defaults when left out. */
  readonly sampling?: ProjectSampling;
  /** The render layers a light's cull mask tests, the first layer when left out. */
  readonly instanceLayers?: (object: THREE.Object3D) => number;
  /** The fade of `object`'s geometry instance, 1 when left out. */
  readonly instanceFade?: (object: THREE.Object3D) => number;
  /** The variant a faded instance draws in the alpha pass, whatever the shader's own pass. */
  readonly isFaded?: boolean;
  /** Whether a debug mode draws the material in place of a surface's own, which decides its passes. */
  readonly isReplacement?: boolean;
  /** The rows of the MultiMesh each draw is an instance buffer of, none for a plain instance. */
  readonly multiMesh?: MultiMeshFormat;
  /** The `transforms` buffer of `object`'s MultiMesh in Godot's row layout, null when it has not changed. */
  readonly multiMeshRows?: (object: THREE.Object3D) => THREE.DataTexture | null;
  /** What a draw's instance words hold of its lightmap or its capture, none when left out. */
  readonly instanceGi?: (draw: SpatialDraw) => InstanceGi;
  /** How a raw read of the directional atlas takes the stored depth, four texels when left out. */
  readonly storedDepthRead?: StoredDepthRead;
  /** The project's scene shader settings, Godot's defaults when left out. */
  readonly sceneShading?: SceneShading;
  /** The global parameters a `global uniform` reads, the default buffer's when left out. */
  readonly globals?: GlobalParameters;
}

/** The parameters as a pass with no render buffers reads them (render_forward_clustered.cpp:2105). */
function valuesWithoutRenderBuffers({
  parameters,
  parameterValues,
}: Pick<LinkedProgram, 'parameters' | 'parameterValues'>): LinkedProgram['parameterValues'] {
  const unbound = new Map(
    [...parameters].flatMap(([name, binding]) =>
      binding instanceof BackBufferBinding ? [[godotId(name), binding.unboundValue] as const] : []
    )
  );
  return parameterValues.map(([id, value]) => [id, unbound.get(id) ?? value] as const);
}

/** The sampler each stored buffer takes for the anisotropic back buffer reads of `uniformsRead`. */
function storedSamplersOf(
  parameters: ReadonlyMap<string, TranspiledUniform>,
  uniformsRead: ReadonlySet<string>
): BufferSamplers {
  const samplers = { ...PLAIN_SAMPLERS };
  for (const [name, parameter] of parameters) {
    if (!uniformsRead.has(name) || !(parameter instanceof BackBufferBinding)) continue;
    if (!readsThroughStoredSampler(parameter.sampling)) continue;
    const { anisotropy, repeats } = parameter.sampling;
    const read = { anisotropy, repeats, clamps: !repeats };
    samplers[parameter.hint] = bothSamplers(samplers[parameter.hint], read);
  }
  return samplers;
}

// Depth passes never read the colour loops. Mobile shares the template and keeps the full loops.
const FORWARD_COLOUR_ONLY = new Set([
  CLUSTER_LAYOUT,
  DIRECTIONAL_LIGHT_LIMIT.uniform,
  DRAWS_POSITIONAL_LIGHTS.uniform,
]);

/** The material of `source`, a shader of `shader_type spatial`, preprocessed with `requested`. */
export function transpileSpatial(source: string, requested: SpatialOptions = {}): TranspiledSpatial {
  const options = { ...requested, storedDepthRead: storedDepthReadFor(requested.storedDepthRead) };
  const renderer = rendererOf(options.renderingMethod ?? 'forward_plus');
  const template = TEMPLATES[renderer];
  const parsed = parsedShader(source, options);
  if (renderer !== 'gl_compatibility') refuseProjectedBackBufferReads(parsed.tree);
  const { linked, resources, parameters, parameterValues } = linkedProgram(
    parsed,
    options.file ?? '',
    template.colour,
    {
      sampling: options.sampling,
      usesLinearColors: template.usesLinearColors,
      boundBuffers: BACK_BUFFER_HINTS,
      sceneShading: options.sceneShading,
      globals: options.globals,
    }
  );
  template.prepare(resources, options);
  placeInWholeTarget(parameters);
  const pipeline = spatialPipeline(parsed.tree);
  const emitStages = stageEmitter(linked, resources, pipeline, template, options);
  const emitColourStages = (defines: string) => emitStages(defines, parameterValues);
  const prepassValues = valuesWithoutRenderBuffers({ parameters, parameterValues });
  const { specialisations } = resources.uniforms;
  const depthConstants =
    renderer === 'gl_compatibility'
      ? specialisations
      : resources.uniforms.specialisationsExcept(FORWARD_COLOUR_ONLY);
  const shader = {
    parameters: [...parameters.values()],
    source: shaderSource(parsed, options.file ?? ''),
    specialisations: renderer === 'mobile' ? depthConstants : specialisations,
    afterStages: () => resources.uniforms.drawHooks.refreshBlocks(),
  };
  const material = new BoundNodeMaterial(shader);
  material.codeKey = codeKeyOf(parsed, options, resources.textures, parameters);
  material.stageWith((draw) =>
    setColourStages(
      draw,
      emitColourStages(colourDefinesOf(template, resources, pipeline)),
      resources,
      pipeline,
      template
    )
  );
  applySpatialPipeline(material, pipeline, options.isFaded === true);
  if (drawsLines(pipeline, renderer)) drawAsLines(material);
  // Points draw as quads here, and the polygon mode leaves a point as it is.
  if (!pipeline.pointDraw) drawInWireframe(material);
  const unfolded = template.unfoldedPasses;
  const addedPassMaterial = unfolded?.isUnfolded(pipeline)
    ? unfoldedPassMaterial(material, shader, unfolded, () => {
        const stages = emitColourStages(colourDefinesOf(template, resources, pipeline));
        return { stages, resources, pipeline };
      })
    : undefined;
  if (addedPassMaterial && drawsLines(pipeline, renderer)) drawAsLines(addedPassMaterial);
  const { normalRoughnessDefines } = template;
  const program = {
    depthStages: (defines = template.depthDefines) => emitStages(defines, prepassValues),
    paraboloidDefines: template.paraboloidDefines,
    normalRoughnessStages:
      normalRoughnessDefines === null ? null : () => emitStages(normalRoughnessDefines, prepassValues),
    shader: { ...shader, specialisations: depthConstants },
    uniforms: resources.uniforms.byName,
    threshold: template.prepassThreshold,
    isReplacement: options.isReplacement === true,
  };
  setPrepassDraw(material, spatialPrepassDraw(material, pipeline, renderer, program));
  setNormalRoughnessDraw(material, spatialNormalRoughnessDraw(material, pipeline, renderer, program));
  const casterOf = spatialShadowCaster(material, renderer, program);
  // Three's depth places no instance or deformed vertex (`render_forward_clustered.cpp:4109-4119`).
  const drawsOwnDepth =
    drawsOwnDepthMaterial(pipeline) ||
    options.multiMesh !== undefined ||
    options.skinned === true ||
    options.blendShapes === true;
  const repeats = repeatsDraws(renderer, options);
  const instances = repeats ? resources.buffers.uniformBlocksByName.get('instances') : undefined;
  setShadowCaster(
    material,
    casterOf && {
      casterOf,
      drawsOwnDepth,
      instances,
      animated: pipeline.animatedShadow,
      parameters: shader.parameters,
    }
  );
  Object.assign(material.userData, castsShadowUserData(castsShadow(pipeline)));
  const { separateSpecularDefines } = template;
  const separateSpecularStages =
    separateSpecularDefines === null
      ? null
      : () => emitColourStages(colourDefinesOf(template, resources, pipeline) + separateSpecularDefines);
  setSeparateSpecularDraw(
    material,
    spatialSeparateSpecularDraw(material, pipeline, shader, separateSpecularStages)
  );
  if (pipeline.isUnshaded) setAtlasRead(material, 'unlit');
  else if (renderer === 'gl_compatibility' || pipeline.shadowsDisabled) setAtlasRead(material, 'compare');
  else if (pipeline.usesTransmittance) setAtlasRead(material, 'transmittance');
  setBuffersRead(material, {
    hints: pipeline.buffersRead,
    samplers: storedSamplersOf(parameters, pipeline.bufferUniformsRead),
  });
  const queueError = stencilQueueError(pipeline, options.file ?? '');
  template.bindDraws(resources, options);
  if (options.skinned) resources.buffers.byName.get(SKELETON_DATA)?.writeEachDraw(skeletonWords);
  if (options.blendShapes) {
    resources.buffers.byName.get(BLEND_SHAPE_WEIGHTS)?.writeEachDraw(blendShapeWeightWords);
    resources.buffers.byName.get(BLEND_SHAPES)?.readEachDraw(drawnBlendShapes);
  }
  const spatial: TranspiledSpatial = {
    material,
    uniforms: resources.uniforms.byName,
    blocks: resources.uniforms.blocks,
    drawHooks: resources.uniforms.drawHooks,
    specialisations: shader.specialisations,
    textures: resources.textures,
    buffers: resources.buffers.byName,
    uniformBlocks: resources.buffers.uniformBlocksByName,
    parameters,
    printedErrors: queueError === undefined ? [] : [queueError],
    pointDraw: pipeline.pointDraw,
    castsShadow: castsShadow(pipeline),
    repeats,
    usesParticleTrails: pipeline.depthFlags.has('uses_particle_trails'),
    usesLinearColors: template.usesLinearColors,
    bindings: template.bindings,
    ...(addedPassMaterial && { addedPassMaterial }),
  };
  linkSpatialBlocks(resources.uniforms, spatial);
  const { fit } = template.bindings;
  if (fit) material.onOverTextureUnits = (samplers, limit, rebuild) => fit(spatial, samplers, limit, rebuild);
  return spatial;
}

/** The later passes as one draw after the surface, blended as ADD (rasterizer_scene_gles3.cpp:3274-3276). */
function unfoldedPassMaterial(
  material: BoundNodeMaterial,
  shader: MaterialShader,
  unfolded: UnfoldedPasses,
  passes: () => ColourPasses
): BoundNodeMaterial {
  const added = new BoundNodeMaterial(shader);
  // The surface's cull, depth and alpha state, without its nodes or its program's code key.
  THREE.Material.prototype.copy.call(added, material);
  added.codeKey = material.codeKey && { ...material.codeKey, source: `${material.codeKey.source}|unfolded` };
  added.stageWith((draw) => {
    const colourPasses = passes();
    setPosition(draw, colourPasses.stages);
    draw.fragmentNode = unfolded.colour(colourPasses) ?? (vec4(0) as unknown as Node);
  });
  added.blending = THREE.CustomBlending;
  added.blendEquation = THREE.AddEquation;
  added.blendSrc = THREE.SrcAlphaFactor;
  added.blendDst = THREE.OneFactor;
  added.depthWrite = false;
  return added;
}

/** The template's colour defines and the material's under the specialisation values now. */
function colourDefinesOf(
  template: SpatialTemplate,
  resources: ProgramResources,
  pipeline: SpatialPipeline
): string {
  return template.colour.defines + template.colourDefines(resources.uniforms.specialisations, pipeline);
}

// Not Mobile (render_forward_mobile.cpp:2555), nor deformed (render_forward_clustered.cpp:866).
function repeatsDraws(renderer: Renderer, { skinned, blendShapes, multiMesh }: SpatialOptions): boolean {
  return renderer === 'forward_plus' && !skinned && !blendShapes && multiMesh === undefined;
}

/** The colour pass's code key: the text, each option that changes the code, and the textures it samples. */
function codeKeyOf(
  { code }: ParsedShader,
  {
    renderingMethod,
    glVaryings,
    sampling,
    storedDepthRead,
    sceneShading = GODOT_SCENE_SHADING,
    isFaded,
    multiMesh,
    skinned,
    blendShapes,
  }: SpatialOptions,
  templateTextures: ReadonlyMap<string, TextureNode>,
  parameters: ReadonlyMap<string, TranspiledUniform>
): CodeKey {
  // No `file`: it names a fault's position only, so two files of one text share a program.
  return materialCodeKey(
    textHash(
      JSON.stringify([
        code,
        renderingMethod,
        glVaryings,
        sampling,
        storedDepthRead,
        sceneShading,
        isFaded,
        multiMesh,
        skinned,
        blendShapes,
      ])
    ),
    templateTextures,
    parameters,
    'colour'
  );
}

/** An emulated point's draw counts points, so its MultiMesh instance is an attribute. */
function instanceIndexOf(pointDraw: SpatialPipeline['pointDraw']): Node {
  return (pointDraw === 'emulated'
    ? int(attribute(INSTANCE_ID_ATTRIBUTE, 'float'))
    : int(instanceIndex)) as unknown as Node;
}

/** Emits a variant's stages anew each call: three caches function code by node (`NodeBuilder.js:2759`). */
function stageEmitter(
  linked: LinkedProgram['linked'],
  resources: ProgramResources,
  pipeline: SpatialPipeline,
  { clip, instancing, axisBlend }: SpatialTemplate,
  { skinned, blendShapes, multiMesh }: SpatialOptions
): (defines: string, parameterValues: LinkedProgram['parameterValues']) => EmittedStages {
  const instanced = multiMesh && instancing;
  return (variantDefines, parameterValues) => {
    const defines = instanced ? variantDefines + instanced.defines : variantDefines;
    const vertexStage = linked('vertex', defines);
    const points = pipeline.pointDraw === 'emulated' ? devicePoints() : null;
    // Godot's vertex index counts in the surface, where a merged mesh's index counts across surfaces.
    const vertexIndex = int(attribute(VERTEX_ID_ATTRIBUTE, 'float')) as unknown as Node;
    const instance = instanceIndexOf(pipeline.pointDraw);
    const ownInputs = new Map([
      ...parameterValues,
      // Each `in` global reads the attribute `withGodotAttributes` writes.
      ...vertexAttributes(vertexStage),
      ['gl_VertexIndex', vertexIndex],
      ['gl_InstanceIndex', instance],
      ['gl_VertexID', vertexIndex],
      ['gl_InstanceID', instance],
    ]);
    const deformed = deformedInputs(resources.buffers, ownInputs, { skinned, blendShapes }, axisBlend);
    const vertexInputs = instanced ? instanced.inputs(resources.buffers, deformed, multiMesh) : deformed;
    const godotClip = varyingProperty('vec4', 'godot_clip_position') as unknown as Vec4;
    const fragCoord = clip.fragCoord(godotClip);
    const vertex = emitTemplateStage(
      vertexStage,
      vertexInputs,
      {
        name: 'gl_Position',
        type: 'vec4',
        beside: pointSizeWrites(points),
      },
      resources
    );
    const fragmentInputs = new Map([
      ...parameterValues,
      ['gl_FragCoord', fragCoord],
      ['gl_FrontFacing', pipeline.pointDraw ? (bool(true) as unknown as Node) : godotFrontFacing()],
      ['gl_PointCoord', points?.coord ?? clip.pointCoord()],
    ]);
    const depthWrites = pipeline.writesDepth ? [fragDepth(fragCoord)] : [];
    const fragmentOf = (
      passDefines: string,
      inputs: ReadonlyMap<string, Node>,
      name: string,
      writes: readonly WrittenBuiltIn[] = []
    ) =>
      emitTemplateStage(
        linked('fragment', passDefines),
        new Map([...fragmentInputs, ...inputs]),
        { name, type: 'vec4', beside: [...depthWrites, ...writes] },
        resources
      ).result;
    return {
      position: clip.position(vertex.result, godotClip, points && pointExpansion(points, resources)),
      isPositionInvariant: declaresInvariantPosition(vertexStage),
      fragment: (passDefines = defines, inputs = new Map()) => fragmentOf(passDefines, inputs, 'frag_color'),
      normalRoughness: () => fragmentOf(defines, new Map(), 'normal_roughness_output_buffer'),
      depth: () => {
        const result = { name: 'gl_FragDepth', type: 'float', initial: (fragCoord as unknown as Vec4).z };
        const stage = emitTemplateStage(linked('fragment', defines), fragmentInputs, result, resources);
        return pipeline.writesDepth ? storedAsGlDepth(stage.result, fragCoord) : stage.result;
      },
      separateSpecular: () =>
        separateSpecular((writes) => fragmentOf(defines, new Map(), 'specular_buffer', writes)),
    };
  };
}

/** The specular light, and the strength `diffuse_buffer` holds (`scene_forward_clustered.glsl:2967-2968`). */
function separateSpecular(emitSpecular: (writes: readonly WrittenBuiltIn[]) => Node): Node {
  const strength = property('float', 'godot_scattering_strength');
  const diffuse: WrittenBuiltIn = {
    name: 'diffuse_buffer',
    type: 'vec4',
    initial: vec4(0) as unknown as Node,
    store: (value) => (strength.assign((value as unknown as Vec4).w) as unknown as Stacked).toStack(),
  };
  // The specular's emit stores the strength, so it builds first.
  return vec4((emitSpecular([diffuse]) as unknown as Vec4).xyz, strength) as unknown as Node;
}

/** The `gl_PointSize` write: emulated points draw at the size, and every other draw at size 1. */
function pointSizeWrites(points: DevicePoints | null): WrittenBuiltIn[] {
  return [points?.size ?? NATIVE_POINT_SIZE];
}

/** `points` widening each point by the size the template wrote, in Godot's viewport. */
function pointExpansion(points: DevicePoints, resources: ProgramResources): ClipStep {
  const viewportSize = resources.uniforms.uniformOf(VIEWPORT_SIZE, 'vec2');
  return (clip) => points.expand(clip, viewportSize);
}

/** Godot reverses a mirrored cull (`render_forward_clustered.cpp:411`). three turns a mesh's winding. */
function godotFrontFacing(): Node {
  const mirrors = uniform(0).onObjectUpdate(({ object }) =>
    (object as THREE.Mesh).isMesh === true && isMirrored(object!) ? 1 : 0
  );
  return select(mirrors.equal(1), frontFacing.not(), frontFacing) as unknown as Node;
}

/** `gl_FragDepth`, which starts at Godot's depth: GL's depth is 1 minus it, as `glClipPosition` turns it. */
function fragDepth(fragCoord: Node): WrittenBuiltIn {
  return {
    name: 'gl_FragDepth',
    type: 'float',
    initial: (fragCoord as unknown as Vec4).z as unknown as Node,
    store: (value) => {
      const glDepth = float(1).sub(value as unknown as ReturnType<typeof float>);
      (depth.assign(glDepth) as unknown as Stacked).toStack();
    },
  };
}

/** `godotDepth`, also written as the fragment's GL depth. */
function storedAsGlDepth(godotDepth: Node, fragCoord: Node): Node {
  return Fn(() => {
    const held = heldInVariable(godotDepth);
    fragDepth(fragCoord).store(held);
    return held;
  })() as unknown as Node;
}

/** The colour alpha to coverage draws, which a target of one sample cuts at alpha 0.5. */
function alphaCovered(colour: Node, pipeline: SpatialPipeline): Node {
  return drawsAlphaToCoverage(pipeline) ? coveredOnOneSample(colour, pipeline.alphaAntialiasing) : colour;
}

/** The colour variant's stages as `material` draws them. */
function setColourStages(
  material: BoundNodeMaterial,
  stages: EmittedStages,
  resources: ProgramResources,
  pipeline: SpatialPipeline,
  template: SpatialTemplate
): void {
  setPosition(material, stages);
  material.fragmentNode = alphaCovered(template.frameColour({ stages, resources, pipeline }), pipeline);
}

/**
 * Frees what `transpileSpatial` built: both passes, the parameters and the row textures.
 * @notPerFrame a surface frees its program once, when its shader changes or it unmounts
 */
export function disposeSpatial({
  material,
  addedPassMaterial,
  parameters,
  buffers,
}: TranspiledSpatial): void {
  material.dispose();
  for (const parameter of parameters.values()) parameter.dispose?.();
  addedPassMaterial?.dispose();
  for (const rows of buffers.values()) rows.texture.dispose();
}

/**
 * Points each draw at its surface's shapes, as `mesh_storage.cpp:1041-1047` binds the weights beside them.
 * @perFrame
 */
function drawnBlendShapes(frame: NodeFrame): THREE.DataTexture | null {
  return blendShapesOf(frame.object!);
}
