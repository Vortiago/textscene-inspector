import { vi } from 'vitest';
import { SamplerBinding } from '../../shaders/uniforms/samplerUniform';

/** @canonical Observe a shader slot's most recent sampler binding across edits and recompiles */
export function watchSampler(name: string) {
  const writes = vi.spyOn(SamplerBinding.prototype, 'set');
  const bound = () => {
    const contexts = writes.mock.contexts;
    for (let i = contexts.length - 1; i >= 0; i--) {
      const sampler = contexts[i];
      if (sampler instanceof SamplerBinding && sampler.declaration.name === name)
        return sampler.boundTextures[0]!;
    }
    throw new Error(`Expected the ${name} sampler`);
  };
  return { writes, bound };
}
