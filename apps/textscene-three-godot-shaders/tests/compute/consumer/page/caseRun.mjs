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

const IMAGE_TYPES = new Set(['image', 'sampled texture', 'texture']);

const imageOf = ({ width, height, depth, format, bytes, sampler, samples }) => ({
  width,
  height,
  depth,
  format,
  bytes: bytesOfHex(bytes),
  sampler,
  samples,
});

function bindingOf(resource) {
  const { set, binding } = resource;
  if (resource.type === 'sampler') return { set, binding, sampler: resource.sampler };
  if (resource.elements) return { set, binding, images: resource.elements.map(imageOf) };
  if (!IMAGE_TYPES.has(resource.type)) return { set, binding, buffer: bytesOfHex(resource.bytes) };
  return { set, binding, image: imageOf(resource) };
}

const hexOfBinding = (binding) =>
  binding.images
    ? binding.images.map((image) => hexOfBytes(image.bytes)).join('')
    : hexOfBytes(binding.buffer ?? binding.image.bytes);

/** Godot runs nothing when a uniform set leaves a resource of the shader unbound; the port refuses it. */
async function dispatched(dispatch, program, request) {
  try {
    return await dispatch(program, request);
  } catch (error) {
    const isUnbound = (problem) => / no [a-z ]+ bound$/.test(problem);
    if (error?.name !== 'ComputeDispatchError' || !error.problems?.every(isUnbound)) throw error;
    return { bindings: request.bindings, path: 'cpu workers', reason: String(error.message) };
  }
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
    const result = await dispatched(dispatch, compilation.program, {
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
    bindings.flatMap((binding) => (binding.sampler ? [] : [[keyOf(binding), hexOfBinding(binding)]]))
  );
  return { verdict: { kind: 'accepted' }, outputs, paths, reasons };
}
