import * as THREE from 'three';
import type { Node } from 'three/webgpu';
import { perObject } from '@textscene/utils/perObject';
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
  readonly nodeFrame: { material: THREE.Material | null; object: THREE.Object3D | null };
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

/** Answers false, and draws nothing, for a pass three must draw: unbuilt, changed or with an attribute. */
export function replayPass(renderer: THREE.WebGLRenderer, mesh: THREE.Mesh): boolean {
  const material = mesh.material as THREE.Material & { uniformsGroups?: readonly UniformGroup[] };
  if (!renderer.properties.has(material)) return false;
  const drawn = renderer.properties.get(material) as DrawnMaterial;
  const program = drawn.currentProgram;
  const handler = nodesHandlerOf(renderer) as ReplayHandler | undefined;
  const nodes = program && handler?.programCache.get(material)?.get(program)?.updateNodes;
  if (!program || !nodes || !drawn.uniformsList || !drawn.uniforms) return false;
  const groups = material.uniformsGroups ?? [];
  if (drawn.__version !== material.version || !areReplayable(groups)) return false;
  const gl = renderer.getContext() as WebGL2RenderingContext;
  if (!passProgramsOf(gl)(program.program)) return false;
  handler!.nodeFrame.material = material;
  handler!.nodeFrame.object = mesh;
  handler!.updateNodes(nodes);
  const brackets = replayBracketsOf(renderer);
  brackets?.beginDraw(mesh, material);
  try {
    // A pass has no winding to flip and no clipping planes (r187 `WebGLRenderer.js:1208`).
    renderer.state.setMaterial(material, false, 0);
    renderer.state.useProgram(program.program);
    const binder = binderFor(renderer).begin();
    upload(gl, drawn.uniformsList, drawn.uniforms, binder);
    binder.bindAll();
    bindGroups(renderer, groups, program.program);
    gl.drawArrays(gl.TRIANGLES, 0, PASS_VERTICES);
  } finally {
    brackets?.end();
  }
  replayedOn.add(renderer);
  renderer.info.render.calls += 1;
  renderer.info.render.triangles += 1;
  return true;
}

/** What a profiler calls around each replayed draw, as around three's `renderBufferDirect`. */
export interface ReplayBrackets {
  beginDraw(object: THREE.Object3D, material: THREE.Material): void;
  end(): void;
}

/** Written only by `bracketReplays`: a profiler's brackets, while it times draws. */
const replayHooksOf = perObject((_renderer: THREE.WebGLRenderer) => ({
  brackets: null as ReplayBrackets | null,
}));

/** The brackets a profiler set on `renderer`, or null while none times draws. */
export const replayBracketsOf = (renderer: THREE.WebGLRenderer) => replayHooksOf(renderer).brackets;

/** Calls `brackets` around each replayed draw on `renderer` until the returned removal runs. */
export function bracketReplays(renderer: THREE.WebGLRenderer, brackets: ReplayBrackets): () => void {
  const hooks = replayHooksOf(renderer);
  const before = hooks.brackets;
  hooks.brackets = brackets;
  return () => {
    if (hooks.brackets === brackets) hooks.brackets = before;
  };
}

/** A replay sets uniforms behind three, so its next draw must upload (r187 `WebGLRenderer.js:2602`). */
export function forgetReplayedProgram(renderer: THREE.WebGLRenderer): void {
  if (!replayedOn.delete(renderer)) return;
  renderer.state.useProgram(null as unknown as WebGLProgram);
}

/** Written by `replayPass`, cleared by `forgetReplayedProgram` before three's next pass draw. */
const replayedOn = new WeakSet<THREE.WebGLRenderer>();

/** ANGLE lists `gl_VertexID` among a program's active attributes, though no buffer feeds it. */
function readsOnlyBuiltIns(gl: WebGL2RenderingContext, program: WebGLProgram): boolean {
  const count = gl.getProgramParameter(program, gl.ACTIVE_ATTRIBUTES) as number;
  for (let index = 0; index < count; index++) {
    if (!gl.getActiveAttrib(program, index)?.name.startsWith('gl_')) return false;
  }
  return true;
}

/** three's `WebGLUniforms.upload` (r187 `WebGLUniforms.js:1206-1222`). */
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

  begin(): this {
    this.targets.length = 0;
    this.textures.length = 0;
    this.nextUnit = 0;
    return this;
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
    for (const texture of textures) {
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

/** three's upload test (r187 `WebGLTextures.js:618-620`). */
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

export const isPassMesh = (object: THREE.Object3D): object is THREE.Mesh =>
  (object as THREE.Mesh).isMesh === true &&
  (object as THREE.Mesh).geometry.attributes.position?.count === PASS_VERTICES;
