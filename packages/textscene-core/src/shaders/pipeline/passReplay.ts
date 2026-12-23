import * as THREE from 'three';
import type { Node, NodeFrame } from 'three/webgpu';
import { perObject } from '@textscene/utils/perObject';
import { truncate } from '@textscene/utils/truncate';
import { nodesHandlerOf } from './nodeObject.js';
import { areReplayable, bindGroups, type UniformGroup } from './passUniformGroups.js';

/** A uniform of three's program list (r187 `WebGLUniforms.js:1224`). */
interface ProgramUniform {
  readonly id: string;
  setValue(gl: WebGL2RenderingContext, value: unknown, units: TextureUnits): void;
}

/** What three keeps of a material it drew (r187 `WebGLRenderer.js:2328-2370, 2559`). */
interface DrawnMaterial {
  readonly currentProgram?: { readonly program: WebGLProgram };
  readonly uniforms?: Record<string, { value: unknown; needsUpdate?: boolean }>;
  readonly uniformsList?: readonly ProgramUniform[] | null;
  readonly __version?: number;
}

/** The handler's steps before a node draw (r187 `WebGLNodesHandler.js:315-337, 594-603`). */
interface ReplayHandler {
  readonly programCache: WeakMap<THREE.Material, Map<unknown, { readonly updateNodes: ReadonlySet<Node> }>>;
  readonly nodeFrame: Pick<NodeFrame, 'object' | 'material' | 'camera' | 'scene'>;
  updateNodes(nodes: ReadonlySet<Node>): void;
}

/** The texture calls three's uniform setters make (r187 `WebGLUniforms.js:574-660`). */
export interface TextureUnits {
  allocateTextureUnit(): number;
  setTexture2D(texture: THREE.Texture, unit: number): void;
  setTexture2DArray(texture: THREE.Texture, unit: number): void;
  setTexture3D(texture: THREE.Texture, unit: number): void;
  setTextureCube(texture: THREE.Texture, unit: number): void;
}

/** A pass of one triangle draws three vertices (`drawCompute.ts`). */
const PASS_VERTICES = 3;

/** Whether each program reads only built-in attributes, so any bound vertex arrays serve it. */
const passProgramsOf = perObject((gl: WebGL2RenderingContext) =>
  perObject((program: WebGLProgram) => readsOnlyBuiltIns(gl, program))
);

/** What a profiler calls around each replayed draw, as around three's `renderBufferDirect`. */
interface ReplayBrackets {
  beginDraw(object: THREE.Object3D, material: THREE.Material): void;
  end(): void;
}

/** Each renderer's replay state: the profiler's `brackets` (`frameRecording.ts`), and whether one ran. */
export const replayHooksOf = perObject((_renderer: THREE.WebGLRenderer) => ({
  brackets: null as ReplayBrackets | null,
  hasReplayed: false,
}));

const NO_GROUPS: readonly UniformGroup[] = [];

/**
 * Answers false, drawing nothing, for a pass three must draw: hidden, unbuilt, changed or with inputs.
 * @perFrame
 */
export function replayPass(renderer: THREE.WebGLRenderer, mesh: THREE.Mesh, camera: THREE.Camera): boolean {
  const material = mesh.material as THREE.Material & { uniformsGroups?: readonly UniformGroup[] };
  // three draws no hidden mesh or material (r187 `WebGLRenderer.js:1969`), so a replay draws none either.
  if (!mesh.visible || !material.visible || !renderer.properties.has(material)) return false;
  const drawn = renderer.properties.get(material) as DrawnMaterial;
  const program = drawn.currentProgram;
  const handler = nodesHandlerOf(renderer) as ReplayHandler | undefined;
  const nodes = program && handler?.programCache.get(material)?.get(program)?.updateNodes;
  if (!program || !nodes || !drawn.uniformsList || !drawn.uniforms) return false;
  const groups = material.uniformsGroups ?? NO_GROUPS;
  if (drawn.__version !== material.version || !areReplayable(groups)) return false;
  const gl = renderer.getContext() as WebGL2RenderingContext;
  if (!passProgramsOf(gl)(program.program)) return false;
  updatePassNodes(handler!, nodes, mesh, camera);
  // A node update may respecialise the material, and three then builds its program again.
  if (drawn.__version !== material.version) return false;
  const hooks = replayHooksOf(renderer);
  const { brackets } = hooks;
  const binder = binderFor(renderer);
  hooks.hasReplayed = true;
  brackets?.beginDraw(mesh, material);
  try {
    // A pass has no winding to flip and no clipping planes (r187 `WebGLRenderer.js:1208`).
    renderer.state.setMaterial(material, false, 0);
    renderer.state.useProgram(program.program);
    upload(gl, drawn.uniformsList, drawn.uniforms, binder);
    binder.bindAll();
    bindGroups(renderer, gl, groups, program.program);
    gl.drawArrays(gl.TRIANGLES, 0, PASS_VERTICES);
  } finally {
    binder.clear();
    brackets?.end();
  }
  renderer.info.render.calls += 1;
  renderer.info.render.triangles += 1;
  return true;
}

/**
 * three takes a mesh that it renders alone for the scene (r187 `WebGLRenderer.js:1655`).
 * @perFrame
 */
function updatePassNodes(
  handler: ReplayHandler,
  nodes: ReadonlySet<Node>,
  mesh: THREE.Mesh,
  camera: THREE.Camera
): void {
  const { nodeFrame } = handler;
  const { object, material, camera: outerCamera, scene } = nodeFrame;
  nodeFrame.object = mesh;
  nodeFrame.material = mesh.material as THREE.Material;
  nodeFrame.camera = camera;
  nodeFrame.scene = mesh as THREE.Object3D as THREE.Scene;
  try {
    handler.updateNodes(nodes);
  } finally {
    nodeFrame.object = object;
    nodeFrame.material = material;
    nodeFrame.camera = outerCamera;
    nodeFrame.scene = scene;
  }
}

/**
 * A replay sets uniforms behind three, so its next draw must upload (r187 `WebGLRenderer.js:2602`).
 * @perFrame
 */
export function forgetReplayedProgram(renderer: THREE.WebGLRenderer): void {
  const hooks = replayHooksOf(renderer);
  if (!hooks.hasReplayed) return;
  hooks.hasReplayed = false;
  renderer.state.useProgram(null as unknown as WebGLProgram);
}

/**
 * ANGLE lists `gl_VertexID` among a program's active attributes, though no buffer feeds it.
 * @notPerFrame a program is read once, when it is first replayed
 */
function readsOnlyBuiltIns(gl: WebGL2RenderingContext, program: WebGLProgram): boolean {
  const count = gl.getProgramParameter(program, gl.ACTIVE_ATTRIBUTES) as number;
  for (let index = 0; index < count; index++) {
    if (!gl.getActiveAttrib(program, index)?.name.startsWith('gl_')) return false;
  }
  return true;
}

/**
 * three's `WebGLUniforms.upload` (r187 `WebGLUniforms.js:1206-1222`).
 * @perFrame
 */
function upload(
  gl: WebGL2RenderingContext,
  list: readonly ProgramUniform[],
  values: Record<string, { value: unknown; needsUpdate?: boolean }>,
  units: TextureUnits
): void {
  for (let index = 0; index < list.length; index++) {
    const uniform = list[index]!;
    const value = values[uniform.id]!;
    if (value.needsUpdate !== false) uniform.setValue(gl, value.value, units);
  }
}

/** Each renderer's binder, reused by every replay on it. */
const binderFor = perObject((renderer: THREE.WebGLRenderer) => new TextureBinder(renderer));

type StoredTexture = { __webglTexture?: WebGLTexture; __version?: number };

/** Uploads before it binds: `initTexture` unbinds unit 0 (r187 `WebGLRenderer.js:3647`). */
class TextureBinder implements TextureUnits {
  private readonly targets: number[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly gl: WebGL2RenderingContext;
  private nextUnit = 0;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.gl = renderer.getContext() as WebGL2RenderingContext;
  }

  clear(): void {
    truncate(this.targets, 0);
    truncate(this.textures, 0);
    this.nextUnit = 0;
  }

  allocateTextureUnit(): number {
    return this.nextUnit++;
  }

  setTexture2D(texture: THREE.Texture, unit: number): void {
    this.hold(this.gl.TEXTURE_2D, texture, unit);
  }

  setTexture2DArray(texture: THREE.Texture, unit: number): void {
    this.hold(this.gl.TEXTURE_2D_ARRAY, texture, unit);
  }

  setTexture3D(texture: THREE.Texture, unit: number): void {
    this.hold(this.gl.TEXTURE_3D, texture, unit);
  }

  setTextureCube(texture: THREE.Texture, unit: number): void {
    this.hold(this.gl.TEXTURE_CUBE_MAP, texture, unit);
  }

  bindAll(): void {
    const { renderer, textures, targets, gl } = this;
    for (let unit = 0; unit < textures.length; unit++) {
      const texture = textures[unit]!;
      if (needsUpload(texture, renderer.properties.get(texture) as StoredTexture))
        renderer.initTexture(texture);
    }
    for (let unit = 0; unit < textures.length; unit++) {
      const stored = renderer.properties.get(textures[unit]!) as StoredTexture;
      renderer.state.bindTexture(targets[unit]!, stored.__webglTexture!, gl.TEXTURE0 + unit);
    }
  }

  private hold(target: number, texture: THREE.Texture, unit: number): void {
    this.targets[unit] = target;
    this.textures[unit] = texture;
  }
}

/**
 * three's upload test (r187 `WebGLTextures.js:618-620`).
 * @perFrame
 */
function needsUpload(texture: THREE.Texture, stored: StoredTexture): boolean {
  const kind = texture as {
    isRenderTargetTexture?: boolean;
    isExternalTexture?: boolean;
    isVideoTexture?: boolean;
  };
  if (kind.isVideoTexture === true) return true;
  if (kind.isRenderTargetTexture === true || kind.isExternalTexture === true) return false;
  return texture.version > 0 && stored.__version !== texture.version;
}

/** @perFrame */
export const isPassMesh = (object: THREE.Object3D): object is THREE.Mesh =>
  (object as THREE.Mesh).isMesh === true &&
  (object as THREE.Mesh).geometry.attributes.position?.count === PASS_VERTICES;
