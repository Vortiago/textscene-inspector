import { typesOfLanes } from './glslBuiltIns.js';

const matrices = (prefix: string) =>
  [2, 3, 4].flatMap((columns) => [
    `${prefix}${columns}`,
    ...[2, 3, 4].map((rows) => `${prefix}${columns}x${rows}`),
  ]);

/** Names glslang accepts in a compute file that the port has no rows for, by the feature they belong to. */
const FEATURES: readonly (readonly [string, readonly string[]])[] = [
  [
    '64-bit integers',
    [
      ...typesOfLanes('int64_t', 'i64vec'),
      ...typesOfLanes('uint64_t', 'u64vec'),
      'pack64',
      'unpack32',
      'packInt2x32',
      'packUint2x32',
      'unpackInt2x32',
      'unpackUint2x32',
      'packInt4x16',
      'packUint4x16',
      'unpackInt4x16',
      'unpackUint4x16',
      'doubleBitsToInt64',
      'doubleBitsToUint64',
      'int64BitsToDouble',
      'uint64BitsToDouble',
    ],
  ],
  [
    'double precision floats',
    [
      ...typesOfLanes('double', 'dvec'),
      ...typesOfLanes('float64_t', 'f64vec'),
      ...matrices('dmat'),
      ...matrices('f64mat'),
      'packDouble2x32',
      'unpackDouble2x32',
    ],
  ],
  [
    '8-bit integers',
    [...typesOfLanes('int8_t', 'i8vec'), ...typesOfLanes('uint8_t', 'u8vec'), 'pack16', 'unpack8'],
  ],
];

const FEATURE_OF: ReadonlyMap<string, string> = new Map(
  FEATURES.flatMap(([feature, names]) => names.map((name) => [name, feature] as const))
);

/** Every name a feature the port does not run owns. */
export const UNPORTED_NAMES: readonly string[] = [...FEATURE_OF.keys()];

/** The refusal for `name` when it belongs to a feature the port does not run, or nothing. */
export function unportedRefusal(name: string): string | undefined {
  const feature = FEATURE_OF.get(name);
  return feature && `${name} is part of ${feature}, which the port does not run`;
}
