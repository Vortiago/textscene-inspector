/** Runs a compute case through the package's compile and CPU dispatch, as the record keeps a run. */
import {
  compileCompute,
  compileComputeStage,
  dispatchCompute,
} from '../../../../packages/textscene-core/src/shaders/compute/index.ts';

const keyOf = ({ set, binding }) => `${set}:${binding}`;

function compiled(spec) {
  if (spec.raw !== undefined) return compileComputeStage({ path: 'raw', text: spec.raw });
  return compileCompute({
    path: spec.shader,
    text: spec.files[spec.shader],
    readInclude: (path) => spec.files[path],
    version: spec.version,
  });
}

function bindingOf(resource) {
  const bytes = Uint8Array.from(Buffer.from(resource.bytes, 'hex')).buffer;
  if (resource.type !== 'image' && resource.type !== 'sampled texture')
    return { set: resource.set, binding: resource.binding, buffer: bytes };
  const { width, height, format } = resource;
  return { set: resource.set, binding: resource.binding, image: { width, height, format, bytes } };
}

/** The case's verdict and, once accepted, each resource's bytes after its dispatches. */
export function runCase(spec) {
  const compilation = compiled(spec);
  if (compilation.refusal)
    return { verdict: { kind: compilation.refusal.kind, message: compilation.refusal.message }, outputs: {} };
  let bindings = spec.resources.map(bindingOf);
  for (const step of spec.dispatches) {
    const pushConstant = step.pushConstant && Uint8Array.from(Buffer.from(step.pushConstant, 'hex')).buffer;
    bindings = dispatchCompute(compilation.program, {
      groups: step.groups,
      bindings,
      pushConstant,
      specialization: spec.specialization,
    }).bindings;
  }
  const outputs = Object.fromEntries(
    bindings.map((binding) => [
      keyOf(binding),
      Buffer.from(binding.buffer ?? binding.image.bytes).toString('hex'),
    ])
  );
  return { verdict: { kind: 'accepted' }, outputs };
}
