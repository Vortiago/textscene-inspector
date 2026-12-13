import { mayDecompress } from '../resources/materials/shadermaterial/shaderCode.js';
import type { ShaderDecoders } from '../shaders/preprocessor/decoders.js';
import { memoisedImport } from '../resources/memoisedImport.js';
import { useLazyModuleState } from '../resources/useLazyModule.js';
import { loadBrotliDecoder } from './controls/native/text/brotliDecoder.js';

/** Imported only for a text that may decompress, as the two decoders are about 60 kB gzipped. */
const loadZstdDecoder = memoisedImport(() => import('fzstd').then((module) => module.decompress));

/** The Zstandard and Brotli decoders the previewer lends a shader's `#if`, one import shared by all. */
export const loadShaderDecoders = memoisedImport(async (): Promise<ShaderDecoders> => {
  const [zstd, brotli] = await Promise.all([loadZstdDecoder(), loadBrotliDecoder()]);
  return { zstd, brotli };
});

/** The decoders once loaded, `{}` for a text that needs none or a failed import, and null while they load. */
export function useShaderDecoders(code: string | null, needsIncludeDecoders = false): ShaderDecoders | null {
  const state = useLazyModuleState(
    loadShaderDecoders,
    needsIncludeDecoders || (code !== null && mayDecompress(code))
  );
  if (state === null || state === 'failed') return NO_DECODERS;
  return state === 'loading' ? null : state.module;
}

const NO_DECODERS: ShaderDecoders = {};
