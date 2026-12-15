const keyOf = ({ set, binding }) => `${set}:${binding}`;

export const bytesOfHex = (hex) =>
  Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16)).buffer;

export const hexOfBytes = (buffer) =>
  Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('');

function compiled(api, spec) {
  if (spec.raw !== undefined) return api.compileComputeStage({ path: 'raw', text: spec.raw });
  return api.compileCompute({
    path: spec.shader,
    text: spec.files[spec.shader],
    readInclude: (path) => spec.files[path],
    version: spec.version,
  });
}

function bindingOf(resource) {
  const bytes = bytesOfHex(resource.bytes);
  if (resource.type !== 'image' && resource.type !== 'sampled texture')
    return { set: resource.set, binding: resource.binding, buffer: bytes };
  const { width, height, depth, format } = resource;
  return { set: resource.set, binding: resource.binding, image: { width, height, depth, format, bytes } };
}

/** The case's verdict, each resource's bytes after its dispatches, and each dispatch's path and reason. */
export async function runCaseWith(api, spec, dispatch) {
  const compilation = compiled(api, spec);
  if (compilation.refusal)
    return {
      verdict: { kind: compilation.refusal.kind, message: compilation.refusal.message },
      outputs: {},
      paths: [],
      reasons: [],
    };
  let bindings = spec.resources.map(bindingOf);
  const paths = [];
  const reasons = [];
  for (const step of spec.dispatches) {
    const result = await dispatch(compilation.program, {
      groups: step.groups,
      bindings,
      pushConstant: step.pushConstant && bytesOfHex(step.pushConstant),
      specialization: spec.specialization,
    });
    bindings = result.bindings;
    paths.push(result.path);
    reasons.push(result.reason);
  }
  const outputs = Object.fromEntries(
    bindings.map((binding) => [keyOf(binding), hexOfBytes(binding.buffer ?? binding.image.bytes)])
  );
  return { verdict: { kind: 'accepted' }, outputs, paths, reasons };
}
