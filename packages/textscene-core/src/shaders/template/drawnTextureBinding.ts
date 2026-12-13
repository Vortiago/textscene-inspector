import type * as THREE from 'three';
import type { NodeFrame } from 'three/webgpu';
import { texturePropertiesOf, type TextureProperties } from '../uniforms/textureProperties.js';

/** A material's program, and its uniforms by name: the handler holds a texture's node itself. */
interface MaterialProperties {
  currentProgram?: { getUniforms(): { map: Record<string, { cache: unknown[] } | undefined> } };
  uniforms?: Record<string, unknown>;
}

/** Changed word ranges since one version of a frame texture, each contained in one row. */
export interface FrameChanges {
  readonly texture: THREE.DataTexture;
  readonly texelWords: number;
  readonly ranges: { start: number; count: number }[];
  count: number;
  baseVersion: number;
}

/** Written only by `namesIn`: each program's name for a texture node, null for none. */
// eslint-disable-next-line no-restricted-syntax -- a disposed program is collected with its entry
const samplerNames = new WeakMap<object, Map<object, string | null>>();

/**
 * Binds `texture` at `node`'s sampler unit: three binds one on a material change (`WebGLRenderer.js:2760`).
 * @perFrame
 */
export function bindForDraw(
  frame: NodeFrame,
  node: object,
  texture: THREE.DataTexture,
  changes?: FrameChanges
): void {
  const renderer = frame.renderer as unknown as THREE.WebGLRenderer | null;
  if (!renderer || !frame.material) return;
  const properties = renderer.properties.get(frame.material) as MaterialProperties;
  const program = properties.currentProgram;
  if (!program || !properties.uniforms) return;
  const name = samplerNameOf(program, properties.uniforms, node);
  const unit = name === null ? undefined : program.getUniforms().map[name]?.cache[0];
  if (typeof unit !== 'number') return;
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const textureProperties = texturePropertiesOf(renderer, texture);
  // A first bind, a context restore or a missed version leaves the full upload to three.
  if (changes && (!textureProperties.__webglTexture || textureProperties.__version !== changes.baseVersion))
    return;
  if (!textureProperties.__webglTexture) allocate(renderer, gl, texture);
  renderer.state.bindTexture(gl.TEXTURE_2D, textureProperties.__webglTexture!, gl.TEXTURE0 + unit);
  if (textureProperties.__version !== texture.version) {
    // bindTexture leaves the active unit alone when the binding is unchanged (WebGLState.js:945).
    renderer.state.activeTexture(gl.TEXTURE0 + unit);
    uploadBound(renderer, gl, texture, textureProperties, changes);
  }
}

/** @perFrame */
function samplerNameOf(program: object, uniforms: Record<string, unknown>, node: object): string | null {
  const names = samplerNames.get(program) ?? namesIn(program);
  let name = names.get(node);
  if (name === undefined) names.set(node, (name = findSamplerName(uniforms, node)));
  return name;
}

/** @notPerFrame each program makes its table once */
function namesIn(program: object): Map<object, string | null> {
  const names = new Map<object, string | null>();
  samplerNames.set(program, names);
  return names;
}

/** @notPerFrame each program looks a node up once */
function findSamplerName(uniforms: Record<string, unknown>, node: object): string | null {
  for (const [name, uniform] of Object.entries(uniforms))
    if (uniform === node || (uniform as { referenceNode?: object } | null)?.referenceNode === node)
      return name;
  return null;
}

/**
 * three uploads a new texture on unit 0 and leaves it bare (`WebGLRenderer.js:3627`): this restores it.
 * @notPerFrame a texture allocates once
 */
function allocate(renderer: THREE.WebGLRenderer, gl: WebGL2RenderingContext, texture: THREE.Texture): void {
  renderer.state.activeTexture(gl.TEXTURE0);
  // eslint-disable-next-line no-restricted-syntax -- three's state gives no getter for a unit's binding.
  const bound = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture;
  renderer.initTexture(texture);
  renderer.state.bindTexture(gl.TEXTURE_2D, bound, gl.TEXTURE0);
}

/** The unpack state of a plain row upload, which three's last upload may have left otherwise. */
const UNPACK_PLAIN = [
  ['UNPACK_FLIP_Y_WEBGL', 0],
  ['UNPACK_PREMULTIPLY_ALPHA_WEBGL', 0],
  ['UNPACK_ALIGNMENT', 4],
  ['UNPACK_ROW_LENGTH', 0],
  ['UNPACK_SKIP_PIXELS', 0],
  ['UNPACK_SKIP_ROWS', 0],
] as const;

/**
 * Writes the row texture bound at the active unit. WebGL 2 source offsets count array elements.
 * @perFrame
 */
function uploadBound(
  renderer: THREE.WebGLRenderer,
  gl: WebGL2RenderingContext,
  texture: THREE.DataTexture,
  properties: TextureProperties,
  changes?: FrameChanges
): void {
  const { data, width, height } = texture.image as { data: Uint32Array; width: number; height: number };
  for (let index = 0; index < UNPACK_PLAIN.length; index++) {
    const unpack = UNPACK_PLAIN[index]!;
    renderer.state.pixelStorei(gl[unpack[0]], unpack[1]);
  }
  if (changes) {
    const count = changes.count;
    changes.count = 0;
    for (let i = 0; i < count; i++) {
      const span = changes.ranges[i]!;
      const first = span.start / changes.texelWords;
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        first % width,
        Math.floor(first / width),
        span.count / changes.texelWords,
        1,
        gl.RGBA_INTEGER,
        gl.UNSIGNED_INT,
        data,
        span.start
      );
    }
  } else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA_INTEGER, gl.UNSIGNED_INT, data);
  properties.__version = texture.version;
}

/**
 * Uploads every row of an allocated row texture, leaving the active unit's binding as it was.
 * @notPerFrame a draw uploads only after a write of new words
 */
export function uploadRows(
  renderer: THREE.WebGLRenderer,
  texture: THREE.DataTexture,
  properties: TextureProperties
): void {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  // eslint-disable-next-line no-restricted-syntax -- three's state gives no getter for a unit's binding.
  const bound = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null;
  gl.bindTexture(gl.TEXTURE_2D, properties.__webglTexture!);
  uploadBound(renderer, gl, texture, properties);
  gl.bindTexture(gl.TEXTURE_2D, bound);
}
