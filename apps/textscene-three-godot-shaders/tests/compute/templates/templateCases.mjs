import { filledImage, filledLayout, tolerance } from './templateInputs.mjs';

/** A side of each image and texture: one 8 by 8 group covers it, and the record stays small. */
const IMAGE_SIDE = 8;

/** Layers of an array image, or slices of a 3D one. */
const IMAGE_DEPTH = 2;

/** Samples of a multisample texture: llvmpipe offers 4 besides 1, and Godot lowers any other count to it. */
const MULTISAMPLES = 4;

/** Elements of a runtime-sized array: enough for every index the filled values make. */
const RUNTIME_ELEMENTS = 32;

const GROUPS = [1, 1, 1];

const VERSION = 'variant';

/** Each `MODE_` define a template tests, in the order it first names them. */
const modesOf = (text) => [...new Set(Array.from(text.matchAll(/\bMODE_\w+/g), ([mode]) => mode))];

/** The template with one mode defined through a `#[versions]` section, as a user's file would. */
const withMode = (text, mode) => (mode ? `#[versions]\n${VERSION} = "#define ${mode}\\n";\n${text}` : text);

/** Mismatches with a cause the port does not own, by template file and mode. */
const KNOWN_CAUSES = {
  'environment/voxel_gi.glsl': {
    MODE_UPDATE_MIPMAPS:
      'order: the filled child indices name cells other invocations write in the same dispatch',
  },
};

/** Godot's RenderingDevice compute templates, each with no mode and with each of its modes. */
export function templateVariants(templateFiles) {
  return Object.entries(templateFiles)
    .filter(([key, text]) => !key.startsWith('gles3/') && /^#\[compute\]/m.test(text))
    .flatMap(([key, text]) => ['', ...modesOf(text)].map((mode) => ({ key, mode })));
}

const dimensionOf = (type = '') =>
  type.endsWith('3D') ? '3d' : /2D(MS)?Array$/.test(type) ? '2d array' : '2d';

/** A format for a resource that names none, from its type: unsigned, signed or float channels. */
const unnamedFormat = (type = '') =>
  /^u(sampler|texture|image)/.test(type)
    ? 'DATA_FORMAT_R32G32B32A32_UINT'
    : /^i(sampler|texture|image)/.test(type)
      ? 'DATA_FORMAT_R32G32B32A32_SINT'
      : 'DATA_FORMAT_R32G32B32A32_SFLOAT';

const isMultisample = (type = '') => /2DMS(Array)?$/.test(type);

function imageResource(resource) {
  const dimension = dimensionOf(resource.type);
  const depth = dimension === '2d' ? 1 : IMAGE_DEPTH;
  const format = resource.format ?? unnamedFormat(resource.type);
  const samples = isMultisample(resource.type) ? MULTISAMPLES : 1;
  const bytes = filledImage(format, IMAGE_SIDE * IMAGE_SIDE * depth * samples);
  const image = { width: IMAGE_SIDE, height: IMAGE_SIDE, depth, dimension, format, bytes };
  return samples > 1 ? { ...image, samples } : image;
}

function bufferResource(resource) {
  const { layout } = resource;
  const last = layout.members.at(-1);
  const isRuntime = last?.type.kind === 'array' && last.type.length === undefined;
  const byteLength = isRuntime ? last.offset + last.type.stride * RUNTIME_ELEMENTS : layout.size;
  return { bytes: filledLayout(layout, byteLength) };
}

/** A linear clamped sampler, so a template's filtered reads differ from its fetches. */
const SAMPLER = { filter: 'linear', repeat: 'clamp' };

function resourceOf(resource) {
  if (resource.kind === 'sampler') return { sampler: SAMPLER };
  if (resource.count !== undefined)
    return { elements: Array.from({ length: resource.count }, () => imageResource(resource)) };
  const isBuffer = resource.kind === 'storage buffer' || resource.kind === 'uniform buffer';
  return isBuffer ? bufferResource(resource) : imageResource(resource);
}

const caseResource = (resource) => ({
  set: resource.set,
  binding: resource.binding,
  type: resource.kind,
  ...resourceOf(resource),
});

const keyOf = ({ set, binding }) => `${set}:${binding}`;

/** The module's key for an include path: a `thirdparty/` include starts at Godot's tree root. */
const keyOfInclude = (path) =>
  path.includes('thirdparty/') ? path.slice(path.indexOf('thirdparty/')) : path;

/** The template's file and every file it includes, each by the path its includer reads it at. */
function filesOf(api, templateFiles, key, text) {
  const files = { [key]: text };
  const compilation = api.compileCompute({
    path: key,
    text,
    version: text.startsWith('#[versions]') ? VERSION : undefined,
    readInclude: (path) => {
      const included = templateFiles[keyOfInclude(path)];
      if (included !== undefined) files[path] = included;
      return included;
    },
  });
  return { files, compilation };
}

/** Each variant as a case: one dispatch over filled inputs, or only the verdict where the port refuses. */
export function templateCases(api, templateFiles) {
  return templateVariants(templateFiles).map(({ key, mode }) => {
    const text = withMode(templateFiles[key], mode);
    const { files, compilation } = filesOf(api, templateFiles, key, text);
    const named = {
      name: `template ${key}${mode ? ` ${mode}` : ''}`,
      files,
      shader: key,
      version: mode ? VERSION : undefined,
      knownCause: KNOWN_CAUSES[key]?.[mode],
    };
    const { program } = compilation;
    if (!program) return { ...named, compileOnly: true, resources: [], dispatches: [] };
    const resources = program.resources.map(caseResource);
    const pushConstant =
      program.pushConstant && filledLayout(program.pushConstant.layout, program.pushConstant.bytes);
    return {
      ...named,
      resources,
      dispatches: [{ groups: GROUPS, ...(pushConstant ? { pushConstant } : {}) }],
      compare: Object.fromEntries(
        program.resources.map((resource, index) => [keyOf(resource), tolerance(resource, resources[index])])
      ),
    };
  });
}
