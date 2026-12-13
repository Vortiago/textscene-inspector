import { perObject } from '@textscene/utils/perObject';
import { shaderCode } from '../../../shaders/language/parseShader.js';
import type { ShaderInclude } from '../../../shaders/preprocessor/preprocessor.js';
import type { ProjectShaderOptions } from '../../../shaders/rendererShaderOptions.js';
import { literalPathOf } from '../../SubResourceResolver.js';
import { projectFileReference, type ResourceKind, type ResourceSnapshot } from '../../reading/index.js';
import { mayDecompress, shaderCodeOf } from './shaderCode.js';
import type { ShaderText } from './types.js';

const SHADER_INCLUDE: ResourceKind<ShaderInclude> = {
  name: 'ShaderInclude',
  accepts: (type) => type === 'ShaderInclude',
  decode: ({ properties, address }) => (address ? { path: address, code: shaderCodeOf(properties) } : null),
};

interface Revision {
  readonly files: ReadonlyMap<string, ShaderInclude>;
  readonly options: ProjectShaderOptions;
}

/** Each read replaces its shader file's revision. Releasing the first include releases the table. */
const revisionsOf = perObject((_first: ShaderInclude) =>
  perObject((_base: ProjectShaderOptions) => new Map<string, Revision>())
);

/** Let the real preprocessor select the files, including directives in active nested branches. */
export function readShaderIncludes(
  snapshot: ResourceSnapshot,
  shader: ShaderText,
  base: ProjectShaderOptions,
  hasRequestedDecoders: boolean
): ProjectShaderOptions | 'needs-decoders' | null {
  const { code, file } = shader;
  const files = new Map<string, ShaderInclude>();
  let pending = false;
  let needsDecoders = false;
  shaderCode(code, {
    ...base,
    file,
    readInclude: (path) => {
      const read = snapshot.read(projectFileReference(literalPathOf(path)), SHADER_INCLUDE);
      if (read.status === 'pending') pending = true;
      if (!read.value) return undefined;
      if (!hasRequestedDecoders && mayDecompress(read.value.code)) {
        needsDecoders = true;
        return undefined;
      }
      files.set(path, read.value);
      return read.value;
    },
  });
  if (needsDecoders) return 'needs-decoders';
  if (pending) return null;
  const first = files.values().next().value;
  if (!first) return base;
  // A new ShaderText can carry different uniform values while reading the same files.
  const revisions = revisionsOf(first)(base);
  const last = revisions.get(file);
  if (last && sameFiles(files, last.files)) return last.options;
  // A compile must see these exact answers, even after the host starts a new snapshot.
  const options = { ...base, file, readInclude: (path: string) => files.get(path) };
  revisions.set(file, { files, options });
  return options;
}

function sameFiles(a: ReadonlyMap<string, ShaderInclude>, b: ReadonlyMap<string, ShaderInclude>): boolean {
  if (a.size !== b.size) return false;
  for (const [path, value] of a) if (b.get(path) !== value) return false;
  return true;
}
