/**
 * three's `WebGLNodesHandler` on a `WebGLRenderer`, so a TSL node material draws beside the
 * renderer's classic materials. With no node material in a frame, the handler makes no GL call.
 */

import type * as THREE from 'three';
import { WebGLNodesHandler } from 'three/addons/tsl/WebGLNodesHandler.js';
import type { Node, NodeFrame } from 'three/webgpu';
import { driverLog, TranslatorFault } from './fault/translatorFault.js';
import { shaderErrorReport, type ProgramNames } from './fault/shaderErrorReport.js';
import { BoundNodeMaterial, boundMaterials, keyProgramOf } from './uniforms/boundMaterial.js';
import { releaseShaderStages, type BuildHook } from './shaderStageRelease.js';
import { scopeToDraw } from './pipeline/drawScope.js';
import { hasNodesHandler, nodeBuildHooksOf, registerNodesHandler } from './pipeline/nodeObject.js';
import { NodeFrameScope, type HandlerDraw } from './pipeline/nodeFrameScope.js';
import { bindBlocks, UniformBlockNode } from './uniforms/uniformBlock.js';
import { perObject } from '@textscene/utils/perObject';
import { endDrawnRun, startDrawnRun } from './pipeline/repeats/repeatedDraw.js';

/**
 * What a node material writes. `display` is the handler's own form: the renderer's tone mapping,
 * then its `outputColorSpace` (r187 `WebGLNodesHandler.js:304-312`). `linear` writes the lit colour
 * unchanged, for a caller that tone maps and encodes the frame once itself.
 */
export type NodeOutput = 'linear' | 'display';

/** The hooks three's types leave out of the handler. */
interface OutputHook {
  getOutputCallback: (outputNode: Node) => Node;
}

interface ProgramKeyHook {
  customProgramCacheKeyCallback: (this: THREE.Material) => string;
  nodeFrame: NodeFrame;
}

interface GeometryHook {
  updateGeometryAttributes(
    builder: { bufferAttributes: readonly unknown[] },
    geometry: THREE.BufferGeometry
  ): void;
}

/**
 * Gives `renderer` a nodes handler before its first frame. A second call for the same renderer
 * changes nothing, whatever its `output`.
 */
export function installNodesHandler(renderer: THREE.WebGLRenderer, output: NodeOutput = 'display'): void {
  if (hasNodesHandler(renderer)) return;
  const handler = new WebGLNodesHandler();
  if (output === 'linear') (handler as unknown as OutputHook).getOutputCallback = (outputNode) => outputNode;
  keyProgramsOnDraw(handler as unknown as ProgramKeyHook);
  noteEachDrawnGeometry(handler as unknown as DrawHook);
  refreshAddedAttributes(handler as unknown as GeometryHook);
  scopeToDraw(renderer, new NodeFrameScope(handler as unknown as HandlerDraw, renderer.info));
  bindUniformBlocksApart(handler as unknown as UniformGroupsHook, renderer);
  observeNodeBuilds(handler as unknown as BuildHook, renderer);
  fitTextureUnits(handler as unknown as BuildHook, renderer);
  releaseShaderStages(handler as unknown as BuildHook);
  renderer.setNodesHandler(handler);
  reportTranslatorFaults(renderer);
  registerNodesHandler(renderer, handler);
}

/** The callback the handler gives each node material's `onBeforeRender` (r187 `WebGLNodesHandler.js:315`). */
interface DrawHook {
  onBeforeRenderCallback: THREE.Material['onBeforeRender'];
}

/** Notes each draw's geometry before its nodes update, so a repeated draw binds its members' instances. */
function noteEachDrawnGeometry(handler: DrawHook): void {
  const beforeDraw = handler.onBeforeRenderCallback;
  handler.onBeforeRenderCallback = function (
    this: THREE.Material,
    renderer,
    scene,
    camera,
    geometry,
    object,
    group
  ) {
    const outer = startDrawnRun(geometry);
    try {
      beforeDraw.call(this, renderer, scene, camera, geometry, object, group);
    } finally {
      endDrawnRun(outer);
    }
  };
}

// Disposing unchanged geometry frees other draws' shared buffers (WebGLNodesHandler.js:511-525).
function refreshAddedAttributes(handler: GeometryHook): void {
  const update = handler.updateGeometryAttributes.bind(handler);
  handler.updateGeometryAttributes = (builder, geometry) => {
    if (builder.bufferAttributes.length) update(builder, geometry);
  };
}

/** Keys each program on its draw and its attributes: a node reads a missing attribute as a constant. */
function keyProgramsOnDraw(handler: ProgramKeyHook): void {
  const keyOfDraw = handler.customProgramCacheKeyCallback;
  handler.customProgramCacheKeyCallback = function (this: THREE.Material) {
    const key = keyProgramOf(handler.nodeFrame, this, () => keyOfDraw.call(this));
    return `${key}|${attributesKeyOf(handler.nodeFrame.object)}`;
  };
}

/** The name, size, type and normalisation of each attribute `object` draws, which its code reads. */
function attributesKeyOf(object: THREE.Object3D | null): string {
  const geometry = (object as Partial<THREE.Mesh> | null)?.geometry;
  if (!geometry) return '';
  return Object.entries(geometry.attributes)
    .map(
      ([name, { itemSize, array, normalized }]) =>
        `${name}:${itemSize}:${array.constructor.name}:${normalized}`
    )
    .sort()
    .join(',');
}

/** The uniform types three's builder declares as a sampler (r187 `GLSLNodeBuilder.js:970-1018`). */
const SAMPLER_TYPES: ReadonlySet<string> = new Set([
  'texture',
  'texture3D',
  'cubeTexture',
  'cubeDepthTexture',
]);

// A build can reuse an existing GL program, so the link count misses it.
function observeNodeBuilds(handler: BuildHook, renderer: THREE.WebGLRenderer): void {
  const hooks = nodeBuildHooksOf(renderer);
  const build = handler.build.bind(handler);
  handler.build = (material, object, parameters) => {
    const { observer } = hooks;
    if (!observer) return build(material, object, parameters);
    const pass = material instanceof BoundNodeMaterial ? material.codeKey?.pass : undefined;
    const start = observer.now();
    try {
      build(material, object, parameters);
    } finally {
      observer.built(pass ?? 'other', material, observer.now() - start);
    }
  };
}

/** Hands a transpiled program past the units to its material, which builds it again as it drops features. */
function fitTextureUnits(handler: BuildHook, renderer: THREE.WebGLRenderer): void {
  const build = handler.build.bind(handler);
  handler.build = (material, object, parameters) => {
    build(material, object, parameters);
    const fit = material instanceof BoundNodeMaterial ? material.onOverTextureUnits : null;
    if (!fit) return;
    const limit = renderer.capabilities.maxTextures;
    const samplers = programSamplersOf(material);
    if (samplers <= limit) return;
    fit(samplers, limit, () => {
      build(material, object, parameters);
      return programSamplersOf(material);
    });
  };
}

// Both stages: three gives each sampler of a program its own unit (r187 `WebGLTextures.js:572-586`).
function programSamplersOf(material: THREE.Material): number {
  const { _latestBuilder: builder } = material as unknown as { _latestBuilder: UniformGroupsBuilder };
  return samplersIn(builder.uniforms.vertex) + samplersIn(builder.uniforms.fragment);
}

function samplersIn(uniforms: readonly BuiltUniform[]): number {
  return uniforms.filter(({ type }) => SAMPLER_TYPES.has(type)).length;
}

/** A uniform of a build: the node it reads, and its stage's block for a buffer. */
interface BuiltUniform {
  readonly type: string;
  readonly node: unknown;
}

interface UniformGroupsBuilder {
  readonly uniforms: Record<'vertex' | 'fragment', readonly BuiltUniform[]>;
  getUniformBufferName(uniform: BuiltUniform, stage: 'vertex' | 'fragment'): string;
}

/** The handler's hooks around a new program (r187 `WebGLNodesHandler.js:372-400, 516-552`). */
interface UniformGroupsHook {
  collectUniformsGroups(builder: UniformGroupsBuilder): { name: string }[];
  updateShaderParameters(
    builder: UniformGroupsBuilder,
    parameters: { uniforms: Record<string, unknown> }
  ): void;
  onUpdateProgram(material: THREE.Material, program: { program: WebGLProgram }, properties: unknown): void;
  updateNodes(nodes: ReadonlySet<Node>): void;
  readonly nodeFrame: NodeFrame;
}

/** Leaves each `UniformBlockNode` out of three's blocks, and names its blocks in the program built. */
function bindUniformBlocksApart(handler: UniformGroupsHook, renderer: THREE.WebGLRenderer): void {
  const collect = handler.collectUniformsGroups.bind(handler);
  const update = handler.onUpdateProgram.bind(handler);
  // Written by `onUpdateProgram` around the collection it runs: the handler updates nodes right after.
  let building: WebGLProgram | null = null;
  handler.collectUniformsGroups = (builder) => {
    const blocks = blocksApart(builder);
    for (const [node, names] of blocks) if (building) node.namesIn.set(building, names);
    const apart = new Set([...blocks.values()].flat());
    return collect(builder).filter((group) => !apart.has(group.name));
  };
  const updateParameters = handler.updateShaderParameters.bind(handler);
  // three would set each member of a block of rows as a loose uniform, and fail on the struct.
  handler.updateShaderParameters = (builder, parameters) => {
    updateParameters(builder, parameters);
    for (const [name, value] of Object.entries(parameters.uniforms))
      if (value instanceof UniformBlockNode) delete parameters.uniforms[name];
  };
  handler.onUpdateProgram = (material, program, properties) => {
    building = program.program;
    try {
      update(material, program, properties);
    } finally {
      building = null;
    }
  };
  const updateNodes = handler.updateNodes.bind(handler);
  // After the update: any node of the draw may write a block's values.
  handler.updateNodes = (nodes) => {
    updateNodes(nodes);
    const blocks = blockNodesOf(nodes);
    if (blocks.length > 0) bindBlocks(renderer, handler.nodeFrame, blocks);
  };
}

/** The block nodes among a program's update nodes, which a build fixes. */
const blockNodesOf = perObject((nodes: ReadonlySet<Node>) =>
  [...nodes].filter((node): node is UniformBlockNode => node instanceof UniformBlockNode)
);

/** Each `UniformBlockNode` of `builder`, with its block's name in each stage that reads it. */
function blocksApart(builder: UniformGroupsBuilder): Map<UniformBlockNode, string[]> {
  const blocks = new Map<UniformBlockNode, string[]>();
  for (const stage of ['vertex', 'fragment'] as const)
    for (const uniform of builder.uniforms[stage]) {
      if (uniform.type !== 'buffer' || !(uniform.node instanceof UniformBlockNode)) continue;
      const names = blocks.get(uniform.node) ?? [];
      names.push(builder.getUniformBufferName(uniform, stage));
      blocks.set(uniform.node, names);
    }
  return blocks;
}

type ShaderErrorHook = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  vertexShader: WebGLShader,
  fragmentShader: WebGLShader
) => void;

/** Hands a refused program to its transpiled materials, then to the caller's hook or three's report. */
function reportTranslatorFaults(renderer: THREE.WebGLRenderer): void {
  const { debug } = renderer as unknown as { debug: { onShaderError: ShaderErrorHook | null } };
  let callerHook = debug.onShaderError;
  /** True while the caller's hook runs, so a hook that calls the one it replaced does not loop. */
  let isReporting = false;
  const report: ShaderErrorHook = (gl, program, vertexShader, fragmentShader) => {
    if (isReporting) return;
    isReporting = true;
    try {
      const faulty = [...boundMaterials()].filter((material) => drawsWith(renderer, material, program));
      const log = driverLog(gl, program, vertexShader, fragmentShader);
      for (const material of faulty) {
        material.refuseSharedProgram();
        material.reportFault(new TranslatorFault(material.source, log));
      }
      if (callerHook) callerHook(gl, program, vertexShader, fragmentShader);
      else if (faulty.length === 0)
        console.error(
          shaderErrorReport(gl, program, [vertexShader, fragmentShader], namesOf(renderer, program))
        );
    } finally {
      isReporting = false;
    }
  };
  // A hook the caller sets after the install runs behind this one, so a fault still reaches its material.
  Object.defineProperty(debug, 'onShaderError', {
    configurable: true,
    enumerable: true,
    get: () => report,
    set: (hook: ShaderErrorHook | null) => {
      callerHook = hook;
    },
  });
}

/** Whether three built `program` for `material` on `renderer`, by `compile` or by a draw. */
function drawsWith(renderer: THREE.WebGLRenderer, material: THREE.Material, program: WebGLProgram): boolean {
  if (!renderer.properties.has(material)) return false;
  const properties = renderer.properties.get(material) as { currentProgram?: { program: WebGLProgram } };
  return properties.currentProgram?.program === program;
}

/** The names three's report gives for `program`, from the renderer's list of programs. */
function namesOf(renderer: THREE.WebGLRenderer, program: WebGLProgram): ProgramNames | undefined {
  const programs = renderer.info.programs as unknown as readonly (ProgramNames & { program: WebGLProgram })[];
  return programs?.find((entry) => entry.program === program);
}
