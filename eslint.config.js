import eslint from '@eslint/js';
import tseslint from '@typescript-eslint/eslint-plugin';
import tsparser from '@typescript-eslint/parser';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import { frameGarbagePlugin } from './scripts/frameGarbage/frameGarbage.mjs';
import { gpuWaitPlugin } from './scripts/frameGarbage/gpuWait.mjs';
import { lifetimePlugin } from './scripts/frameGarbage/memoDispose.mjs';
import { stateHandoffPlugin } from './scripts/frameGarbage/stateHandoff.mjs';
import { layersPlugin } from './scripts/layers/layers.mjs';
import { workPlugin } from './scripts/work/workPlugin.mjs';

/** The imports that pull React or THREE into a module, for a file that must stay free of both. */
const REACT_AND_THREE_IMPORTS = [
  'three',
  'three/*',
  'react',
  'react-dom',
  '@react-three/*',
  '*.tsx',
  '**/*.tsx',
  '**/Component',
  '**/Component.js',
  '**/index.r3f',
  '**/index.r3f.js',
];

/**
 * Core feeds browser bundles (the web previewer, the webview, the vscode.dev extension), so only
 * `resources/diskProject.ts` may read the disk.
 */
const NODE_ONLY_MESSAGE =
  'Core ships to the browser: only resources/diskProject.ts may use Node built-ins, and only the tscn-lint CLI, the tscn-lsp server and their library entries may import it.';
const NODE_BUILTIN_PATHS = ['fs', 'fs/promises', 'path', 'os', 'url', 'child_process'].map((name) => ({
  name,
  message: NODE_ONLY_MESSAGE,
}));
const NODE_ONLY_PATTERNS = [
  { group: ['node:*', '**/diskProject', '**/diskProject.js'], message: NODE_ONLY_MESSAGE },
];

/** The directories of core besides `godot/` that the shader module must not import (ADR-0072). */
const CORE_DIRECTORIES_OUTSIDE_SHADERS = [
  'core',
  'languageFeatures',
  'linter',
  'nodes',
  'parser',
  'r3f',
  'resources',
  'testing',
  'utils',
  'workers',
];

/** An app that mounts the view imports these from `@textscene/renderer`, as an npm user does. */
export const RENDERER_ENTRY_NAMES = [
  'BootSplash',
  'CameraState',
  'CanvasView',
  'EditorCameraNode',
  'GlbPart',
  'JobWidth',
  'NodeHandle',
  'RenderWorkerHandle',
  'RenderWorkerOptions',
  'ResourceProvider',
  'Scene',
  'SceneFailure',
  'SceneFile',
  'SceneFileFailure',
  'SceneFileState',
  'SceneValue',
  'TscnCanvas',
  'UndrawnNode',
  'Variant',
  'View',
  'ViewFreelook',
  'ViewLoading',
  'ViewOptions',
  'ViewUpdate',
  'ViewQuality',
  'ViewShow',
  'ViewStatus',
  'ViewportMode',
  'configureJobWorkers',
  'mountScene',
  'openScene',
  'serveRenderWorker',
  'variant',
];
const RENDERER_ENTRY_MESSAGE =
  'Import the renderer from `@textscene/renderer`, the entry an npm user imports.';
const RENDERER_PAST_ENTRY = [
  {
    group: ['@textscene/core/renderer', '@textscene/core/resources/ResourceProvider'],
    message: RENDERER_ENTRY_MESSAGE,
  },
];
const RENDERER_NAMES_FROM_CORE = [
  { name: '@textscene/core', importNames: RENDERER_ENTRY_NAMES, message: RENDERER_ENTRY_MESSAGE },
];
const DISK_PROJECT_PATTERNS = [
  { group: ['@textscene/core/resources/diskProject'], message: NODE_ONLY_MESSAGE },
];

/** Core, utils and the previewer run in the browser and in Node. */
const BROWSER_AND_NODE_SOURCES = [
  'packages/textscene-core/src/**/*.{ts,tsx}',
  'packages/textscene-utils/src/**/*.{ts,tsx}',
  'packages/textscene-previewer/src/**/*.{ts,tsx}',
];

/** The shader module's imports (ADR-0072). */
const SHADER_MODULE_IMPORTS = {
  group: [
    'react',
    'react/*',
    'react-dom',
    'react-dom/*',
    '@react-three/*',
    '*.tsx',
    '**/*.tsx',
    ...CORE_DIRECTORIES_OUTSIDE_SHADERS.flatMap((directory) => [`**/${directory}`, `**/${directory}/**`]),
    // A three.js path such as `three/addons/utils/*` ends in a core directory's name.
    '!three/**',
    // These files of utils import nothing, so the bundle inlines them (ADR-0072).
    '!@textscene/utils',
    '!@textscene/utils/byKey',
    '!@textscene/utils/perObject',
    '!@textscene/utils/truncate',
    '!@textscene/utils/logger',
  ],
  message:
    'The shader module imports only three.js, godot/, @textscene/utils/{byKey,perObject,truncate,logger} and its own files (ADR-0072). Read a value of the renderer through a pipeline input instead.',
};

// The effects and the shader's back buffer each used to draw every opaque surface again.
const SHARED_NORMAL_ROUGHNESS = {
  group: [
    '**/pipeline/normalRoughnessDraws',
    '**/pipeline/normalRoughnessDraws.js',
    '**/pipeline/normalRoughnessPrepass',
    '**/pipeline/normalRoughnessPrepass.js',
  ],
  importNames: ['normalRoughnessDrawOf', 'NormalRoughnessPrepass'],
  message:
    'Read prepassView().buffers from the shader pipeline. Drawing the normals again repeats the opaque list (ADR-0099).',
};

/** The CPU evaluator builds or copies a typed value only through meteredValues.ts, which spends its lanes. */
const UNMETERED_VALUES = {
  group: ['./values.js', '**/cpu/values.js'],
  importNames: ['cloned', 'zeroValue'],
  message:
    'Build or copy a value with zeroCopierFor or copied (cpu/meteredValues.ts), which spend its lanes as steps. Or add `// eslint-disable-next-line no-restricted-imports -- <what bounds the copy>`.',
};

/** One `no-restricted-imports` setting: a later block's setting replaces an earlier one, so each block lists every group it needs. */
function restrictedImports(patterns, paths = []) {
  return ['error', { paths, patterns }];
}

/** The previewer's imports of a workspace package: the entries it may read, and `allowed` beside them. */
function previewerEntriesOnly(...allowed) {
  return {
    group: [
      '@textscene/*',
      '!@textscene/renderer',
      '!@textscene/utils',
      '!@textscene/core',
      '@textscene/core/*',
      '!@textscene/core/godot',
      '!@textscene/core/animationTransport',
      ...allowed,
      '**/textscene-*/**',
    ],
    message:
      'The previewer imports only @textscene/renderer, @textscene/core/godot, @textscene/utils/* and @textscene/core/animationTransport (#1532), never a path into another package (ADR-0092).',
  };
}

const PREVIEWER_NOT_CORE_ROOT = {
  name: '@textscene/core',
  message: 'The previewer reads the view through @textscene/renderer (ADR-0092).',
};

/**
 * `registerAll` takes a validator table's parts as separate arguments and throws on a key two of
 * them share. A spread merges the parts first, last-wins, so the earlier validator is gone before
 * the check runs.
 */
const REGISTER_ALL_SPREAD = {
  selector: [
    "CallExpression[callee.property.name='registerAll'] SpreadElement",
    "CallExpression[callee.name='registerAll'] SpreadElement",
  ].join(', '),
  message:
    'Pass each part of a validator table to registerAll as its own argument. A spread keeps the last validator for a shared key and drops the earlier one without a report.',
};

/** A hand-built cache keyed by an object, beside `perObject`, is a duplicate of it. */
const MODULE_WEAKMAP = {
  selector: [
    "Program > VariableDeclaration > VariableDeclarator > NewExpression.init[callee.name='WeakMap']",
    "Program > ExportNamedDeclaration > VariableDeclaration > VariableDeclarator > NewExpression.init[callee.name='WeakMap']",
  ].join(', '),
  message:
    'Build a cache keyed by an object with perObject (@textscene/utils/perObject, its keeps and stamp options), or add `// eslint-disable-next-line no-restricted-syntax -- <the reason perObject does not fit>`.',
};

/** three's 2D texture helper adds a UV-matrix uniform that updates each draw: Godot has no UV matrix. */
const THREE_TEXTURE_HELPER = {
  selector:
    "ImportDeclaration[source.value=/^three\\/(tsl|webgpu)$/] > ImportSpecifier[imported.name='texture'], NewExpression[callee.name='TextureNode']",
  message:
    'Read a texture with shaderUvTexture (shaders/uniforms/shaderUvTexture.ts), which has no UV-matrix uniform to update each draw.',
};

/** three r186 renamed `Source`, and each construction of the old name warns in the console. */
const THREE_DEPRECATED_SOURCE = {
  selector:
    "MemberExpression[object.name='THREE'][property.name='Source'], ImportDeclaration[source.value='three'] > ImportSpecifier[imported.name='Source']",
  message: 'Use TextureSource: three r186 renamed Source, and constructing the old name warns.',
};

const CUBE_MIPMAP_GENERATION = {
  selector:
    "CallExpression:matches([callee.computed=false][callee.property.name='generateMipmap'], [callee.property.value='generateMipmap'])" +
    ":matches([arguments.0.computed=false][arguments.0.property.name='TEXTURE_CUBE_MAP'], [arguments.0.property.value='TEXTURE_CUBE_MAP'])",
  message:
    'Downsample rendered cube faces explicitly as CubeRadiance does to avoid Windows WARP context loss (#2444). This guard covers direct WebGL calls only.',
};

/** A GL query of state three tracks waits on the GPU process: three's own record answers at no cost. */
const GL_BINDING_QUERY = {
  selector:
    "CallExpression[callee.property.name='getParameter'] > MemberExpression.arguments:first-child[property.name=/_BINDING(_2D)?$|^SAMPLES$/]",
  message:
    "Read three's record instead (renderer.getRenderTarget, renderer.properties, renderer.state): a getParameter of a binding waits on the GPU process. A raw bind between draws must restore the unit's texture, which three's state cannot report, so it keeps its query behind a disable (rowStore.ts uploadBetweenDraws).",
};

/** A node updated each draw repeats its work for every object a frame draws: once a frame is the default. */
const NODE_UPDATE_PER_DRAW = {
  selector: [
    "PropertyDefinition[key.name='updateType'] > MemberExpression.value[property.name=/^(RENDER|OBJECT)$/]",
    "AssignmentExpression[left.property.name='updateType'] > MemberExpression.right[property.name=/^(RENDER|OBJECT)$/]",
  ].join(', '),
  message:
    'Update the node once a frame with NodeUpdateType.FRAME, or add `// eslint-disable-next-line no-restricted-syntax -- <what changes between draws>`.',
};

/** `Math.max(...x)` and `Math.min(...x)` throw RangeError past about 10^5 elements. */
const MATH_EXTENT_SPREAD = {
  selector: "CallExpression[callee.object.name='Math'][callee.property.name=/^(max|min)$/] > SpreadElement",
  message:
    'Use maxOf or minOf (godot/math/extremes.ts), or an index loop: spread arguments throw RangeError past about 10^5 elements. Or add `// eslint-disable-next-line no-restricted-syntax -- <the bound on the length>`.',
};

/** An unanchored run before `$` is quadratic. Exempt: `.*$` with `m`. Missed: a `^` pattern with a `|`. */
const TRAILING_RUN_REGEX = {
  selector:
    'Literal[regex.pattern=/(?:[+*]|\\}|\\))\\$$/]:not([regex.pattern=/^\\^/]):not([regex.pattern=/\\.\\*\\$$/][regex.flags=/m/])',
  message:
    'Trim from the end with rstrip (godot/string/rstrip.ts) or a loop: a trailing-run regex backtracks quadratically. Or add `// eslint-disable-next-line no-restricted-syntax -- <the bound on the input>`.',
};

/** `key in TABLE` matches the prototype keys of a user-text key, such as "constructor" or "toString". */
const IN_UPPER_CASE_TABLE = {
  selector: "BinaryExpression[operator='in'][left.type!='Literal'][right.name=/^[A-Z][A-Z0-9_]+$/]",
  message:
    'Use Object.hasOwn(TABLE, key): `in` also matches the prototype keys of an object. Or add `// eslint-disable-next-line no-restricted-syntax -- <why the key is never user text>`.',
};

/** three's image loaders make an `img` element, which a render worker has no document to make (ADR-0122). */
const THREE_DOM_LOADER = {
  selector:
    "NewExpression[callee.object.name='THREE'][callee.property.name=/^(TextureLoader|ImageLoader|CubeTextureLoader)$/]",
  message:
    'Load an image with urlTexture or decodeImage (resources/formats/image), which decode in a render worker too. Or add `// eslint-disable-next-line no-restricted-syntax -- <why this runs only on the page>`.',
};

/** A render worker has no DOM: a bare reference to one of these throws there (ADR-0122). */
const DOM_GLOBALS = [
  'window',
  'document',
  'navigator',
  'location',
  'Image',
  'DOMParser',
  'XMLSerializer',
  'localStorage',
  'sessionStorage',
  'HTMLElement',
  'HTMLCanvasElement',
  'HTMLImageElement',
  'HTMLVideoElement',
].map((name) => ({
  name,
  message: `A render worker has no ${name} (ADR-0122). Read globalThis.${name} where it may be missing, read the page through utils/pageEnvironment, or reach the stage through useStageElement.`,
}));
/** WebGL flips no ImageBitmap on upload, so a bitmap texture draws upside down in a basic material. */
const IMAGE_BITMAP_GLOBAL = {
  name: 'createImageBitmap',
  message:
    'Decode an image through resources/formats/image/textureProcessing: a texture of a bitmap draws upside down in a material that reads flipY.',
};

const SHADER_WALK = 'CallExpression[callee.name=/^(everyExpression(In)?|everyStatement)$/]';
const ARRAY_SEARCH =
  'CallExpression[callee.property.name=/^(some|every|find|findIndex|indexOf|includes)$/] > MemberExpression.callee > ';
const FLATTENED_WALK =
  ARRAY_SEARCH +
  "CallExpression.object[callee.property.name='flatMap'] > ArrowFunctionExpression.arguments > ";
const EAGER_SHADER_SEARCH = {
  selector: [
    [ARRAY_SEARCH, 'object'],
    [FLATTENED_WALK, 'body'],
  ]
    .flatMap(([parent, field]) => [
      parent + 'ArrayExpression.' + field + '[elements.length=1] > SpreadElement > ' + SHADER_WALK,
      parent +
        'CallExpression.' +
        field +
        "[callee.object.name='Array'][callee.property.name='from'][arguments.length=1] > " +
        SHADER_WALK,
    ])
    .join(', '),
  message:
    'Search a shader tree with someIn or a for-of loop. Copying the walk to an array visits every node even when the first matches.',
};

const LONE_OPERAND = {
  selector:
    ":matches(CallExpression[callee.property.name='map'] > ArrowFunctionExpression > " +
    "CallExpression.body[callee.property.name='expression'], " +
    "CallExpression[callee.property.name='expression'] > TSNonNullExpression > " +
    "MemberExpression[object.property.name='operands'], " +
    "CallExpression[callee.property.name='expression'] > MemberExpression[object.property.name='operands'])",
  message:
    'Compile the operands of one node with compiler.operands: it copies an operand that a later one may write. Or add `// eslint-disable-next-line no-restricted-syntax -- <why no later operand writes it>`.',
};

const HAND_ROLLED_WRITE = {
  selector: "MemberExpression[property.name='length'] > CallExpression.object[callee.name='writtenTargets']",
  message:
    'Ask whether a node writes with writesOrCalls or WriteFinder from template/compute/sideEffects.ts: an atomic or an image store writes through an `in` operand, which writtenTargets does not list.',
};

const HAND_ROLLED_SCOPE = {
  selector:
    ':matches(ClassDeclaration[id.name=/Scope$/], ' +
    'TSTypeAliasDeclaration[id.name=/Scope$/] > TSTypeReference.typeAnnotation[typeName.name=/Map$/], ' +
    "NewExpression[callee.name='Map'][arguments.0.name=/^(outer|inner|scope|enclosing|parent)$|Scope$/], " +
    "NewExpression[callee.name='Map'][arguments.0.property.name=/^(outer|inner|scope|enclosing|parent)$|Scope$|Globals$/])",
  message:
    'Keep names in a NameScope and walk blocks with innerScopes from language/nameScope.ts: a copied map per block gave if/else branches and switch labels the wrong scope.',
};

const JSON_KEY = {
  selector: "CallExpression[callee.object.name='JSON'][callee.property.name='stringify']",
  message:
    'Key a compute cache or comparison with text built from its parts, as printExpression or a join: JSON.stringify follows field order, and writes -0 as 0 and NaN and Infinity as null.',
};

const UNBOUNDED_MODULE_CACHE = {
  selector:
    ':matches(Program, ExportNamedDeclaration) > VariableDeclaration > ' +
    'VariableDeclarator:not([id.typeAnnotation.typeAnnotation.typeName.name=/^Readonly/]) > ' +
    'NewExpression.init[callee.name=/^(Map|Set)$/][arguments.length=0]',
  message:
    'A module Map or Set that runs fill outlives every program, and user input can grow it: bound it, key it with perObject, or add `// eslint-disable-next-line no-restricted-syntax -- <what bounds it>`.',
};

/** The guards of every compute pass: the names it scopes, the keys it compares, and the caches it keeps. */
const PASS_LOCAL_NAME = {
  selector:
    "CallExpression[callee.name=/^(variable|declaration)$/][arguments.0.type='Literal']" +
    ':not([arguments.0.value=/^(compute_|gl_)/])',
  message:
    'Name a lowering value with the compute_ prefix, which webgl2Plan keeps out of user programs, or take one from FreshNames: a bare name can shadow a user global.',
};

const COMPUTE_GUARDS = [HAND_ROLLED_SCOPE, JSON_KEY, UNBOUNDED_MODULE_CACHE, PASS_LOCAL_NAME];

/** A restored context refuses a lost one's object, so an object that may outlive a restore checks first. */
const RAW_GL_DELETE = {
  selector:
    'CallExpression[callee.property.name=/^delete(Buffer|Framebuffer|Query|Renderbuffer|Sampler|Texture|VertexArray)$/]',
  message:
    'Delete a WebGL object through deletionOf (shaders/contextRestores), which skips an object of a lost context. Or add `// eslint-disable-next-line no-restricted-syntax -- <why no restore comes between the make and the delete>`.',
};

/** An Adreno 840 loses the copy when a draw of the same frame reads the source, and reports no error. */
const RAW_GL_BUFFER_COPY = {
  selector: "CallExpression[callee.property.name='copyBufferSubData']",
  message:
    'Upload the words again with bufferSubData, or add a buffer beside the full one (BlockArena): an Adreno driver loses a copy from a buffer that a draw of the frame reads.',
};

// A host can name optional and readonly fields. A logical expression can return a record.
const PASS_CONDITION = {
  selector: [
    ':matches(PropertyDefinition, TSPropertySignature)' +
      '[readonly=false][optional=false][computed=false][key.type="Identifier"][key.name=/^[a-z]+$/]' +
      ':not([accessibility=/^(private|protected)$/])' +
      ':matches([value.raw=/^(true|false)$/], [typeAnnotation.typeAnnotation.type="TSBooleanKeyword"])',
    'VariableDeclaration[kind="const"] > VariableDeclarator[id.name=/^[a-z]+$/]' +
      ':matches([init.operator="==="], [init.operator="!=="], ' +
      '[init.type="CallExpression"][init.callee.computed=false][init.callee.property.name="has"])',
  ].join(', '),
  message: 'Name a pass flag as a condition. Use isPacked for the flag and packed for the data.',
};

const RENDERER_NAME = '/^(gl|webgl|renderer)$/';

// Restoring a renderer captured before canvas setup can drop every draw scope in a worker.
const RENDER_SCOPE = {
  selector:
    'AssignmentExpression[left.type="MemberExpression"]' +
    `:matches([left.object.name=${RENDERER_NAME}], ` +
    `[left.object.computed=false][left.object.property.name=${RENDERER_NAME}], ` +
    `[left.object.computed=true][left.object.property.value=${RENDERER_NAME}])` +
    ':matches([left.computed=false][left.property.name="render"], [left.computed=true][left.property.value="render"])',
  message:
    'Use wrapSceneRender (shaders/pipeline/drawScope) so the pass buffers and nested draw state survive cleanup.',
};

const GPU_PARTICLE_WORK = {
  selector: [
    "ImportDeclaration[importKind!='type'] > ImportSpecifier[importKind!='type'][imported.name=/^(ParticleProcess|ShaderParticles|settleShaderParticles|FrameStepper)$/]",
    'NewExpression[callee.property.name=/^(ParticleProcess|ShaderParticles|FrameStepper)$/]',
    'NewExpression[callee.property.value=/^(ParticleProcess|ShaderParticles|FrameStepper)$/]',
    "CallExpression[callee.property.name='settleShaderParticles']",
    "CallExpression[callee.property.value='settleShaderParticles']",
  ].join(', '),
  message: 'Run GPU emitters through useSettledParticles so hidden or inactive emitters skip GPU work.',
};

/** Every source block repeats these: one block's `no-restricted-syntax` options replace another's. */
const SOURCE_GUARDS = [
  MATH_EXTENT_SPREAD,
  TRAILING_RUN_REGEX,
  IN_UPPER_CASE_TABLE,
  RAW_GL_DELETE,
  RAW_GL_BUFFER_COPY,
];
const BROWSER_AND_NODE_GUARDS = [
  EAGER_SHADER_SEARCH,
  REGISTER_ALL_SPREAD,
  MODULE_WEAKMAP,
  NODE_UPDATE_PER_DRAW,
  THREE_TEXTURE_HELPER,
  THREE_DEPRECATED_SOURCE,
  GL_BINDING_QUERY,
  CUBE_MIPMAP_GENERATION,
  ...SOURCE_GUARDS,
];

const STEP_TYPE =
  "MemberExpression[property.name='type'][object.property.name='node']" +
  ":matches([object.object.name='step'], [object.object.property.name='step'])";
const CORE_GUARDS = [
  ...BROWSER_AND_NODE_GUARDS,
  {
    selector: ['left', 'right']
      .flatMap((side) => {
        const literal = side === 'left' ? 'right' : 'left';
        const comparison = `BinaryExpression[operator=/^(===|!==)$/][${literal}.value='Skeleton3D']:not(FunctionDeclaration[id.name='isSkeleton3D'] *)`;
        return [
          `${comparison} > ${STEP_TYPE}.${side}`,
          `${comparison} > ChainExpression.${side} > ${STEP_TYPE}`,
        ];
      })
      .join(', '),
    message: 'Use isSkeleton3D(step) to recognize a skeleton on the live tree.',
  },
];
const RENDER_GUARDS = [...CORE_GUARDS, RENDER_SCOPE];

const MODULE_EXPRESSION_CACHE = {
  selector:
    ':matches(:matches(Program, ExportNamedDeclaration) > VariableDeclaration > VariableDeclarator, ' +
    "ExportDefaultDeclaration) > CallExpression[callee.name='perObject']" +
    ":matches([arguments.0.params.0.typeAnnotation.typeAnnotation.typeName.name='Expression'], " +
    "[typeArguments.params.0.typeName.name='Expression'])",
  message:
    'Keep shader expression caches inside the pass that needs them. Processing entries from many edits can stall garbage collection.',
};

/**
 * A core test asserts a tier through `toBeAtTier`, `toBeAllAtTier` or a helper that records it.
 * `expect(d.severity)` records nothing, so the setup file's title check cannot see the test.
 */
const RAW_SEVERITY_ASSERTION = {
  selector: [
    "CallExpression[callee.name='expect'] > MemberExpression.arguments[property.name='severity']",
    "CallExpression[callee.name='expect'] > ChainExpression.arguments > MemberExpression[property.name='severity']",
  ].join(', '),
  message:
    "Assert a tier with expect(diagnostic).toBeAtTier(tier). A raw severity read records no tier, so the test title's tier goes unchecked.",
};

/** The waits of `scripts/` that answer, and do not throw, when their time runs out. */
const ANSWERING_WAITS = [
  'appearsWithin',
  'findCanvas',
  'findCaptureTarget',
  'findPreviewFrame',
  'pollInk',
  'sceneStillLoading',
  'settleCanvas',
  'stabilizeCanvas',
  'viewStillDrawing',
  'viewStillOpening',
  'waitForCanvas',
  'waitForCanvasChange',
  'waitForCaptureSettled',
  'waitForSizedCanvas',
];
const DROPPED_WAIT = {
  selector: `ExpressionStatement > AwaitExpression > CallExpression[callee.name=/^(${ANSWERING_WAITS.join('|')})$/]`,
  message:
    'Read what this wait answers: nothing else tells that its time ran out. settledFrame throws when a canvas never settles.',
};
/** A render worker answers an input after its frame, which a fixed wait outlasts only on a fast GPU. */
const FIXED_INPUT_WAIT = {
  selector: "CallExpression[callee.property.name='waitForTimeout'][arguments.0.name='SELECT_SETTLE_MS']",
  message: 'Wait with awaitInputShown (scripts/e2e/outliner.mjs), which waits for the render worker too.',
};

/**
 * The ESLint configuration for the monorepo. The TypeScript parser runs without type information:
 * no rule here reads types, and a type-aware parse costs a whole TypeScript program per run.
 */
export default [
  // Global ignores - must be first
  {
    ignores: [
      '**/node_modules/',
      '**/dist/',
      '**/out/',
      '**/build/',
      '**/.vscode-test/',
      '**/.vscode-test-web/',
      '**/.test-workspace/',
      '**/.test-workspace-web/',
      '**/.claude/',
      '**/.tmp/',
      '.spike/',
      // Vendored third-party source (minified); linted upstream, not here.
      'scripts/gif/gifenc.mjs',
      // The consumer app is copied into a temporary project, which type-checks and builds it.
      'scripts/renderer-consumer/app/',
    ],
  },

  eslint.configs.recommended,

  // TypeScript checks every identifier, so `no-undef` only adds false reports on its global types,
  // such as `Transferable`. typescript-eslint advises turning it off for TypeScript files.
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      'no-undef': 'off',
    },
  },

  // TypeScript files - Node.js environment (extension main code, linter CLI, TS config files)
  {
    files: [
      'apps/textscene-vscode/src/**/*.ts',
      'apps/textscene-linter/src/**/*.ts',
      'apps/textscene-lsp/src/**/*.ts',
      'apps/textscene-tscn/src/**/*.ts',
      'apps/textscene-renderer/src/**/*.ts',
      'apps/textscene-three-godot-shaders/src/**/*.ts',
      'packages/textscene-dev-kit/src/**/*.ts',
      '**/*.config.ts',
      'vitest.shared.ts',
    ],
    ignores: ['apps/textscene-vscode/src/webview/**/*.ts'],
    languageOptions: {
      parser: tsparser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
      globals: {
        ...globals.node,
      },
    },
    plugins: {
      '@typescript-eslint': tseslint,
    },
    rules: {
      ...tseslint.configs.recommended.rules,
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
        },
      ],
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/no-explicit-any': 'warn',
    },
  },

  {
    files: BROWSER_AND_NODE_SOURCES,
    languageOptions: {
      parser: tsparser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    plugins: {
      '@typescript-eslint': tseslint,
      'react-hooks': reactHooks,
    },
    rules: {
      ...tseslint.configs.recommended.rules,
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
        },
      ],
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/no-explicit-any': 'warn',
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },

  // Core's production code reads no disk outside `resources/diskProject.ts`. The two blocks below
  // replace this setting for their files, so they repeat the Node groups.
  {
    files: ['packages/textscene-core/src/**/*.{ts,tsx}'],
    ignores: [
      '**/*.test.ts',
      '**/*.test.tsx',
      '**/*.testkit.ts',
      '**/*.testkit.tsx',
      'packages/textscene-core/src/**/testing/**',
      'packages/textscene-core/src/resources/diskProject.ts',
    ],
    rules: {
      'no-restricted-imports': restrictedImports(NODE_ONLY_PATTERNS, NODE_BUILTIN_PATHS),
    },
  },

  // A node type's parser and linter entry points stay React- and THREE-free (ADR-0001): only
  // `index.r3f.ts` imports the render component. This is the fast editor-time guard against the
  // obvious leak. `linter/reactFree.test.ts` checks the whole module graph.
  {
    files: [
      'packages/textscene-core/src/nodes/**/index.ts',
      'packages/textscene-core/src/nodes/**/index.linter.ts',
    ],
    rules: {
      'no-restricted-imports': restrictedImports(
        [
          {
            group: REACT_AND_THREE_IMPORTS,
            message:
              'Parser/linter slice entry points must stay React/THREE-free (ADR-0001). Register the render component in index.r3f.ts instead.',
          },
          ...NODE_ONLY_PATTERNS,
        ],
        NODE_BUILTIN_PATHS
      ),
    },
  },

  // The language-feature engine runs in the VS Code extension host and the `tscn-lsp`
  // server, both plain Node bundles, so it stays React- and THREE-free.
  // `languageFeatures/reactFree.test.ts` checks the whole module graph.
  {
    files: ['packages/textscene-core/src/languageFeatures/**/*.ts'],
    ignores: ['**/*.test.ts', '**/*.testkit.ts'],
    rules: {
      'no-restricted-imports': restrictedImports(
        [
          {
            group: REACT_AND_THREE_IMPORTS,
            message:
              'The language-feature engine must stay React/THREE-free, so the extension host and the tscn-lsp server can import it.',
          },
          ...NODE_ONLY_PATTERNS,
        ],
        NODE_BUILTIN_PATHS
      ),
    },
  },

  // A three.js app with no React draws with the shader module (ADR-0072); importRule.test.ts walks its graph.
  {
    files: ['packages/textscene-core/src/shaders/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': restrictedImports(
        [SHADER_MODULE_IMPORTS, SHARED_NORMAL_ROUGHNESS, ...NODE_ONLY_PATTERNS],
        NODE_BUILTIN_PATHS
      ),
    },
  },
  // A user program sets the sizes of its values, so every build or copy of one spends steps.
  {
    files: ['packages/textscene-core/src/shaders/compute/**/*.ts'],
    ignores: ['**/*.test.ts', 'packages/textscene-core/src/shaders/compute/cpu/meteredValues.ts'],
    rules: {
      'no-restricted-imports': restrictedImports(
        [SHADER_MODULE_IMPORTS, SHARED_NORMAL_ROUGHNESS, UNMETERED_VALUES, ...NODE_ONLY_PATTERNS],
        NODE_BUILTIN_PATHS
      ),
    },
  },

  // Test files are exempt: a registry test spreads a shared group on purpose, and a test builds
  // its own fixture caches.
  {
    files: ['packages/textscene-core/src/**/*.{ts,tsx}'],
    ignores: ['**/*.test.ts', '**/*.test.tsx'],
    rules: {
      'no-restricted-syntax': ['error', REGISTER_ALL_SPREAD, THREE_DOM_LOADER, ...SOURCE_GUARDS],
    },
  },

  // The view's code runs in a render worker as well as on the page (ADR-0122). A test runs on the page.
  {
    files: ['packages/textscene-core/src/**/*.{ts,tsx}', 'packages/textscene-utils/src/**/*.{ts,tsx}'],
    ignores: ['**/*.test.ts', '**/*.test.tsx', '**/*.testkit.ts', '**/*.testkit.tsx', '**/testing/**'],
    rules: { 'no-restricted-globals': ['error', ...DOM_GLOBALS, IMAGE_BITMAP_GLOBAL] },
  },
  {
    files: BROWSER_AND_NODE_SOURCES,
    ignores: ['**/*.test.ts', '**/*.test.tsx'],
    rules: {
      'no-restricted-syntax': ['error', ...BROWSER_AND_NODE_GUARDS],
    },
  },
  {
    files: ['packages/textscene-core/src/**/*.{ts,tsx}'],
    ignores: ['**/*.test.ts', '**/*.test.tsx'],
    rules: { 'no-restricted-syntax': ['error', ...CORE_GUARDS] },
  },
  // A second path into the particle process would bypass view requests and the inactive clock.
  {
    files: ['packages/textscene-core/src/{nodes,r3f}/**/*.{ts,tsx}'],
    ignores: [
      '**/*.test.{ts,tsx}',
      '**/*.testkit.{ts,tsx}',
      '**/testing/**',
      '**/nodes/shared/gpuparticles/useSettledParticles.tsx',
      '**/r3f/particlesShader/shaderSettle.ts',
    ],
    rules: {
      'no-restricted-syntax': ['error', ...RENDER_GUARDS, GPU_PARTICLE_WORK],
    },
  },
  {
    files: ['packages/textscene-core/src/shaders/pipeline/drawScope.ts'],
    rules: { 'no-restricted-syntax': ['error', ...CORE_GUARDS, MODULE_EXPRESSION_CACHE] },
  },
  {
    files: ['packages/textscene-core/src/shaders/**/*.ts'],
    ignores: ['**/*.test.ts', '**/pipeline/drawScope.ts'],
    rules: {
      'no-restricted-syntax': ['error', ...RENDER_GUARDS, MODULE_EXPRESSION_CACHE],
    },
  },
  {
    files: ['packages/textscene-core/src/shaders/{pipeline,spatial}/**/*.ts'],
    ignores: ['**/*.test.ts', '**/pipeline/drawScope.ts'],
    rules: {
      'no-restricted-syntax': ['error', ...RENDER_GUARDS, MODULE_EXPRESSION_CACHE, PASS_CONDITION],
    },
  },
  // The GLSL parser and the passes before compute share its scope rules.
  {
    files: [
      'packages/textscene-core/src/shaders/template/**/*.ts',
      'packages/textscene-core/src/shaders/language/constantReads.ts',
    ],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-syntax': ['error', ...RENDER_GUARDS, MODULE_EXPRESSION_CACHE, HAND_ROLLED_SCOPE],
    },
  },
  {
    files: [
      'packages/textscene-core/src/shaders/compute/**/*.ts',
      'packages/textscene-core/src/shaders/template/compute/**/*.ts',
    ],
    ignores: ['**/*.test.ts', '**/template/compute/sideEffects.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...RENDER_GUARDS,
        MODULE_EXPRESSION_CACHE,
        HAND_ROLLED_WRITE,
        ...COMPUTE_GUARDS,
      ],
    },
  },
  // An operand evaluated to a value's storage changes if a later operand writes that storage.
  {
    files: ['packages/textscene-core/src/shaders/compute/cpu/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...RENDER_GUARDS,
        MODULE_EXPRESSION_CACHE,
        LONE_OPERAND,
        HAND_ROLLED_WRITE,
        ...COMPUTE_GUARDS,
      ],
    },
  },
  // A scene or a shader sets the lengths of a loop and of a scan inside it, so the pair costs their product.
  {
    files: ['packages/textscene-core/src/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}', '**/*.testkit.{ts,tsx}', '**/testing/**'],
    plugins: { work: workPlugin },
    rules: { 'work/no-nested-scan': 'error' },
  },
  // The compile work budget bounds a shader's compile, so a product of two lengths it sets spends from it.
  {
    files: ['packages/textscene-core/src/shaders/{language,preprocessor,template,compute}/**/*.ts'],
    ignores: [
      '**/*.test.ts',
      '**/*.testkit.ts',
      // These run at dispatch time, where the compile budget is closed and a spend from it bounds nothing.
      'packages/textscene-core/src/shaders/compute/computeSession.ts',
      'packages/textscene-core/src/shaders/template/compute/tilePairs.ts',
    ],
    plugins: { work: workPlugin },
    rules: { 'work/nested-loop-spends-work': 'error' },
  },
  // A tile layer sets the polygons that these files merge and cut, against its geometry work budget.
  {
    files: ['packages/textscene-core/src/godot/math/{clipper/*,polypartition}.ts'],
    ignores: ['**/*.test.ts', '**/*.testkit.ts'],
    plugins: { work: workPlugin },
    rules: { 'work/nested-loop-spends-work': 'error' },
  },
  {
    files: ['packages/textscene-core/src/{resources,r3f/canvasShader,r3f/textureAtlas}/**/*.{ts,tsx}'],
    ignores: [
      '**/*.test.{ts,tsx}',
      '**/*.testkit.{ts,tsx}',
      '**/testing/**',
      '**/resources/ResourceLoader.ts',
    ],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...RENDER_GUARDS,
        GPU_PARTICLE_WORK,
        {
          selector: [
            'NewExpression[callee.name=/^(Worker|SharedWorker|WorkerJobRunner)$/]',
            'NewExpression[callee.property.name=/^(Worker|SharedWorker|WorkerJobRunner)$/]',
            'NewExpression[callee.property.value=/^(Worker|SharedWorker|WorkerJobRunner)$/]',
            'CallExpression[callee.property.name=/^(startBundledWorker|resourceJobs)$/]',
            'CallExpression[callee.property.value=/^(startBundledWorker|resourceJobs)$/]',
            "ImportDeclaration[importKind!='type'] > ImportSpecifier[importKind!='type'][imported.name=/^(startBundledWorker|WorkerJobRunner|resourceJobs)$/]",
          ].join(', '),
          message:
            'Schedule procedural work through the resource loader’s jobRunner to respect the shared worker limit.',
        },
      ],
    },
  },
  // The apps repeat the source guards: no block above covers them.
  {
    files: ['apps/*/src/**/*.{ts,tsx}'],
    ignores: ['**/*.test.ts', '**/*.test.tsx'],
    rules: {
      'no-restricted-syntax': ['error', ...SOURCE_GUARDS],
    },
  },

  // The utils package sits below core and the previewer, so it imports neither, and ships to the browser.
  {
    files: ['packages/textscene-utils/src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': restrictedImports(
        [
          ...NODE_ONLY_PATTERNS,
          {
            group: ['@textscene/*', '!@textscene/utils'],
            message:
              'The utils package imports no other workspace package: core and the previewer import it.',
          },
        ],
        NODE_BUILTIN_PATHS
      ),
    },
  },

  // The previewer reads core only through its entries (ADR-0092), in its tests too.
  {
    files: ['packages/textscene-previewer/src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': restrictedImports(
        [previewerEntriesOnly('!@textscene/dev-kit')],
        [PREVIEWER_NOT_CORE_ROOT]
      ),
    },
  },
  {
    files: ['packages/textscene-previewer/src/**/*.{ts,tsx}'],
    ignores: [
      '**/*.test.ts',
      '**/*.test.tsx',
      '**/*.testkit.ts',
      '**/*.testkit.tsx',
      'packages/textscene-previewer/src/**/testing/**',
    ],
    rules: {
      'no-restricted-imports': restrictedImports(
        [...NODE_ONLY_PATTERNS, previewerEntriesOnly()],
        [...NODE_BUILTIN_PATHS, PREVIEWER_NOT_CORE_ROOT]
      ),
    },
  },

  // The ESLint rule-arm guard. A rule reports only through a declared arm (`linter/ruleArms.ts`),
  // and `armEmits` derives the rule's `emits` from its arms. An object with a `ruleName` and no
  // `grounding` is a hand-written diagnostic that `emits` cannot see. `Linter.ts` takes a parse error's tier from the error, `ruleArms.ts` is
  // the arm API, and `testing/` builds expectations, so none of them is a rule.
  {
    files: ['packages/textscene-core/src/{nodes,linter}/**/*.ts'],
    ignores: [
      '**/*.test.ts',
      'packages/textscene-core/src/linter/testing/**',
      'packages/textscene-core/src/linter/Linter.ts',
      'packages/textscene-core/src/linter/ruleArms.ts',
    ],
    rules: {
      // Repeats the guards above: for these files, this block's options replace the block above's.
      'no-restricted-syntax': [
        'error',
        ...RENDER_GUARDS,
        GPU_PARTICLE_WORK,
        {
          selector:
            "ObjectExpression:has(> Property[key.name='ruleName']):not(:has(> Property[key.name='grounding']))",
          message:
            'Report a rule diagnostic through a declared arm: reportArm or armDiagnostic with a RuleArms entry, and emits: armEmits(arms).',
        },
      ],
    },
  },

  // Every 3D viewport must update dirty transforms and reuse the camera's projected objects.
  {
    files: ['packages/textscene-core/src/{nodes,r3f}/**/*.{ts,tsx}'],
    ignores: [
      '**/*.test.{ts,tsx}',
      '**/*.testkit.{ts,tsx}',
      '**/testing/**',
      '**/sceneCull/renderScene3D.ts',
      '**/nodes/**/index.ts',
      '**/nodes/**/index.linter.ts',
    ],
    rules: {
      'no-restricted-imports': restrictedImports(
        [
          ...NODE_ONLY_PATTERNS,
          SHARED_NORMAL_ROUGHNESS,
          {
            group: [
              '**/pipeline/godotRows',
              '**/pipeline/godotRows.js',
              '**/shaders',
              '**/shaders/index',
              '**/shaders/index.js',
            ],
            importNames: ['renderInGodotRows'],
            message:
              'Draw the 3D world through renderScene3D so still frames reuse world transforms and bounds.',
          },
        ],
        NODE_BUILTIN_PATHS
      ),
    },
  },

  // Core's renderer code imports downward through its layers (ADR-0092). A test mounts any layer.
  {
    files: ['packages/textscene-core/src/**/*.{ts,tsx}'],
    ignores: [
      '**/*.test.ts',
      '**/*.test.tsx',
      '**/*.testkit.ts',
      '**/*.testkit.tsx',
      'packages/textscene-core/src/**/testing/**',
    ],
    plugins: { layers: layersPlugin },
    rules: {
      'layers/import-down': 'error',
    },
  },

  // A per-frame function builds no garbage, never waits on the GPU, and needs no render (ADR-0110, ADR-0118).
  {
    files: ['packages/*/src/**/*.{ts,tsx}', 'apps/*/src/**/*.{ts,tsx}', 'examples/*/src/**/*.ts'],
    ignores: ['**/*.test.ts', '**/*.test.tsx', '**/*.testkit.ts', '**/*.testkit.tsx', '**/testing/**'],
    plugins: { frame: frameGarbagePlugin, gpu: gpuWaitPlugin, state: stateHandoffPlugin },
    rules: {
      'frame/no-garbage': 'error',
      'gpu/no-wait': 'error',
      'state/no-frame-handoff': 'error',
    },
  },

  // The port channel counts each page message, and the page loads a worker's path before it resolves it.
  {
    files: ['packages/textscene-core/src/r3f/renderThread/**/*.{ts,tsx}'],
    ignores: ['**/portChannel.ts', '**/*.test.ts', '**/*.test.tsx', '**/*.testkit.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          property: 'postMessage',
          message:
            'Send through the port channel (portChannel.ts), whose counter counts each change the worker draws. A raw post skips the count, so the view settles before the worker draws it.',
        },
        ...['getNode', 'getNodeOrNull'].map((property) => ({
          property,
          message:
            "Resolve a path the worker found with whenNodeLoads (scene/whenNodeLoads.ts). The page's scene loads an instance only when asked, so a lookup misses a node the worker draws.",
        })),
      ],
    },
  },

  // React may replay a cleanup while the next effect still uses the same material or draw.
  {
    files: ['packages/textscene-core/src/r3f/**/*.{ts,tsx}'],
    ignores: ['**/*.test.ts', '**/*.test.tsx', '**/*.testkit.ts', '**/*.testkit.tsx', '**/testing/**'],
    plugins: { lifetime: lifetimePlugin },
    rules: { 'lifetime/no-memo-dispose': 'error' },
  },

  {
    files: ['packages/textscene-core/src/{nodes,r3f}/**/*.{ts,tsx}'],
    ignores: ['**/*.test.ts', '**/*.test.tsx', '**/*.testkit.ts', '**/*.testkit.tsx', '**/testing/**'],
    rules: { 'frame/no-group-copy': 'error' },
  },

  // A draw reuses the camera list or the scene's tracked objects.
  {
    files: ['packages/textscene-core/src/{nodes,r3f,shaders}/**/*.{ts,tsx}'],
    ignores: ['**/*.test.ts', '**/*.test.tsx', '**/*.testkit.ts', '**/*.testkit.tsx', '**/testing/**'],
    rules: { 'frame/no-scene-traversal': 'error' },
  },

  // The 2D passes, filter probe and particle height field draw their own targets outside the 3D camera pass.
  {
    files: ['packages/textscene-core/src/{nodes,r3f}/**/*.{ts,tsx}'],
    ignores: [
      '**/*.test.{ts,tsx}',
      '**/*.testkit.{ts,tsx}',
      '**/testing/**',
      '**/sceneCull/renderScene3D.ts',
      '**/world2D/canvasFrame.ts',
      '**/lighting2d/lightAccumulationPass.ts',
      '**/directionalShadow/twoByteFilterProbe.ts',
      '**/particles/volume/useHeightFieldTexture.ts',
    ],
    rules: { 'frame/no-direct-scene-render': 'error' },
  },

  // The renderer transforms whole batches of bounds both on load and per frame.
  {
    files: ['packages/textscene-core/src/{r3f,shaders}/**/*.{ts,tsx}'],
    ignores: ['**/*.test.ts', '**/*.test.tsx', '**/*.testkit.ts', '**/*.testkit.tsx', '**/testing/**'],
    rules: { 'frame/use-box-transform': 'error' },
  },

  // The extension and the web previewer read a project through `vscode.workspace.fs` or fetch,
  // never through Node's disk provider, which a vscode.dev or browser bundle cannot load.
  {
    files: ['apps/textscene-vscode/src/**/*.{ts,tsx}', 'apps/textscene-web/src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': restrictedImports(DISK_PROJECT_PATTERNS),
    },
  },

  // The apps that mount the view reach the renderer only through its package entry.
  {
    files: ['apps/textscene-vscode/src/webview/**/*.{ts,tsx}', 'apps/textscene-web/src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': restrictedImports(
        [...DISK_PROJECT_PATTERNS, ...RENDERER_PAST_ENTRY],
        RENDERER_NAMES_FROM_CORE
      ),
    },
  },

  // Config files and scripts - Node.js environment
  {
    files: [
      '**/*.config.js',
      '**/*.config.mjs',
      '**/scripts/**/*.js',
      '**/scripts/**/*.mjs',
      'githooks/*.mjs',
      'apps/textscene-three-godot-shaders/tests/**/*.mjs',
      'examples/*/e2e/*.mjs',
    ],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },

  // A test reads what a wait did to its page, so it may drop the answer.
  {
    files: ['scripts/**/*.mjs'],
    ignores: ['**/*.test.mjs'],
    rules: { 'no-restricted-syntax': ['error', DROPPED_WAIT] },
  },
  {
    files: ['scripts/e2e/**/*.mjs'],
    ignores: ['**/*.test.mjs', 'scripts/e2e/outliner.mjs'],
    rules: { 'no-restricted-syntax': ['error', DROPPED_WAIT, FIXED_INPUT_WAIT] },
  },

  // The shader package's test pages run in the browser, beside three.js alone.
  {
    files: ['apps/textscene-three-godot-shaders/tests/**/page/*.js'],
    languageOptions: {
      globals: {
        ...globals.browser,
      },
    },
  },

  // An example game uses the renderer as an npm user does: its package entry and nothing else.
  {
    files: ['examples/*/src/**/*.ts'],
    languageOptions: {
      parser: tsparser,
      parserOptions: { ecmaVersion: 'latest', sourceType: 'module' },
      globals: { ...globals.browser },
    },
    plugins: { '@typescript-eslint': tseslint },
    rules: {
      ...tseslint.configs.recommended.rules,
      'no-restricted-imports': restrictedImports([
        {
          group: ['@textscene/*', '!@textscene/renderer', '**/packages/**', '**/apps/**'],
          message: 'An example imports only @textscene/renderer, as an npm user does.',
        },
      ]),
    },
  },

  // TypeScript files - Browser environment (web previewer, webview)
  {
    files: ['apps/textscene-web/src/**/*.{ts,tsx}', 'apps/textscene-vscode/src/webview/**/*.{ts,tsx}'],
    languageOptions: {
      parser: tsparser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
      globals: {
        ...globals.browser,
      },
    },
    plugins: {
      '@typescript-eslint': tseslint,
      'react-hooks': reactHooks,
    },
    rules: {
      ...tseslint.configs.recommended.rules,
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
        },
      ],
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/no-explicit-any': 'warn',
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },

  {
    files: ['packages/textscene-core/src/**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': ['error', RAW_SEVERITY_ASSERTION],
    },
  },

  // An ambient `.d.ts` names types a syntax-only rule cannot resolve, so `no-undef`
  // reports each one.
  {
    files: ['**/*.d.ts'],
    rules: {
      'no-undef': 'off',
    },
  },

  // Test files
  {
    // `*.testkit.ts` is the repo's spelling for a test-only helper module that
    // is not itself a suite; vitest excludes it from coverage the same way.
    files: [
      '**/*.test.ts',
      '**/*.spec.ts',
      '**/*.test.tsx',
      '**/*.spec.tsx',
      '**/*.testkit.ts',
      '**/*.testkit.tsx',
      '**/*test-setup.ts',
    ],
    languageOptions: {
      parser: tsparser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
      globals: {
        ...globals.node,
        ...globals.mocha,
      },
    },
    plugins: {
      '@typescript-eslint': tseslint,
    },
    rules: {
      ...tseslint.configs.recommended.rules,
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
        },
      ],
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/no-explicit-any': 'off', // Allow 'any' in test files for mocking
    },
  },
];
