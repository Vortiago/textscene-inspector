import type { InstructionRow } from '../language/instructionTable.generated.js';
import {
  BITWISE_SUBGROUP_OPERATIONS,
  OWN_VALUE_SUBGROUP_FUNCTIONS,
  SUBGROUP_OPERATIONS,
} from '../language/subgroupOperations.js';
import type { StageName } from './stages.js';

/** A built-in variable: its type, its array size, and whether a stage only reads it. */
export interface BuiltInVariable {
  readonly type: string;
  readonly arraySize?: number;
  readonly isReadOnly?: true;
  readonly isConst?: boolean;
}

const read = (type: string): BuiltInVariable => ({ type, isReadOnly: true });
const write = (type: string): BuiltInVariable => ({ type });

const SUBGROUP: Readonly<Record<string, BuiltInVariable>> = {
  gl_SubgroupSize: read('uint'),
  gl_SubgroupInvocationID: read('uint'),
  gl_SubgroupEqMask: read('uvec4'),
  gl_SubgroupGeMask: read('uvec4'),
  gl_SubgroupGtMask: read('uvec4'),
  gl_SubgroupLeMask: read('uvec4'),
  gl_SubgroupLtMask: read('uvec4'),
};

/** The `gl_*` variables of each stage. */
export const STAGE_VARIABLES: Readonly<Record<StageName, Readonly<Record<string, BuiltInVariable>>>> = {
  vertex: {
    gl_VertexIndex: read('int'),
    gl_InstanceIndex: read('int'),
    // GLSL ES 3.00's names, which GLES3's templates read.
    gl_VertexID: read('int'),
    gl_InstanceID: read('int'),
    gl_BaseVertex: read('int'),
    gl_BaseInstance: read('int'),
    gl_DrawID: read('int'),
    gl_ViewIndex: read('int'),
    gl_Position: write('vec4'),
    gl_PointSize: write('float'),
    ...SUBGROUP,
  },
  fragment: {
    gl_FragCoord: read('vec4'),
    gl_FrontFacing: read('bool'),
    gl_PointCoord: read('vec2'),
    gl_SampleID: read('int'),
    gl_SamplePosition: read('vec2'),
    gl_HelperInvocation: read('bool'),
    gl_ViewIndex: read('int'),
    gl_FragDepth: write('float'),
    gl_SampleMask: { type: 'int', arraySize: 1 },
    gl_SampleMaskIn: { type: 'int', arraySize: 1, isReadOnly: true },
    ...SUBGROUP,
  },
  compute: {
    gl_NumWorkGroups: read('uvec3'),
    gl_WorkGroupID: read('uvec3'),
    gl_LocalInvocationID: read('uvec3'),
    gl_GlobalInvocationID: read('uvec3'),
    gl_LocalInvocationIndex: read('uint'),
    gl_WorkGroupSize: { type: 'uvec3', isReadOnly: true, isConst: true },
    gl_NumSubgroups: read('uint'),
    gl_SubgroupID: read('uint'),
    ...SUBGROUP,
  },
};

const SUBGROUP_TYPES = ['genF', 'genI', 'genU', 'genB'];

/** The arithmetic, vote, ballot, shuffle, clustered and quad functions of `GL_KHR_shader_subgroup`. */
function subgroupDeclarations(): string[] {
  const typesOf = (operation: string) =>
    BITWISE_SUBGROUP_OPERATIONS.includes(operation) ? ['genI', 'genU', 'genB'] : ['genF', 'genI', 'genU'];
  const ofAnyType = OWN_VALUE_SUBGROUP_FUNCTIONS.filter(
    (name) => name !== 'subgroupAll' && name !== 'subgroupAny'
  );
  const withId = new Set([
    'subgroupBroadcast',
    'subgroupShuffle',
    'subgroupShuffleXor',
    'subgroupShuffleUp',
    'subgroupShuffleDown',
    'subgroupQuadBroadcast',
  ]);
  return [
    'bool subgroupElect()',
    'bool subgroupAll(bool)',
    'bool subgroupAny(bool)',
    ...SUBGROUP_TYPES.map((type) => `bool subgroupAllEqual(${type})`),
    ...SUBGROUP_OPERATIONS.flatMap((operation) =>
      typesOf(operation).flatMap((type) => [
        `${type} subgroup${operation}(${type})`,
        `${type} subgroupInclusive${operation}(${type})`,
        `${type} subgroupExclusive${operation}(${type})`,
        `${type} subgroupClustered${operation}(${type}, uint)`,
      ])
    ),
    ...ofAnyType.flatMap((name) =>
      SUBGROUP_TYPES.map((type) => `${type} ${name}(${type}${withId.has(name) ? ', uint' : ''})`)
    ),
    'uvec4 subgroupBallot(bool)',
    'bool subgroupInverseBallot(uvec4)',
    'bool subgroupBallotBitExtract(uvec4, uint)',
    'uint subgroupBallotBitCount(uvec4)',
    'uint subgroupBallotInclusiveBitCount(uvec4)',
    'uint subgroupBallotExclusiveBitCount(uvec4)',
    'uint subgroupBallotFindLSB(uvec4)',
    'uint subgroupBallotFindMSB(uvec4)',
  ];
}

const ATOMIC_OPERATIONS = ['Add', 'Min', 'Max', 'And', 'Or', 'Xor', 'Exchange'];

/** The atomic that compares: it takes a second value, so its declaration differs from the others. */
const COMPARING_ATOMIC = 'CompSwap';

/** One atomic function: the operation it makes, on an image or on memory. */
export interface AtomicOperation {
  readonly isImage: boolean;
  /** The name without its prefix: `Add` for `atomicAdd` and `imageAtomicAdd`. */
  readonly operation: string;
}

const ATOMIC_FUNCTIONS = new Map<string, AtomicOperation>(
  [...ATOMIC_OPERATIONS, COMPARING_ATOMIC].flatMap((operation) => [
    [`atomic${operation}`, { isImage: false, operation }],
    [`imageAtomic${operation}`, { isImage: true, operation }],
  ])
);

/**
 * The atomic operation a function name is, or nothing for any other name.
 *
 * @canonical The operation of an atomic memory or image function name
 */
export const atomicOperationOf = (name: string): AtomicOperation | undefined => ATOMIC_FUNCTIONS.get(name);
/** Section 8.12: each image type, the coordinate its texel takes, a sample index after it, and its size. */
const IMAGE_SHAPES = [
  ['image1D', 'int', 'int'],
  ['image2D', 'ivec2', 'ivec2'],
  ['image3D', 'ivec3', 'ivec3'],
  ['image2DRect', 'ivec2', 'ivec2'],
  ['imageCube', 'ivec3', 'ivec2'],
  ['imageBuffer', 'int', 'int'],
  ['image1DArray', 'ivec2', 'ivec2'],
  ['image2DArray', 'ivec3', 'ivec3'],
  ['imageCubeArray', 'ivec3', 'ivec3'],
  ['image2DMS', 'ivec2, int', 'ivec2'],
  ['image2DMSArray', 'ivec3, int', 'ivec3'],
] as const;

/** The image load, store, size and sample count functions of every image type. */
function imageDeclarations(): string[] {
  return [
    ...IMAGE_SHAPES.flatMap(([image, coordinate, size]) => [
      `gvec4 imageLoad(g${image}, ${coordinate})`,
      `void imageStore(g${image}, ${coordinate}, gvec4)`,
      `${size} imageSize(g${image})`,
    ]),
    'int imageSamples(gimage2DMS)',
    'int imageSamples(gimage2DMSArray)',
  ];
}

/** Sections 8.11 and 8.12: the atomic memory and image functions over `int` and `uint`. */
function atomicDeclarations(): string[] {
  return ['int', 'uint'].flatMap((scalar) => {
    const prefix = scalar[0] === 'u' ? 'u' : 'i';
    return [
      ...ATOMIC_OPERATIONS.map((operation) => `${scalar} atomic${operation}(${scalar}, ${scalar})`),
      `${scalar} atomic${COMPARING_ATOMIC}(${scalar}, ${scalar}, ${scalar})`,
      ...IMAGE_SHAPES.flatMap(([image, coordinate]) => [
        ...ATOMIC_OPERATIONS.map(
          (operation) => `${scalar} imageAtomic${operation}(${prefix}${image}, ${coordinate}, ${scalar})`
        ),
        `${scalar} imageAtomic${COMPARING_ATOMIC}(${prefix}${image}, ${coordinate}, ${scalar}, ${scalar})`,
      ]),
    ];
  });
}

/** Section 8.6: the matrix functions over non-square matrices, which the shading language has not. */
function nonSquareMatrixDeclarations(): string[] {
  const sizes = [2, 3, 4];
  return sizes.flatMap((columns) =>
    sizes
      .filter((rows) => rows !== columns)
      .flatMap((rows) => {
        const matrix = `mat${columns}x${rows}`;
        return [
          `${matrix} outerProduct(vec${rows}, vec${columns})`,
          `mat${rows}x${columns} transpose(${matrix})`,
          `${matrix} matrixCompMult(${matrix}, ${matrix})`,
        ];
      })
  );
}

/** A scalar, then its vectors of two to four lanes: `int16_t`, `i16vec2`, `i16vec3`, `i16vec4`. */
export const typesOfLanes = (scalar: string, prefix: string): string[] => [
  scalar,
  ...[2, 3, 4].map((lanes) => `${prefix}${lanes}`),
];

const BOOLS = typesOfLanes('bool', 'bvec');
const HALVES = typesOfLanes('float16_t', 'f16vec');
const INT16S = typesOfLanes('int16_t', 'i16vec');
const UINT16S = typesOfLanes('uint16_t', 'u16vec');
const COMPARISONS = ['lessThan', 'lessThanEqual', 'greaterThan', 'greaterThanEqual', 'equal', 'notEqual'];

/** The functions over one 16-bit integer kind: its scalar, then its vectors (Initialize.cpp:3896). */
function integerDeclarations(types: string[], isSigned: boolean): string[] {
  const [scalar, ...vectors] = types as [string, ...string[]];
  const names = (list: string[], declare: (name: string) => string[]) => list.flatMap(declare);
  const each = (declare: (type: string, index: number) => string) => types.map(declare);
  return [
    ...(isSigned ? names(['abs', 'sign'], (name) => each((t) => `${t} ${name}(${t})`)) : []),
    ...names(['min', 'max'], (name) => [
      ...each((t) => `${t} ${name}(${t}, ${t})`),
      ...vectors.map((t) => `${t} ${name}(${t}, ${scalar})`),
    ]),
    ...each((t) => `${t} clamp(${t}, ${t}, ${t})`),
    ...vectors.map((t) => `${t} clamp(${t}, ${scalar}, ${scalar})`),
    ...each((t, index) => `${t} mix(${t}, ${t}, ${BOOLS[index]})`),
    ...each((t) => `${t} bitfieldExtract(${t}, int16_t, int16_t)`),
    ...each((t) => `${t} bitfieldInsert(${t}, ${t}, int16_t, int16_t)`),
    ...names(['bitCount', 'findLSB', 'findMSB'], (name) =>
      each((t, index) => `${INT16S[index]} ${name}(${t})`)
    ),
    ...names(COMPARISONS, (name) => vectors.map((t, index) => `${BOOLS[index + 1]} ${name}(${t}, ${t})`)),
  ];
}

/** `name` over each lane count of `from` that has a `to`, skipping the lane counts in `missing`. */
const casts = (name: string, from: string[], to: string[], missing: number[] = []) =>
  // eslint-disable-next-line work/no-nested-scan -- a fixed table of at most four lane counts
  from.flatMap((type, index) => (missing.includes(index) ? [] : [`${to[index]} ${name}(${type})`]));

/** `frexp` and `ldexp` on halves, with an exponent of each lane count of `exponents`. */
const exponentDeclarations = (exponents: string[]) =>
  HALVES.flatMap((type, index) => [
    `${type} frexp(${type}, ${exponents[index]})`,
    `${type} ldexp(${type}, ${exponents[index]})`,
  ]);

/** The 16-bit integer functions that `GL_EXT_shader_explicit_arithmetic_types` adds (Initialize.cpp:3896). */
function sixteenBitDeclarations(): string[] {
  return [
    ...integerDeclarations(INT16S, true),
    ...integerDeclarations(UINT16S, false),
    // Initialize.cpp:3975 spells `halhBitsToInt16` for the three-lane form, so `halfBitsToInt16` lacks it.
    ...casts('halfBitsToInt16', HALVES, INT16S, [2]),
    ...casts('float16BitsToInt16', HALVES, INT16S),
    ...casts('halfBitsToUint16', HALVES, UINT16S),
    ...casts('float16BitsToUint16', HALVES, UINT16S),
    ...casts('int16BitsToFloat16', INT16S, HALVES),
    ...casts('int16BitsToHalf', INT16S, HALVES),
    ...casts('uint16BitsToFloat16', UINT16S, HALVES),
    ...casts('uint16BitsToHalf', UINT16S, HALVES),
    'int packInt2x16(i16vec2)',
    'uint packUint2x16(u16vec2)',
    'i16vec2 unpackInt2x16(int)',
    'u16vec2 unpackUint2x16(uint)',
    'int pack32(i16vec2)',
    'uint pack32(u16vec2)',
    'i16vec2 unpack16(int)',
    'u16vec2 unpack16(uint)',
    ...exponentDeclarations(typesOfLanes('int', 'ivec')),
    ...exponentDeclarations(INT16S),
  ];
}

/** `g` before a type is no prefix, `i` or `u`, and `gen` one to four lanes. Each expands to its rows. */
const DECLARATIONS = [
  // Section 8.8 gives a signed count, which Godot types as the value's type through implicit conversion.
  'genI bitCount(genU)',
  'genI findLSB(genU)',
  'genI findMSB(genU)',
  // Section 8.3: `mix` that picks each lane by a boolean.
  'genF mix(genF, genF, genB)',
  'genI mix(genI, genI, genB)',
  'genU mix(genU, genU, genB)',
  'genB mix(genB, genB, genB)',
  ...imageDeclarations(),
  ...atomicDeclarations(),
  // Section 8.16: barriers.
  'void barrier()',
  'void memoryBarrier()',
  'void memoryBarrierShared()',
  'void memoryBarrierImage()',
  'void memoryBarrierBuffer()',
  'void groupMemoryBarrier()',
  ...subgroupDeclarations(),
  ...nonSquareMatrixDeclarations(),
  // GL_EXT_shader_explicit_arithmetic_types_float16: two halves in the bits of a uint.
  'f16vec2 unpackFloat2x16(uint)',
  'uint packFloat2x16(f16vec2)',
  ...sixteenBitDeclarations(),
  // GL_KHR_vulkan_glsl: subpass inputs.
  'vec4 subpassLoad(subpassInput)',
  // Section 8.9.2: the forms over shadow samplers and the offset forms the shading language has not.
  'float texture(sampler2DShadow, vec3)',
  'float texture(sampler2DShadow, vec3, float)',
  'float texture(sampler2DArrayShadow, vec4)',
  'float textureLod(sampler2DShadow, vec3, float)',
  'float textureProj(sampler2DShadow, vec4)',
  'float textureProj(sampler2DShadow, vec4, float)',
  'float textureProjLod(sampler2DShadow, vec4, float)',
  'vec4 textureGather(sampler2DShadow, vec2, float)',
  // Section 8.9: the 1D forms, which the shading language has not.
  'int textureSize(gsampler1D, int)',
  'int textureQueryLevels(gsampler1D)',
  'gvec4 texture(gsampler1D, float)',
  'gvec4 textureProj(gsampler1D, vec2)',
  'gvec4 textureProj(gsampler1D, vec4)',
  'gvec4 textureLod(gsampler1D, float, float)',
  'gvec4 textureOffset(gsampler1D, float, int)',
  'gvec4 textureLodOffset(gsampler1D, float, float, int)',
  'gvec4 textureGrad(gsampler1D, float, float, float)',
  'gvec4 texelFetch(gsampler1D, int, int)',
  'gvec4 textureLodOffset(gsampler2D, vec2, float, ivec2)',
  'gvec4 textureLodOffset(gsampler2DArray, vec3, float, ivec2)',
  'gvec4 textureLodOffset(gsampler3D, vec3, float, ivec3)',
  'gvec4 texelFetch(gsampler2DMS, ivec2, int)',
  'gvec4 texelFetch(gtexture2DMS, ivec2, int)',
  'gvec4 texelFetch(gsampler2DMSArray, ivec3, int)',
  'gvec4 texelFetch(gtexture2DMSArray, ivec3, int)',
  'gvec4 texelFetch(gtexture2D, ivec2, int)',
  'gvec4 texelFetch(gtexture2DArray, ivec3, int)',
  'gvec4 texelFetch(gtexture3D, ivec3, int)',
  'ivec2 textureSize(gsampler2DMS)',
  'ivec2 textureSize(gtexture2DMS)',
  'ivec3 textureSize(gsampler2DMSArray)',
  'ivec3 textureSize(gtexture2DMSArray)',
  // Initialize.cpp:6518: from version 430, over each multisample sampler and texture.
  'int textureSamples(gsampler2DMS)',
  'int textureSamples(gtexture2DMS)',
  'int textureSamples(gsampler2DMSArray)',
  'int textureSamples(gtexture2DMSArray)',
  'ivec2 textureSize(gtexture2D, int)',
  'ivec3 textureSize(gtexture3D, int)',
  'ivec3 textureSize(gsamplerCubeArray, int)',
  'gvec4 textureGather(gsampler2DArray, vec3, int)',
];

const PREFIXES = ['', 'i', 'u'] as const;
const LANES = [1, 2, 3, 4];
const GEN: Readonly<Record<string, (lanes: number) => string>> = {
  genF: (lanes) => (lanes === 1 ? 'float' : `vec${lanes}`),
  genI: (lanes) => (lanes === 1 ? 'int' : `ivec${lanes}`),
  genU: (lanes) => (lanes === 1 ? 'uint' : `uvec${lanes}`),
  genB: (lanes) => (lanes === 1 ? 'bool' : `bvec${lanes}`),
};

/** The overload rows of one declaration. */
function expand(declaration: string): InstructionRow[] {
  const match = /^(\S+) (\w+)\((.*)\)$/.exec(declaration)!;
  const [, returns, name, list] = match as unknown as [string, string, string, string];
  const args = list === '' ? [] : list.split(', ');
  const words = [returns, ...args];
  const variants: string[][] = [];
  if (words.some((word) => word.startsWith('g') && !word.startsWith('gen')))
    for (const prefix of PREFIXES)
      variants.push(
        words.map((word) => (word.startsWith('g') && !word.startsWith('gen') ? prefix + word.slice(1) : word))
      );
  else if (words.some((word) => Object.hasOwn(GEN, word)))
    for (const lanes of LANES) variants.push(words.map((word) => GEN[word]?.(lanes) ?? word));
  else variants.push(words);
  return variants.map(([type, ...types]) => ({
    id: `${name}(${types.join(',')})`,
    family: 'glsl function',
    source: 'GLSL 4.50, section 8',
    owner: '#1830',
    returns: type!,
    args: types,
  }));
}

/** The function rows of GLSL beside the shading language's, by name. */
export const GLSL_FUNCTION_ROWS: ReadonlyMap<string, readonly InstructionRow[]> = (() => {
  const rows = new Map<string, InstructionRow[]>();
  for (const row of DECLARATIONS.flatMap(expand)) {
    const name = row.id.slice(0, row.id.indexOf('('));
    rows.set(name, [...(rows.get(name) ?? []), row]);
  }
  return rows;
})();
