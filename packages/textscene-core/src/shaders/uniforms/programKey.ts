import type * as THREE from 'three';
import type { TextureNode } from 'three/webgpu';
import { perObject } from '@textscene/utils/perObject';
import { isLuminanceVolume } from './srgbView.js';
import type { TranspiledUniform } from './transpiledUniform.js';

/** Both a shader parameter and a template's own samplers can affect the generated code. */
export type ProgramSamplers = Pick<TranspiledUniform, 'textureNodes' | 'formatReaders'>;

/** @canonical Share a template's ordered volume samplers and format readers across material copies. */
export const templateVolumesOf: (textures: ReadonlyMap<string, TextureNode>) => Required<ProgramSamplers> =
  perObject((textures) => ({
    textureNodes: [...textures.values()].filter((node) => 'isTexture3DNode' in node),
    formatReaders: new Set<() => void>(),
  }));

/** What decides a translated material's code apart from three's own program parameters. */
export interface CodeKey {
  readonly pass?: string;
  /** A hash of the translated text with each option that changes the code. */
  readonly source: string;
  /** The texture nodes the code samples, whose texture's type and filters change the code. */
  readonly textures: () => Iterable<TextureNode>;
}

/** @canonical Key a material's code on the texture nodes of the template and its parameters. */
export function materialCodeKey(
  source: string,
  template: ReadonlyMap<string, TextureNode> | null,
  parameters: ReadonlyMap<string, TranspiledUniform> | readonly ProgramSamplers[],
  pass?: string
): CodeKey {
  return {
    pass,
    source,
    textures: function* () {
      if (template) yield* template.values();
      for (const { textureNodes } of parameters.values()) if (textureNodes) yield* textureNodes;
    },
  };
}

/** `key` drawn in another pass of the same text, whose code differs. */
export const inPass = (key: CodeKey, pass: string): CodeKey => ({ ...key, pass });

/** The program key of `key`'s code with the textures its samplers read now. */
export function programKeyOf({ pass, source, textures }: CodeKey): string {
  return `${pass ?? 'graph'}|${source}|${[...textures()].map(textureKeyOf).join(';')}`;
}

/** The flags three's GLSL builder reads to pick a texture's sampler and its sample call. */
const SAMPLER_FLAGS = [
  'isDepthTexture',
  'isCubeTexture',
  'isArrayTexture',
  'isDataArrayTexture',
  'isCompressedArrayTexture',
  'isData3DTexture',
] as const;

/** three's own texture key (`TextureNode.js:274`), with the format, colour space and sampler it reads. */
function textureKeyOf({ value }: TextureNode): string {
  const { type, minFilter, magFilter, colorSpace, format } = value;
  const { compareFunction } = value as Partial<THREE.DepthTexture>;
  const flagged = value as unknown as Partial<Record<(typeof SAMPLER_FLAGS)[number], boolean>>;
  const flags = SAMPLER_FLAGS.map((flag) => Number(flagged[flag] === true));
  if (isLuminanceVolume(value)) flags.push(1);
  return `${type},${minFilter},${magFilter},${colorSpace},${format},${flags.join('')},${compareFunction ?? ''}`;
}

/**
 * A 53-bit hash (cyrb53) and the length of `text`: two texts collide with a chance near 2^-53.
 *
 * @canonical A key for a long text, where a collision shares one program between two codes
 *   Not Godot's `stringHash`, which has 32 bits and stops at the first NUL.
 */
export function textHash(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)}.${text.length}`;
}
